import { UserError } from '../lib/errors'

/** 公開的代號，不是密碼。App secret 不需要，也不能放進網站。 */
const APP_KEY = 'bvv5gphe0ueoudc'
const SCOPES = 'files.content.read files.content.write'
/** 在 app 專用資料夾裡的位置 */
const FILE = '/progress.json'
/** 授權這麼多天後要重新連結 */
const LINK_DAYS = 180
const LOGIN_MINUTES = 10
const TIMEOUT_MS = 20_000
const MAX_BYTES = 10_000_000

export const LINK_KEY = 'chess-trainer:dropbox:v1'
export const LOGIN_KEY = 'chess-trainer:dropbox:login'

/** 這台裝置的授權。只存在瀏覽器，不能進匯出檔、同步檔或 console。 */
export interface Link {
  refreshToken: string
  accessToken: string
  /** accessToken 用到什麼時候，毫秒 */
  accessUntil: number
  /** 雲端曾經有過進度檔，之後不見了要先問 */
  hasFile: boolean
}

export type FailKind = 'offline' | 'wait' | 'expired' | 'conflict' | 'stop'

/** message 是給使用者看的 */
export class DropboxError extends UserError {
  readonly kind: FailKind
  /** 至少等幾秒再試 */
  readonly waitSeconds: number
  constructor(kind: FailKind, message: string, waitSeconds = 0) {
    super(message)
    this.kind = kind
    this.waitSeconds = waitSeconds
  }
}

export interface Deps {
  fetch: typeof fetch
  storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  now: () => number
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
const randomText = () => base64Url(crypto.getRandomValues(new Uint8Array(32)))

export class Dropbox {
  private readonly deps: Deps
  constructor(deps: Deps) {
    this.deps = deps
  }

  link(): Link | null {
    const raw = this.readJson(LINK_KEY)
    return isObject(raw) && typeof raw.refreshToken === 'string' && raw.refreshToken
      ? {
          refreshToken: raw.refreshToken,
          accessToken: typeof raw.accessToken === 'string' ? raw.accessToken : '',
          accessUntil: typeof raw.accessUntil === 'number' ? raw.accessUntil : 0,
          hasFile: raw.hasFile === true,
        }
      : null
  }

  /** 授權失效後留個記號，重新整理還會提醒。 */
  expire(): void {
    this.forget()
    try {
      this.deps.storage().setItem(LINK_KEY, JSON.stringify({ expired: true }))
    } catch {
      // 記不住就算了，這次畫面上已經有說明
    }
  }

  isExpired(): boolean {
    const raw = this.readJson(LINK_KEY)
    return isObject(raw) && raw.expired === true
  }

  forget(): void {
    try {
      this.deps.storage().removeItem(LINK_KEY)
    } catch {
      // 讀寫都不行的瀏覽器，本來就沒存進去
    }
  }

  /** 開始授權，回傳要前往的網址。 */
  async startLogin(redirectUri: string): Promise<string> {
    const verifier = randomText()
    const state = randomText()
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
    const until = this.deps.now() + LOGIN_MINUTES * 60_000
    try {
      this.deps.storage().setItem(LOGIN_KEY, JSON.stringify({ verifier, state, until }))
    } catch {
      throw new UserError('這個瀏覽器不能存資料，所以沒辦法連結。可能是空間滿了，或開了無痕模式。')
    }
    return `https://www.dropbox.com/oauth2/authorize?${new URLSearchParams({
      client_id: APP_KEY,
      response_type: 'code',
      code_challenge: base64Url(new Uint8Array(digest)),
      code_challenge_method: 'S256',
      token_access_type: 'offline',
      scope: SCOPES,
      redirect_uri: redirectUri,
      state,
    })}`
  }

  /** 從 Dropbox 回來之後，用網址上的授權碼換權杖。只認這台剛剛自己發起的那次。 */
  async finishLogin(params: URLSearchParams, redirectUri: string): Promise<void> {
    const login = this.readJson(LOGIN_KEY)
    try {
      this.deps.storage().removeItem(LOGIN_KEY)
    } catch {
      // 下面會因為讀不到而停下來
    }
    if (
      !isObject(login) ||
      typeof login.verifier !== 'string' ||
      login.state !== params.get('state') ||
      !(Number(login.until) > this.deps.now())
    ) {
      throw new UserError('這次連結不是從這個瀏覽器開始的，或隔太久了。再按一次「連結 Dropbox」。')
    }
    const code = params.get('code')
    if (!code) throw new UserError('你沒有允許連結，所以沒有同步。')
    const response = await this.send('https://api.dropboxapi.com/oauth2/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: login.verifier,
        client_id: APP_KEY,
        redirect_uri: redirectUri,
        // 名稱像秒數，其實要填到期的 Unix 時間
        refresh_token_expiration_seconds: String(
          Math.floor(this.deps.now() / 1000) + LINK_DAYS * 86_400,
        ),
      }),
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok || !isObject(body) || typeof body.refresh_token !== 'string') {
      throw new UserError(`Dropbox 沒有完成連結（${response.status}）。再按一次「連結 Dropbox」。`)
    }
    this.save({ refreshToken: body.refresh_token, hasFile: false, ...this.access(body) })
  }

  /** 雲端的進度檔。null 是沒有這個檔案。 */
  async download(): Promise<{ text: string; rev: string } | null> {
    const response = await this.call('files/download', { path: FILE })
    if (response.status === 409) {
      const summary = await errorSummary(response)
      if (summary.startsWith('path/not_found')) return null
      throw new DropboxError('stop', `讀不到 Dropbox 裡的進度檔（${summary}）。`)
    }
    let rev: unknown
    try {
      rev = JSON.parse(response.headers.get('dropbox-api-result') ?? '').rev
    } catch {
      rev = null
    }
    if (typeof rev !== 'string') throw new DropboxError('wait', 'Dropbox 的回應不完整，等一下會再試。')
    const text = await response.text().catch(() => {
      throw offline()
    })
    if (text.length > MAX_BYTES) throw new DropboxError('stop', 'Dropbox 裡的進度檔大得不正常，先不同步。')
    this.remember()
    return { text, rev }
  }

  /** rev 是剛才下載的版本，雲端已經變過就會丟 conflict。null 是新建，已經有檔案也是 conflict。 */
  async upload(text: string, rev: string | null): Promise<void> {
    const mode = rev === null ? 'add' : { '.tag': 'update', update: rev }
    const arg = { path: FILE, mode, autorename: false, strict_conflict: true, mute: true }
    const response = await this.call('files/upload', arg, text)
    if (response.status === 409) {
      const summary = await errorSummary(response)
      if (summary.startsWith('path/conflict')) {
        throw new DropboxError('conflict', '另一台裝置也正在同步，等一下會再試。')
      }
      if (summary.startsWith('path/too_many_write_operations')) {
        throw new DropboxError('wait', 'Dropbox 正在忙，等一下會再試。')
      }
      if (summary.startsWith('path/insufficient_space')) {
        throw new DropboxError('stop', '你的 Dropbox 空間滿了，進度傳不上去。')
      }
      throw new DropboxError('stop', `進度存不進 Dropbox（${summary}）。`)
    }
    this.remember()
  }

  /** 讓這台的授權失效。其他裝置不受影響。 */
  async revoke(): Promise<void> {
    const url = 'https://api.dropboxapi.com/2/auth/token/revoke'
    const response = await this.send(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await this.accessToken()}` },
    })
    if (!response.ok) throw new DropboxError('stop', `Dropbox 沒有回應成功（${response.status}）。`)
  }

  private async call(route: string, arg: unknown, body?: string): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const response = await this.send(`https://content.dropboxapi.com/2/${route}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${await this.accessToken(attempt > 0)}`,
          'Dropbox-API-Arg': JSON.stringify(arg),
          ...(body !== undefined && { 'Content-Type': 'application/octet-stream' }),
        },
        body,
      })
      if (response.ok || response.status === 409) return response
      if (response.status === 401) {
        const summary = await errorSummary(response)
        if (summary.startsWith('missing_scope')) {
          throw new DropboxError(
            'stop',
            'Dropbox 的 app 還沒開讀寫檔案的權限。到 App Console 的 Permissions 開好，再中斷連結、重新連結一次。',
          )
        }
        if (attempt === 0) continue
        throw expired()
      }
      throw new DropboxError('stop', `Dropbox 回應有問題（${response.status}），先不同步。`)
    }
  }

  private async accessToken(renew = false): Promise<string> {
    const link = this.link()
    if (!link) throw expired()
    if (!renew && link.accessToken && link.accessUntil > this.deps.now() + 60_000) return link.accessToken
    const response = await this.send('https://api.dropboxapi.com/oauth2/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: link.refreshToken,
        client_id: APP_KEY,
      }),
    })
    const body: unknown = await response.json().catch(() => null)
    if (response.status === 400 || response.status === 401) throw expired()
    if (!response.ok || !isObject(body) || typeof body.access_token !== 'string') {
      throw new DropboxError('wait', 'Dropbox 的回應不完整，等一下會再試。')
    }
    const access = this.access(body)
    this.patch(link.refreshToken, access)
    return access.accessToken
  }

  private access(body: Record<string, unknown>) {
    const seconds = typeof body.expires_in === 'number' ? body.expires_in : 0
    return {
      accessToken: typeof body.access_token === 'string' ? body.access_token : '',
      accessUntil: this.deps.now() + seconds * 1000,
    }
  }

  /** 連不上、太頻繁、Dropbox 自己壞掉，都在這裡變成等一下再試。 */
  private async send(url: string, init: RequestInit): Promise<Response> {
    let response: Response
    try {
      response = await this.deps.fetch(url, {
        ...init,
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      throw offline()
    }
    if (response.status === 429) {
      // 瀏覽器讀不到 Retry-After，但內容裡也有
      const body: unknown = await response.json().catch(() => null)
      const error = isObject(body) && isObject(body.error) ? body.error : {}
      const seconds = typeof error.retry_after === 'number' ? error.retry_after : 60
      throw new DropboxError('wait', '同步太頻繁，Dropbox 要我們等一下，會自動再試。', seconds)
    }
    if (response.status >= 500) throw new DropboxError('wait', 'Dropbox 現在有問題，等一下會再試。')
    return response
  }

  /** 記住雲端有檔案了。 */
  private remember(): void {
    const link = this.link()
    if (link && !link.hasFile) this.patch(link.refreshToken, { hasFile: true })
  }

  /** 等回應時可能已經中斷連結或換了一組，這時不能把舊的寫回去。 */
  private patch(refreshToken: string, change: Partial<Link>): void {
    const link = this.link()
    if (link?.refreshToken === refreshToken) this.save({ ...link, ...change })
  }

  private save(link: Link): void {
    try {
      this.deps.storage().setItem(LINK_KEY, JSON.stringify(link))
    } catch {
      throw new DropboxError('stop', '這個瀏覽器存不了連結資料，可能是空間滿了，或開了無痕模式。')
    }
  }

  private readJson(key: string): unknown {
    try {
      return JSON.parse(this.deps.storage().getItem(key) ?? 'null')
    } catch {
      return null
    }
  }
}

const offline = () => new DropboxError('offline', '現在連不上 Dropbox。進度先存在這台，連上後會自動補傳。')
const expired = () => new DropboxError('expired', 'Dropbox 的授權過期或被取消了，要重新連結才會繼續同步。')

async function errorSummary(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null)
  return isObject(body) && typeof body.error_summary === 'string' ? body.error_summary : `${response.status}`
}
