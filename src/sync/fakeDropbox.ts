interface Reply {
  status: number
  headers?: Record<string, string>
  body: string
}

const json = (status: number, body: unknown): Reply => ({ status, body: JSON.stringify(body) })

/** 測試用的假 Dropbox，只做網站用得到的部分。同一個物件給兩台裝置用，就像同一個帳號。 */
export class FakeDropbox {
  file: { text: string; rev: string } | null = null
  /** 每次授權發一組，對應到還有效的 access token */
  readonly links = new Map<string, Set<string>>()
  readonly calls: string[] = []
  /** 下一次遇到這個端點時改回這個，用完就沒了 */
  readonly next = new Map<string, Reply>()
  /** 上傳之前插進來做的事，模擬另一台剛好搶先 */
  beforeUpload: (() => void) | null = null
  lastTokenRequest = new URLSearchParams()
  private serial = 0

  put(text: string): void {
    this.file = { text, rev: `rev${++this.serial}` }
  }

  /** 已經發出去的 access token 全部過期。 */
  expireAccess(): void {
    for (const tokens of this.links.values()) tokens.clear()
  }

  handle(url: string, headers: Record<string, string>, body: string): Reply {
    const route = new URL(url).pathname.replace(/^\/(2\/)?/, '')
    this.calls.push(route)
    const planned = this.next.get(route)
    if (planned) {
      this.next.delete(route)
      return planned
    }
    if (route === 'oauth2/token') return this.token(new URLSearchParams(body))
    const access = headers.authorization?.replace('Bearer ', '')
    const link = [...this.links].find(([, tokens]) => tokens.has(access))
    if (!link) return json(401, { error_summary: 'expired_access_token/.' })
    if (route === 'auth/token/revoke') {
      this.links.delete(link[0])
      return json(200, null)
    }
    const arg = JSON.parse(headers['dropbox-api-arg'])
    if (route === 'files/download') {
      if (!this.file) return json(409, { error_summary: 'path/not_found/..' })
      const result = JSON.stringify({ rev: this.file.rev })
      return { status: 200, headers: { 'dropbox-api-result': result }, body: this.file.text }
    }
    if (route === 'files/upload') {
      const race = this.beforeUpload
      this.beforeUpload = null
      race?.()
      const allowed = arg.mode === 'add' ? !this.file : this.file?.rev === arg.mode.update
      if (!allowed) return json(409, { error_summary: 'path/conflict/file/.' })
      this.put(body)
      return json(200, { rev: this.file!.rev })
    }
    return json(404, {})
  }

  private token(params: URLSearchParams): Reply {
    this.lastTokenRequest = params
    const access = `access${++this.serial}`
    if (params.get('grant_type') === 'authorization_code') {
      const refresh = `refresh${this.serial}`
      this.links.set(refresh, new Set([access]))
      return json(200, { access_token: access, expires_in: 14_400, refresh_token: refresh })
    }
    const tokens = this.links.get(params.get('refresh_token') ?? '')
    if (!tokens) return json(400, { error: 'invalid_grant' })
    tokens.add(access)
    return json(200, { access_token: access, expires_in: 14_400 })
  }
}
