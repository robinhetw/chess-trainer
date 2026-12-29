import 'fake-indexeddb/auto'
import { expect, it, vi } from 'vitest'
import { toMistakeCards } from '../engine/gameAnalyzer'
import { importBundledAnalyses } from '../store/bundledAnalyses'
import { db, mergeGames } from '../store/db'
import { seedGames } from '../testing'
import { buildPracticeBundle, precomputed } from './bundle'
import * as questions from './questions'
import { byUrl, fixtureAnalyses, games } from './testData'
import { loadPool } from './usePool'

const analyses = fixtureAnalyses().slice(0, 4).map((row, i) => ({ ...row, analysedAt: i + 1 }))
const bundle = buildPracticeBundle(games, analyses)

it('題目規則或分析時間不同就不用，讀不到檔案也一樣', () => {
  const [row] = analyses
  const game = byUrl.get(row.gameUrl)!
  expect(precomputed(bundle, game, row)?.occurrences).toEqual(questions.collectOccurrences(game, row))
  expect(precomputed(bundle, game, row)?.cards).toEqual(toMistakeCards(game, row))
  expect(precomputed(bundle, game, { ...row, analysedAt: 99 })).toBeUndefined()
  expect(precomputed({ ...bundle, version: bundle.version - 1 }, game, row)).toBeUndefined()
  expect(precomputed(null, game, row)).toBeUndefined()
})

/** 同一盤的那一列，改壞一個地方 */
type Row = (typeof bundle.games)[string]
const DAMAGE: Record<string, (row: Row) => unknown> = {
  沒有題目: (row) => ({ ...row, occurrences: undefined }),
  少一題: (row) => ({ ...row, occurrences: row.occurrences.filter((one) => one !== row.occurrences.find(({ severity }) => severity)) }),
  題目重複: (row) => ({ ...row, occurrences: [...row.occurrences, row.occurrences[0]] }),
  題目是空的: (row) => ({ ...row, occurrences: [null, ...row.occurrences.slice(1)] }),
  沒有原因: (row) => ({ ...row, occurrences: row.occurrences.map((one) => ({ ...one, reason: undefined })) }),
  分類不認得: (row) => ({ ...row, occurrences: row.occurrences.map((one) => ({ ...one, reason: { category: 'x', text: 'x' } })) }),
  局面不見: (row) => ({ ...row, occurrences: row.occurrences.map((one) => ({ ...one, fen: null })) }),
  局面看不懂: (row) => ({ ...row, occurrences: row.occurrences.map((one) => ({ ...one, fen: `x ${one.fen.split(' ')[1]}` })) }),
  分差對不起來: (row) => ({ ...row, occurrences: row.occurrences.map((one) => ({ ...one, drop: one.drop + 1 })) }),
  別盤的題目: (row) => ({ ...row, occurrences: bundle.games[analyses[1].gameUrl].occurrences }),
  沒有卡片: (row) => ({ ...row, cards: undefined }),
  卡片壞掉: (row) => ({ ...row, cards: row.cards.map((card) => ({ ...card, fenBefore: null })) }),
}
it.each(Object.entries(DAMAGE))('壞掉的一列不用：%s', (_, damage) => {
  const [row] = analyses
  expect(row.turningPoints.length).toBeGreaterThan(0)
  const broken = { ...bundle, games: { [row.gameUrl]: damage(bundle.games[row.gameUrl]) as Row } }
  expect(precomputed(broken, byUrl.get(row.gameUrl)!, row)).toBeUndefined()
})

it('壞掉的不會存進本機；本機已經存了壞的，下次打開會自己修好', async () => {
  const [row] = analyses
  const good = questions.collectOccurrences(byUrl.get(row.gameUrl)!, row)
  const bad = good.map((one) => ({ ...one, reason: undefined }))
  const saved = async () =>
    ((await db.settings.get('practiceOccurrences'))!.value as { games: Record<string, { occurrences: unknown }> }).games[row.gameUrl].occurrences
  vi.stubGlobal('fetch', async () =>
    new Response(JSON.stringify({ ...bundle, games: { [row.gameUrl]: { ...bundle.games[row.gameUrl], occurrences: bad } } })),
  )
  for (const poisoned of [null, { version: bundle.version, games: { [row.gameUrl]: { analysedAt: row.analysedAt, occurrences: bad } } }]) {
    await db.settings.clear()
    if (poisoned) await db.settings.put({ key: 'practiceOccurrences', value: poisoned })
    vi.resetModules()
    const fresh = await import('./usePool')
    const pool = await fresh.loadPool(games, [row])
    expect(pool!.questions.flatMap((q) => q.occurrences)).toHaveLength(good.length)
    expect(await saved()).toEqual(good)
  }
  vi.resetModules()
})

it('版本或棋譜不同的分析不放進去', () => {
  const stale = [{ ...analyses[0], version: 2 }, { ...analyses[1], moves: ['e4'] }]
  expect(buildPracticeBundle(games, stale).games).toEqual({})
})

it('第一次打開直接用算好的，自己重新分析過的那盤才在瀏覽器裡算，結果和全部自己算一樣', async () => {
  await mergeGames(seedGames(), 'bundle')
  vi.stubGlobal('fetch', async (url: string) =>
    new Response(JSON.stringify(url.includes('practice') ? bundle : { analyses })),
  )
  const collect = vi.spyOn(questions, 'collectOccurrences')
  expect(await importBundledAnalyses()).toBe(4)
  const own = { ...analyses[0], analysedAt: 50 }
  await db.analyses.put(own)
  const pool = await loadPool(games, await db.analyses.toArray())
  expect(collect.mock.calls.map(([game]) => game.url)).toEqual([own.gameUrl])
  collect.mockRestore()

  const all = new Map(analyses.map((row) => [row.gameUrl, questions.collectOccurrences(byUrl.get(row.gameUrl)!, row)]))
  const sorted = (list: questions.Question[]) => [...list].sort((a, b) => a.id.localeCompare(b.id))
  expect(sorted(pool!.questions)).toEqual(sorted(questions.buildPool(games, all).questions))
  expect(await db.mistakes.count()).toBe(analyses.reduce((sum, row) => sum + row.turningPoints.length, 0))
})
