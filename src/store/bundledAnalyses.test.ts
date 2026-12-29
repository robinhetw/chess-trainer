import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FakeEngine } from '../engine/fakeEngine'
import { analyseGame, toMistakeCards } from '../engine/gameAnalyzer'
import { summarizeAll } from '../lib/games'
import { seedGames } from '../testing'
import type { GameAnalysis } from '../types'
import { importBundledAnalyses } from './bundledAnalyses'
import { db, mergeGames, saveAnalysis } from './db'

// 有轉折點的三盤，錯題卡才測得到
const games = summarizeAll(seedGames()).filter((g) => g.isStandard && g.moves.length > 17 && g.moves.length < 30).slice(0, 3)
/** 分數來回跳，每盤都會有失誤。 */
const analyse = (index: number) => analyseGame(games[index], new FakeEngine((fen) => (fen.length % 5) * 200 - 400))
const rows = await Promise.all([0, 1, 2].map(analyse))

const serve = (body: unknown) => vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body)))
const stored = async () => (await db.analyses.toArray()).map((a) => a.gameUrl).sort()
const urls = (...index: number[]) => index.map((i) => games[i].url).sort()

let warn: ReturnType<typeof vi.spyOn>
beforeEach(async () => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  await Promise.all(db.tables.map((table) => table.clear()))
  await mergeGames(seedGames(), 'bundle')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('第一次全部存進去並做成錯題卡，之後開網頁不再寫', async () => {
  serve({ analyses: rows })
  expect(await importBundledAnalyses()).toBe(3)
  expect(await db.analyses.get(games[0].url)).toEqual(rows[0])
  const cards = await db.mistakes.toArray()
  expect(cards).toHaveLength(rows.reduce((sum, row) => sum + row.turningPoints.length, 0))
  expect(cards.length).toBeGreaterThan(0)

  const put = vi.spyOn(db.analyses, 'bulkPut')
  const cardPut = vi.spyOn(db.mistakes, 'bulkPut')
  expect(await importBundledAnalyses()).toBe(0)
  expect(put).not.toHaveBeenCalled()
  expect(cardPut).not.toHaveBeenCalled()
  expect(warn).not.toHaveBeenCalled()
})

it('不蓋掉在瀏覽器跑的分析，但會換掉舊版本的', async () => {
  const own = { ...rows[0], analysedAt: 5, turningPoints: [] }
  await saveAnalysis(own, [])
  await db.analyses.put({ ...rows[1], version: 2 })
  serve({ analyses: rows })
  expect(await importBundledAnalyses()).toBe(2)
  expect(await db.analyses.get(games[0].url)).toEqual(own)
  expect(await db.mistakes.where('gameUrl').equals(games[0].url).count()).toBe(0)
  expect(await db.analyses.get(games[1].url)).toEqual(rows[1])
})

it('下載途中使用者自己分析完，留使用者的', async () => {
  const own = { ...rows[0], analysedAt: 5 }
  const get = db.analyses.bulkGet.bind(db.analyses)
  vi.spyOn(db.analyses, 'bulkGet').mockImplementationOnce(((keys: string[]) =>
    get(keys).then(async (before) => {
      await saveAnalysis(own, [])
      return before
    })) as never)
  serve({ analyses: [rows[0]] })
  expect(await importBundledAnalyses()).toBe(0)
  expect(await db.analyses.get(games[0].url)).toEqual(own)
})

it('複習進度和有進度的舊卡都不動', async () => {
  const [card] = toMistakeCards(games[0], rows[0])
  const old = { ...card, id: `${games[0].url}#1`, ply: 1, analysisVersion: 2 }
  const progress = [old, card].map(({ id }) => ({
    cardId: id, step: 2, dueAt: 1, lastReviewedAt: 1, correct: 2, wrong: 0,
  }))
  await db.mistakes.bulkPut([old, card])
  await db.srs.bulkPut(progress)
  serve({ analyses: rows })
  await importBundledAnalyses()
  expect(await db.srs.bulkGet([old.id, card.id])).toEqual(progress)
  expect(await db.mistakes.get(old.id)).toEqual(old)
})

it('別的版本、棋譜或執棋方不同、沒有這盤對局的，都不收', async () => {
  serve({
    analyses: [
      { ...rows[0], version: 2 },
      { ...rows[1], moves: [...rows[1].moves.slice(0, -1), 'Kh1'] },
      { ...rows[2], side: rows[2].side === 'white' ? 'black' : 'white' },
      { ...rows[0], gameUrl: 'https://x/none' },
    ],
  })
  expect(await importBundledAnalyses()).toBe(0)
  expect(await stored()).toEqual([])
})

it('壞掉的那盤略過，其他的照存', async () => {
  const broken: unknown[] = [
    null,
    { gameUrl: games[0].url },
    { ...rows[1], evals: rows[1].evals.slice(1) },
    rows[2],
  ]
  serve({ analyses: broken })
  expect(await importBundledAnalyses()).toBe(1)
  expect(await stored()).toEqual(urls(2))
  serve({ analyses: [{ ...rows[1], marks: [{ ply: 3 }] } as unknown as GameAnalysis] })
  expect(await importBundledAnalyses()).toBe(0)
  expect(warn).toHaveBeenCalled()
})

it.each([
  ['不見了', async () => new Response('', { status: 404 })],
  ['斷線', () => Promise.reject(new TypeError('Failed to fetch'))],
  ['不完整', async () => new Response('{"analyses":[{"gam')],
  ['格式不對', async () => new Response('null')],
])('檔案%s時不會丟錯', async (_, response) => {
  vi.stubGlobal('fetch', response)
  expect(await importBundledAnalyses()).toBe(0)
  expect(warn).toHaveBeenCalledOnce()
})
