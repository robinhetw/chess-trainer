import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { formatProgress, ProgressStore, recordAnswer } from '../practice/store'
import { LINK_KEY, LOGIN_KEY } from './dropbox'
import { FakeDropbox } from './fakeDropbox'
import { Sync, cloudText } from './sync'

const REDIRECT = 'https://example.test/chess-trainer/'
const START = new Date(2026, 11, 29, 10).getTime()
let server: FakeDropbox
let logged: string[]

beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  server = new FakeDropbox()
  logged = []
  for (const level of ['warn', 'error', 'log'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void logged.push(args.map(String).join(' ')))
  }
})
afterEach(() => void vi.useRealTimers())

/** 一台裝置：自己的 localStorage、進度和同步。 */
function device() {
  const data = new Map<string, string>()
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  }
  const net = { online: true }
  const store = new ProgressStore(() => storage, () => '2026-12-29')
  const open = () =>
    new Sync(store, {
      storage: () => storage,
      now: () => Date.now(),
      fetch: async (url, init) => {
        if (!net.online) throw new TypeError('Failed to fetch')
        const headers = Object.fromEntries(new Headers(init?.headers))
        const { status, headers: extra, body } = server.handle(String(url), headers, String(init?.body ?? ''))
        return new Response(body, { status, headers: extra })
      },
    })
  const sync = open()
  return {
    data, net, store, sync, open,
    answer: (id: string, correct: boolean, day = '2026-12-29') =>
      store.update((p) => recordAnswer(p, [id], correct, day, `pos-${id}`)),
    log: () => store.getState().progress.log.map((row) => `${row.day.slice(-2)} ${row.id} ${row.correct ? 'O' : 'X'}`),
    async login(change: Record<string, string> = {}) {
      const url = new URL(await sync.startLogin(REDIRECT))
      const params = { code: 'code', state: url.searchParams.get('state')!, ...change }
      await sync.finishLogin(new URLSearchParams(params), REDIRECT)
      return url
    },
  }
}

it('兩台接著練：後連結的拿得到先前的進度，之後答的也會傳回去', async () => {
  const [a, b] = [device(), device()]
  a.answer('one', true)
  await a.login()
  expect(a.sync.getState()).toMatchObject({ linked: true, pending: false, problem: '', syncedAt: START })
  b.answer('two', false)
  await b.login()
  expect(b.log()).toEqual(['29 one O', '29 two X'])
  await a.sync.run()
  expect(a.log()).toEqual(b.log())
  expect(a.store.getState().progress.cards).toEqual(b.store.getState().progress.cards)
})

it('授權用 PKCE，期限填到期的時間點；網址和同步檔都沒有權杖', async () => {
  const a = device()
  a.answer('one', true)
  const url = await a.login()
  expect(url.searchParams.get('code_challenge_method')).toBe('S256')
  const sent = server.lastTokenRequest
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sent.get('code_verifier')!))
  expect(url.searchParams.get('code_challenge')).toBe(Buffer.from(digest).toString('base64url'))
  expect(Number(sent.get('refresh_token_expiration_seconds'))).toBe(START / 1000 + 180 * 86_400)
  expect(sent.has('client_secret')).toBe(false)
  expect(a.data.has(LOGIN_KEY)).toBe(false)
  await a.sync.unlink()
  for (const text of [url.href, server.file!.text, formatProgress(a.store.getState().progress), ...logged]) {
    expect(text).not.toMatch(/refresh\d|access\d/)
  }
})

it('不是自己發起的、太久的、按了不允許的，都不會連結', async () => {
  const a = device()
  await a.login({ state: 'someone-else' })
  expect(a.sync.getState()).toMatchObject({ linked: false, problem: expect.stringContaining('不是從這個瀏覽器開始的') })
  const url = new URL(await a.sync.startLogin(REDIRECT))
  vi.setSystemTime(START + 11 * 60_000)
  await a.sync.finishLogin(new URLSearchParams({ code: 'c', state: url.searchParams.get('state')! }), REDIRECT)
  expect(a.sync.getState().linked).toBe(false)
  await a.login({ code: '' })
  expect(a.sync.getState()).toMatchObject({ linked: false, problem: expect.stringContaining('沒有允許') })
  expect(server.calls).toEqual([])
})

it('答題後等 5 秒才傳，連續答只傳一次；內容沒變就不傳', async () => {
  const a = device()
  await a.login()
  server.calls.length = 0
  a.answer('one', true)
  a.answer('two', true)
  expect(a.sync.getState().pending).toBe(true)
  await vi.advanceTimersByTimeAsync(4_900)
  expect(server.calls).toEqual([])
  await vi.advanceTimersByTimeAsync(200)
  expect(server.calls).toEqual(['files/download', 'files/upload'])
  expect(a.sync.getState().pending).toBe(false)
  await a.sync.run()
  expect(server.calls).toEqual(['files/download', 'files/upload', 'files/download'])
})

it('斷網時照常記，連上後補傳', async () => {
  const [a, b] = [device(), device()]
  await a.login()
  await b.login()
  a.net.online = false
  a.answer('one', false)
  await vi.advanceTimersByTimeAsync(5_000)
  expect(a.sync.getState()).toMatchObject({ pending: true, problem: expect.stringContaining('連不上') })
  a.net.online = true
  a.sync.wake()
  await vi.advanceTimersByTimeAsync(0)
  await a.sync.run()
  expect(a.sync.getState()).toMatchObject({ pending: false, problem: '' })
  await b.sync.run()
  expect(b.log()).toEqual(['29 one X'])
})

it('上傳前另一台搶先存了，會重新合併，兩邊都不會不見', async () => {
  const [a, b] = [device(), device()]
  await a.login()
  b.answer('two', true)
  a.answer('one', true)
  server.beforeUpload = () => server.put(cloudText(b.store.getState().progress))
  await a.sync.run()
  expect(a.log()).toEqual(['29 one O', '29 two O'])
  expect(server.file!.text).toBe(cloudText(a.store.getState().progress))
})

it('兩台同時第一次連結，不會蓋掉對方', async () => {
  const [a, b] = [device(), device()]
  a.answer('one', true)
  b.answer('two', true)
  server.beforeUpload = () => server.put(cloudText(b.store.getState().progress))
  await a.login()
  expect(a.log()).toEqual(['29 one O', '29 two O'])
})

it('同步到一半又答一題，那題不會漏掉', async () => {
  const a = device()
  await a.login()
  a.answer('one', true)
  server.beforeUpload = () => a.answer('two', true)
  await a.sync.run()
  expect(a.sync.getState().pending).toBe(true)
  await vi.advanceTimersByTimeAsync(5_000)
  expect(a.sync.getState().pending).toBe(false)
  expect(server.file!.text).toContain('"two"')
})

it('雲端的檔案壞掉或格式比較新時停下來，不蓋掉', async () => {
  const a = device()
  await a.login()
  a.answer('one', true)
  for (const [text, message] of [['{oops', '讀不懂'], ['{"version":99,"cards":{},"log":[]}', '重新整理網頁']]) {
    server.put(text)
    await a.sync.run()
    expect(a.sync.getState()).toMatchObject({ linked: true, problem: expect.stringContaining(message) })
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(server.file!.text).toBe(text)
  }
  expect(a.log()).toEqual(['29 one O'])
})

it('雲端的檔案不見時先問，確認後才重建', async () => {
  const a = device()
  a.answer('one', true)
  await a.login()
  server.file = null
  await a.sync.run()
  expect(a.sync.getState().action).toBe('missing')
  expect(server.file).toBeNull()
  await a.sync.run(true)
  expect(a.sync.getState().action).toBeNull()
  expect(server.file!.text).toContain('"one"')
})

it('短期權杖過期會自己換；授權被取消就停下來，重開網頁還會提醒', async () => {
  const a = device()
  await a.login()
  server.expireAccess()
  await a.sync.run()
  expect(a.sync.getState()).toMatchObject({ linked: true, problem: '' })
  server.links.clear()
  a.answer('one', true)
  await a.sync.run()
  expect(a.sync.getState()).toMatchObject({ linked: false, action: 'relink' })
  expect(a.data.get(LINK_KEY)).not.toContain('refresh')
  expect(a.open().getState()).toMatchObject({ linked: false, action: 'relink' })
  expect(a.log()).toEqual(['29 one O'])
  await a.login()
  expect(a.sync.getState()).toMatchObject({ linked: true, action: null })
})

it('Dropbox 要我們等就等到時間；沒開權限時說清楚，不當成授權過期', async () => {
  const a = device()
  await a.login()
  server.next.set('files/download', { status: 429, body: '{"error":{"retry_after":300}}' })
  await a.sync.run()
  server.calls.length = 0
  await vi.advanceTimersByTimeAsync(299_000)
  expect(server.calls).toEqual([])
  await vi.advanceTimersByTimeAsync(2_000)
  expect(a.sync.getState().problem).toBe('')
  server.next.set('files/download', { status: 401, body: '{"error_summary":"missing_scope/.."}' })
  await a.sync.run()
  expect(a.sync.getState()).toMatchObject({ linked: true, problem: expect.stringContaining('Permissions') })
})

it('中斷連結只影響這台；離線時也會移除權杖並說明', async () => {
  const [a, b] = [device(), device()]
  a.answer('one', true)
  await a.login()
  await b.login()
  await a.sync.unlink()
  expect(a.data.has(LINK_KEY)).toBe(false)
  expect(a.log()).toEqual(['29 one O'])
  await b.sync.run()
  expect(b.sync.getState()).toMatchObject({ linked: true, problem: '' })
  b.net.online = false
  await b.sync.unlink()
  expect(b.data.has(LINK_KEY)).toBe(false)
  expect(b.sync.getState().problem).toContain('沒能通知 Dropbox')
})

it('今天的安排會同步；兩台排得不同時留做過的那份，之後不會一直重傳', async () => {
  const [a, b] = [device(), device()]
  const plan = (...mistakes: string[]) => ({ day: '2026-12-29', mistakes, opening: null, review: null })
  const arrange = (one: typeof a, ...ids: string[]) => one.store.update((p) => ({ ...p, plan: plan(...ids) }))
  arrange(a, 'one', 'two')
  a.answer('one', true)
  await a.login()
  arrange(b, 'three', 'four', 'five')
  await b.login()
  expect(b.store.getState().progress.plan).toEqual(plan('one', 'two'))
  await a.sync.run()
  expect(a.store.getState().progress.plan).toEqual(plan('one', 'two'))
  server.calls.length = 0
  await vi.advanceTimersByTimeAsync(60_000)
  expect(server.calls).toEqual([])
})
