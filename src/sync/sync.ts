import { useSyncExternalStore } from 'react'
import { describeError } from '../lib/errors'
import { toDay } from '../practice/schedule'
import {
  EMPTY_PROGRESS,
  PROGRESS_VERSION,
  type Progress,
  type ProgressStore,
  formatProgress,
  mergeProgress,
  parseProgress,
  progressStore,
} from '../practice/store'
import { type Deps, Dropbox, DropboxError, LINK_KEY } from './dropbox'

/** 答完題等這麼久再傳，連續作答才不會每題傳一次 */
const SETTLE_MS = 5_000
const MAX_TRIES = 3
/** 失敗後多久再試，每次加倍 */
const RETRY_SECONDS = 60
const MAX_RETRY_SECONDS = 900
/** 剛同步過，切回分頁時不用再同步 */
const FRESH_MS = 30_000

export interface SyncState {
  linked: boolean
  busy: boolean
  /** 上次成功的時間，毫秒。這次打開網頁後還沒成功過是 null */
  syncedAt: number | null
  /** 有進度還沒傳上去 */
  pending: boolean
  /** 給使用者看的問題，沒有問題是空的 */
  problem: string
  /** 要使用者處理才能繼續。relink：重新連結；missing：雲端檔案不見了 */
  action: 'relink' | 'missing' | null
}

/** 同步檔的內容：作答、復盤和今天的安排。cards 會重算所以不放。寫法固定，內容一樣文字就一樣。 */
export function cloudText(progress: Progress): string {
  const { log, reviewed, plan } = mergeProgress(progress, EMPTY_PROGRESS, '')
  const sorted = Object.entries(reviewed).sort(([a], [b]) => (a < b ? -1 : 1))
  return formatProgress({ cards: {}, log, reviewed: Object.fromEntries(sorted), plan })
}

function parseCloud(text: string, today: string): Progress {
  const progress = parseProgress(text, today)
  if (progress) return progress
  let version: unknown
  try {
    version = JSON.parse(text)?.version
  } catch {
    version = null
  }
  throw new DropboxError(
    'stop',
    typeof version === 'number' && version > PROGRESS_VERSION
      ? 'Dropbox 裡的進度是比較新的格式。重新整理網頁，更新後再同步。'
      : 'Dropbox 裡的進度檔讀不懂，所以先不同步，也不會蓋掉它。可以在 Dropbox 還原這個檔案的舊版本。',
  )
}

export class Sync {
  private state: SyncState
  private readonly listeners = new Set<() => void>()
  private readonly dropbox: Dropbox
  private readonly store: ProgressStore
  private readonly deps: Deps
  /** 上次確認和雲端一樣的內容 */
  private synced: string | null = null
  private running: Promise<void> | null = null
  private again = false
  private failures = 0
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(store: ProgressStore, deps: Deps) {
    this.store = store
    this.deps = deps
    this.dropbox = new Dropbox(deps)
    this.state = {
      linked: this.dropbox.link() !== null,
      busy: false, syncedAt: null, pending: false, problem: '',
      action: this.dropbox.isExpired() ? 'relink' : null,
    }
    store.subscribe(this.onProgress)
  }

  getState = (): SyncState => this.state
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  startLogin = (redirectUri: string) => this.dropbox.startLogin(redirectUri)

  async finishLogin(params: URLSearchParams, redirectUri: string): Promise<void> {
    try {
      await this.dropbox.finishLogin(params, redirectUri)
      this.synced = null
      this.set({ linked: true, problem: '', action: null, pending: false, syncedAt: null })
    } catch (error) {
      this.set({ problem: describeError(error, '連結沒有完成，再試一次。') })
      return
    }
    await this.run()
  }

  /** 進度檔不見時，使用者確認後才用這台的重建。 */
  run(recreate = false): Promise<void> {
    if (this.running) {
      this.again = true
      return this.running
    }
    if (!this.dropbox.link()) return Promise.resolve()
    clearTimeout(this.timer)
    this.set({ busy: true })
    this.running = withLock(() => this.syncOnce(recreate))
      .then(
        () => {
          this.failures = 0
          // 同步途中又答的題，下面的 onProgress 會重新算成還沒傳
          this.set({ problem: '', action: null, pending: false, syncedAt: this.deps.now() })
        },
        (error: unknown) => this.fail(error),
      )
      .finally(() => {
        this.running = null
        this.set({ busy: false })
        this.onProgress()
        if (this.again) {
          this.again = false
          if (!this.state.problem) this.schedule(SETTLE_MS)
        }
      })
    return this.running
  }

  /** 切回分頁、恢復連線時。 */
  wake(): void {
    const { syncedAt, pending, action } = this.state
    if (action || (!pending && syncedAt !== null && this.deps.now() - syncedAt < FRESH_MS)) return
    void this.run()
  }

  /** 分頁要被切走了，有還沒傳的就馬上傳。不保證傳得完，下次打開會補。 */
  flush(): void {
    if (this.state.pending && !this.state.action) void this.run()
  }

  /** 別的分頁連結或中斷了。 */
  refreshLink(): void {
    const linked = this.dropbox.link() !== null
    if (linked === this.state.linked) return
    this.synced = null
    const action = this.dropbox.isExpired() ? 'relink' : null
    this.set({ linked, problem: '', action, pending: false, syncedAt: null })
    if (linked) void this.run()
    else clearTimeout(this.timer)
  }

  /** 中斷這台。雲端的檔案和這台的進度都留著。 */
  async unlink(): Promise<void> {
    clearTimeout(this.timer)
    let problem = ''
    try {
      await this.dropbox.revoke()
    } catch (error) {
      if (!(error instanceof DropboxError && error.kind === 'expired')) {
        problem =
          '這台已經不再同步，但沒能通知 Dropbox 取消授權。要完全取消，到 Dropbox 設定的「已連結的應用程式」移除，其他裝置也會一起中斷。'
      }
    }
    this.dropbox.forget()
    this.synced = null
    this.set({ linked: false, pending: false, syncedAt: null, action: null, problem })
  }

  private async syncOnce(recreate: boolean): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      const remote = await this.dropbox.download()
      const link = this.dropbox.link()
      if (!link) return
      if (!remote && link.hasFile && !recreate) throw new MissingFile()
      const today = toDay(new Date(this.deps.now()))
      const cloud = remote ? parseCloud(remote.text, today) : EMPTY_PROGRESS
      this.store.update((current) => {
        const merged = mergeProgress(current, cloud, today)
        return cloudText(merged) === cloudText(current) ? current : merged
      })
      const text = cloudText(this.store.getState().progress)
      if (!remote || cloudText(cloud) !== text) {
        try {
          await this.dropbox.upload(text, remote?.rev ?? null)
        } catch (error) {
          const conflict = error instanceof DropboxError && error.kind === 'conflict'
          if (conflict && attempt < MAX_TRIES) continue
          throw error
        }
      }
      this.synced = text
      return
    }
  }

  private fail(error: unknown): void {
    // 同步到一半按了中斷連結
    if (!this.dropbox.link()) return
    if (error instanceof MissingFile) {
      this.set({ problem: '', action: 'missing' })
      return
    }
    if (!(error instanceof DropboxError)) {
      this.set({ problem: describeError(error, '同步出了問題，進度還在這台。重新整理網頁再試一次。') })
      return
    }
    if (error.kind === 'expired') {
      this.dropbox.expire()
      this.set({ linked: false, pending: false, problem: '', action: 'relink' })
      return
    }
    this.set({ problem: error.message })
    if (error.kind === 'stop') return
    const wait = Math.min(RETRY_SECONDS * 2 ** this.failures++, MAX_RETRY_SECONDS)
    this.schedule(Math.max(wait, error.waitSeconds) * 1000)
  }

  private onProgress = (): void => {
    if (!this.state.linked || this.running) return
    // 還沒同步過就不知道有沒有差，等第一次同步
    if (this.synced === null) return
    const pending = cloudText(this.store.getState().progress) !== this.synced
    if (pending && !this.state.pending && !this.state.problem && !this.state.action) this.schedule(SETTLE_MS)
    if (pending !== this.state.pending) this.set({ pending })
  }

  private schedule(ms: number): void {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.run(), ms)
  }

  private set(change: Partial<SyncState>): void {
    this.state = { ...this.state, ...change }
    this.listeners.forEach((listener) => listener())
  }
}

class MissingFile extends Error {}

/** 同一個瀏覽器的好幾個分頁一次只讓一個同步。太舊的瀏覽器沒有這個功能，靠版本檢查擋。 */
const withLock = (work: () => Promise<void>): Promise<void> =>
  typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request('chess-trainer:sync', work)
    : work()

export const sync = new Sync(progressStore, {
  fetch: (...args) => fetch(...args),
  storage: () => localStorage,
  now: () => Date.now(),
})

export const redirectUri = () => location.origin + import.meta.env.BASE_URL

/** 網頁打開時叫一次。從 Dropbox 授權回來也在這裡處理。 */
export function startSync(): void {
  const params = new URLSearchParams(location.search)
  if (params.has('state') && (params.has('code') || params.has('error'))) {
    // 授權碼不留在網址和瀏覽紀錄裡
    history.replaceState(null, '', `${location.pathname}#/lab`)
    void sync.finishLogin(params, redirectUri())
  } else {
    void sync.run()
  }
  window.addEventListener('online', () => sync.wake())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sync.wake()
    else sync.flush()
  })
  window.addEventListener('storage', (event) => {
    if (event.key === LINK_KEY || event.key === null) sync.refreshLink()
  })
}

export const useSync = (): SyncState => useSyncExternalStore(sync.subscribe, sync.getState)
