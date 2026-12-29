import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, getStats, mergeGames, saveStats } from '../store/db'
import { seedGames, seedStats } from '../testing'
import { type SyncDeps, monthsToFetch, parseRetryAfter, syncGames } from './chessCom'

const games = seedGames()
const NOW = Date.UTC(2027, 0, 5)
const newGame = { ...games.at(-1)!, url: 'https://www.chess.com/game/daily/new', end_time: NOW / 1000 }

type Reply = () => Response | Promise<Response>
const ok = (body: unknown): Reply => () => new Response(JSON.stringify(body))
const status = (code: number, headers?: HeadersInit): Reply => () =>
  new Response('', { status: code, headers })

/** 依序回覆；同時記錄等待時間，並確認請求沒有重疊。 */
function setup(replies: Reply[]) {
  const urls: string[] = []
  const inits: (RequestInit | undefined)[] = []
  const waits: number[] = []
  let inFlight = 0
  const deps: SyncDeps = {
    now: () => NOW,
    sleep: async (ms) => void waits.push(ms),
    fetch: async (url, init) => {
      expect(inFlight++).toBe(0)
      urls.push(String(url).split('/robintwno1/')[1])
      inits.push(init)
      await new Promise((resolve) => setTimeout(resolve, 1))
      inFlight--
      const reply = replies.shift()
      if (!reply) throw new Error('unexpected request')
      return reply()
    },
  }
  return { deps, urls, inits, waits }
}

const clean = { updated: 0, skipped: 0, failure: null, statsError: null }

afterEach(() => vi.restoreAllMocks())
beforeEach(async () => {
  // 失敗情境本來就會寫 console，測試輸出不用看到
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  await Promise.all(db.tables.map((table) => table.clear()))
  await mergeGames(games, 'bundle')
})

it('monthsToFetch 從最新一盤的月份算到這個月，能跨年', () => {
  expect(monthsToFetch(Date.UTC(2026, 10, 16) / 1000, NOW)).toEqual(['2026/11', '2026/12', '2027/01'])
  expect(monthsToFetch(NOW / 1000, NOW)).toEqual(['2027/01'])
  // 電腦時鐘太慢也至少抓一個月
  expect(monthsToFetch(NOW / 1000, Date.UTC(2026, 0, 1))).toEqual(['2027/01'])
})

it('parseRetryAfter 支援秒數和日期', () => {
  expect(parseRetryAfter('5', NOW)).toBe(5000)
  expect(parseRetryAfter(new Date(NOW + 7000).toUTCString(), NOW)).toBe(7000)
  expect(parseRetryAfter(null, NOW)).toBeNull()
  expect(parseRetryAfter('abc', NOW)).toBeNull()
})

describe('syncGames', () => {
  it('依序抓每個月再抓積分，依 url 去重，不帶自訂 header', async () => {
    const stats = { ...seedStats(), chess_daily: { last: { rating: 1099, date: NOW / 1000 } } }
    const t = setup([ok({ games: games.slice(-3) }), ok({ games: [newGame] }), ok(stats)])
    expect(await syncGames(undefined, t.deps)).toEqual({ added: 1, ...clean })
    expect(t.urls).toEqual(['games/2026/12', 'games/2027/01', 'stats'])
    expect(t.inits.every((init) => init?.headers === undefined)).toBe(true)
    expect(await db.games.count()).toBe(120)
    expect((await getStats())?.chess_daily?.last?.rating).toBe(1099)
  })

  it('429 照 Retry-After 等，沒給就用遞增時間', async () => {
    const t = setup([
      status(429, { 'Retry-After': '7' }),
      status(429),
      ok({ games: [] }),
      ok({ games: [newGame] }),
      ok(seedStats()),
    ])
    expect((await syncGames(undefined, t.deps)).added).toBe(1)
    expect(t.waits.slice(0, 2)).toEqual([7000, 2000])
  })

  it('一直 429 就停在第 4 次', async () => {
    const t = setup(Array.from({ length: 10 }, () => status(429)))
    expect((await syncGames(undefined, t.deps)).failure).toEqual({
      month: '2026/12',
      message: 'Chess.com 說請求太頻繁，等幾分鐘再按一次。',
    })
    expect(t.urls).toHaveLength(4)
    expect(t.waits).toEqual([1000, 2000, 4000])
  })

  it('要等太久就直接說明，不偷偷提早重試', async () => {
    const t = setup([status(429, { 'Retry-After': '600' })])
    expect((await syncGames(undefined, t.deps)).failure?.message).toContain('10 分鐘')
    expect(t.urls).toHaveLength(1)
  })

  it('斷線會重試，最後給看得懂的說明', async () => {
    const offline: Reply = () => Promise.reject(new TypeError('Failed to fetch'))
    const t = setup([offline, offline, offline, offline])
    expect((await syncGames(undefined, t.deps)).failure?.message).toContain('連不上 Chess.com')
  })

  it('403 不重試', async () => {
    const t = setup([status(403)])
    expect((await syncGames(undefined, t.deps)).failure?.message).toContain('403')
    expect(t.urls).toHaveLength(1)
  })

  it('月份 404 當成沒有對局', async () => {
    const t = setup([ok({ games: [] }), status(404), ok(seedStats())])
    expect(await syncGames(undefined, t.deps)).toEqual({ added: 0, ...clean })
  })

  it('後面的月份失敗，前面抓到的還在，也不會去抓積分', async () => {
    const t = setup([ok({ games: [newGame] }), status(403)])
    expect(await syncGames(undefined, t.deps)).toMatchObject({
      added: 1,
      failure: { month: '2027/01' },
    })
    expect(t.urls).toHaveLength(2)
    expect(await db.games.count()).toBe(120)
  })

  it('積分失敗時對局照樣存，並說明原因', async () => {
    const t = setup([ok({ games: [newGame] }), ok({ games: [] }), status(403)])
    const result = await syncGames(undefined, t.deps)
    expect(result.added).toBe(1)
    expect(result.statsError).toContain('403')
  })

  it('不完整的對局不存，算進略過的筆數', async () => {
    const { white: _white, ...noPlayer } = { ...newGame, url: 'https://x/1' }
    const bad = [
      null,
      {},
      noPlayer,
      { ...newGame, url: 'https://x/2', end_time: undefined },
      { ...newGame, url: 'https://x/3', end_time: 1e20 },
      { ...newGame, url: 'https://x/4', black: null },
      { ...newGame, url: 'https://x/5', end_time: NOW / 1000 + 3 * 86400 },
      { ...newGame, url: 'javascript:alert(1)' },
    ]
    const t = setup([ok({ games: [...bad, newGame] }), ok({ games: [] }), ok(seedStats())])
    expect(await syncGames(undefined, t.deps)).toEqual({ ...clean, added: 1, skipped: bad.length })
    expect(await db.games.count()).toBe(120)
  })

  it('只有精準度或棋譜壞掉時，對局照存，壞的欄位拿掉', async () => {
    const odd = [
      { ...newGame, url: 'https://x/1', accuracies: { white: 90, black: null } },
      { ...newGame, url: 'https://x/2', accuracies: null, pgn: null },
    ]
    const t = setup([ok({ games: odd }), ok({ games: [] }), ok(seedStats())])
    expect(await syncGames(undefined, t.deps)).toEqual({ ...clean, added: 2 })
    for (const { url } of odd) expect(await db.games.get(url)).not.toHaveProperty('accuracies')
    expect(await db.games.get('https://x/2')).not.toHaveProperty('pgn')
  })

  it('本機已經存了時間在未來的對局，同步還是從正常的最新一盤開始', async () => {
    await db.games.put({ ...newGame, url: 'https://x/future', end_time: NOW / 1000 + 400 * 86400 })
    const t = setup([ok({ games: [] }), ok({ games: [] }), ok(seedStats())])
    await syncGames(undefined, t.deps)
    expect(t.urls).toEqual(['games/2026/12', 'games/2027/01', 'stats'])
  })

  it.each([null, [], {}, { error: 'x' }, { chess_daily: { last: { rating: 'x', date: 1 } } }])(
    '積分格式不對（%j）時不存，也不當成功',
    async (stats) => {
      await saveStats(seedStats())
      const t = setup([ok({ games: [] }), ok({ games: [] }), ok(stats)])
      expect((await syncGames(undefined, t.deps)).statsError).toContain('積分格式不對')
      expect((await getStats())?.chess_daily?.last?.rating).toBe(1070)
    },
  )

  it.each([null, {}, { games: {} }])('對局格式不對（%j）時說明原因', async (body) => {
    const t = setup([ok(body)])
    expect((await syncGames(undefined, t.deps)).failure?.message).toContain('對局格式不對')
  })
})
