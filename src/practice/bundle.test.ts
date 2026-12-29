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
  expect(precomputed(bundle, row)?.occurrences).toEqual(questions.collectOccurrences(byUrl.get(row.gameUrl)!, row))
  expect(precomputed(bundle, row)?.cards).toEqual(toMistakeCards(byUrl.get(row.gameUrl)!, row))
  expect(precomputed(bundle, { ...row, analysedAt: 99 })).toBeUndefined()
  expect(precomputed({ ...bundle, version: bundle.version - 1 }, row)).toBeUndefined()
  expect(precomputed(null, row)).toBeUndefined()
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
