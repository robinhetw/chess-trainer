import 'fake-indexeddb/auto'
import { expect, it, vi } from 'vitest'
import * as questions from './questions'
import { fixtureAnalyses, games } from './testData'
import { loadPool } from './usePool'

it('算過的不重算；重新分析的那盤才重算；分析過但沒有錯的也算分析過', async () => {
  const collect = vi.spyOn(questions, 'collectOccurrences')
  const analyses = fixtureAnalyses().slice(0, 4)
  const first = await loadPool(games, analyses)
  expect(first!.analysed.size).toBe(4)
  expect(collect).toHaveBeenCalledTimes(4)

  expect((await loadPool(games, analyses))!.questions).toEqual(first!.questions)
  expect(collect).toHaveBeenCalledTimes(4)

  const again = [{ ...analyses[0], analysedAt: 5, marks: [], drops: analyses[0].drops.map(() => 0) }, ...analyses.slice(1)]
  const next = await loadPool(games, again)
  expect(collect).toHaveBeenCalledTimes(5)
  expect(next!.analysed.size).toBe(4)
  expect(next!.questions.some((q) => q.main.gameUrl === analyses[0].gameUrl)).toBe(false)
})
