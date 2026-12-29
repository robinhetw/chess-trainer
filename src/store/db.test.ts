import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedGames, seedStats } from '../testing'
import type { ApiGame, GameAnalysis, MistakeCard } from '../types'
import { summarizeAll } from '../lib/games'
import {
  db,
  getStats,
  importBundledData,
  mergeGames,
  newestGameTime,
  saveAnalysis,
  saveStats,
} from './db'

const games = seedGames()
const json = (body: unknown) => new Response(JSON.stringify(body))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
beforeEach(async () => {
  await Promise.all(db.tables.map((table) => table.clear()))
})

describe('mergeGames', () => {
  it('重複匯入不會多出對局，也不會重寫', async () => {
    expect(await mergeGames(games, 'bundle')).toEqual({ added: 119, updated: 0 })
    expect(await mergeGames(games, 'bundle')).toEqual({ added: 0, updated: 0 })
    expect(await mergeGames([...games, ...games], 'api')).toEqual({ added: 0, updated: 0 })
    expect(await db.games.count()).toBe(119)
  })

  it('後來才有精準度的對局會補上，沒帶精準度的新資料不會把它洗掉', async () => {
    const { accuracies, ...without } = games[0]
    await mergeGames([without], 'bundle')
    expect(await mergeGames([games[0]], 'bundle')).toEqual({ added: 0, updated: 1 })
    await mergeGames([without], 'api')
    expect((await db.games.get(games[0].url))?.accuracies).toEqual(accuracies)
  })

  it('同步抓到的欄位會更新，舊的內建資料不會蓋回去', async () => {
    await mergeGames([games[0]], 'bundle')
    const fresh = { ...games[0], accuracies: { white: 50, black: 60 } }
    await mergeGames([fresh], 'api')
    await mergeGames([games[0]], 'bundle')
    expect((await db.games.get(games[0].url))?.accuracies).toEqual({ white: 50, black: 60 })
  })
})

it('Chess.com 回傳空的精準度，不會洗掉已經有的，也不會擋住之後的內建資料', async () => {
  const [game] = games
  const empty = { ...game, accuracies: null, tcn: null } as unknown as ApiGame
  await mergeGames([game], 'bundle')
  await mergeGames([empty], 'api')
  expect(await db.games.get(game.url)).toEqual(game)
  // 舊版已經被洗掉的，讀到內建資料時補回來
  await db.games.put(empty)
  await mergeGames([game], 'bundle')
  expect(await db.games.get(game.url)).toEqual(game)
})

describe('saveAnalysis', () => {
  const url = games[0].url
  const analysis = { gameUrl: url, version: 1, analysedAt: 100 } as GameAnalysis
  const card = (ply: number, createdAt = 100) =>
    ({ id: `${url}#${ply}`, gameUrl: url, ply, createdAt }) as MistakeCard
  const other = { id: 'other#1', gameUrl: 'other', ply: 1, createdAt: 1 } as MistakeCard

  it('重存一次結果一樣，保留第一次的建立時間，別盤的卡不動', async () => {
    await db.mistakes.put(other)
    await saveAnalysis(analysis, [card(5), card(9)])
    await saveAnalysis({ ...analysis, analysedAt: 200 }, [card(5, 200), card(9, 200)])
    expect(await db.mistakes.toArray()).toEqual([card(5), card(9), other])
    expect((await db.analyses.get(url))?.analysedAt).toBe(200)
  })

  it('換掉不再是轉折點的舊卡，但有複習進度的留著，進度也不動', async () => {
    await saveAnalysis(analysis, [card(5), card(9)])
    const srs = { cardId: card(5).id, step: 2, dueAt: 1, lastReviewedAt: 1, correct: 2, wrong: 0 }
    await db.srs.put(srs)
    await saveAnalysis(analysis, [card(11)])
    expect((await db.mistakes.toArray()).map((c) => c.ply).sort((a, b) => a - b)).toEqual([5, 11])
    expect(await db.srs.toArray()).toEqual([srs])
  })
})

describe('importBundledData', () => {
  it('新版內建資料會併進來，使用者的錯題、進度、設定都還在', async () => {
    let bundled = games.slice(0, 100)
    vi.stubGlobal('fetch', async (url: string) =>
      json(url.includes('profile_stats') ? seedStats() : { games: bundled }),
    )
    await importBundledData()
    expect(await db.games.count()).toBe(100)

    const card = { id: `${games[0].url}#5`, gameUrl: games[0].url } as MistakeCard
    const srs = { cardId: card.id, step: 2, dueAt: 1, lastReviewedAt: 1, correct: 2, wrong: 0 }
    await db.mistakes.put(card)
    await db.srs.put(srs)
    await db.settings.put({ key: 'custom', value: 1 })

    bundled = games
    expect(await importBundledData()).toEqual({ added: 19, updated: 0, statsLoaded: true })
    expect(await db.games.count()).toBe(119)
    expect(await db.mistakes.get(card.id)).toEqual(card)
    expect(await db.srs.get(card.id)).toEqual(srs)
    expect((await db.settings.get('custom'))?.value).toBe(1)
  })

  it('積分檔案不見時，對局照樣載入', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', async (url: string) =>
      url.includes('profile_stats') ? new Response('', { status: 404 }) : json({ games }),
    )
    expect(await importBundledData()).toEqual({ added: 119, updated: 0, statsLoaded: false })
  })

  it('對局檔案讀不到時給中文說明', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    await expect(importBundledData()).rejects.toThrow('網站的對局檔案讀不到，可能是網路不穩。')
  })
})

describe('本機已經有壞資料', () => {
  const bad = [
    { url: 'https://x/bad1', end_time: 'zzz' },
    { url: 'https://x/bad2', end_time: 1799999999, rules: 'chess' },
    { ...games[0], white: null },
  ] as never[]

  it('讀取時略過，不影響最新一盤的時間', async () => {
    await mergeGames(games.slice(1), 'bundle')
    await db.games.bulkPut(bad)
    expect(summarizeAll(await db.games.toArray())).toHaveLength(118)
    expect(await newestGameTime()).toBe(games.at(-1)!.end_time)
  })

  it('之後拿到同一盤的正確資料就會換掉', async () => {
    await db.games.bulkPut(bad)
    await mergeGames([games[0]], 'bundle')
    expect(await db.games.get(games[0].url)).toEqual(games[0])
  })

  it('壞掉的積分當成沒有', async () => {
    await db.settings.put({ key: 'profileStats', value: { chess_daily: 'x' } })
    expect(await getStats()).toBeNull()
  })
})

it('較舊的積分不會蓋掉較新的', async () => {
  const old = seedStats()
  const fresh = { ...old, chess_daily: { last: { rating: 1100, date: 1799000000 } } }
  await saveStats(old)
  await saveStats(fresh)
  await saveStats(old)
  expect((await getStats())?.chess_daily?.last?.rating).toBe(1100)
})
