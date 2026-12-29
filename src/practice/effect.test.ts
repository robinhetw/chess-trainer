import { describe, expect, it } from 'vitest'
import { accuracySince, categoryTrend, mastery } from './effect'
import { type Occurrence, buildPool } from './questions'
import { EMPTY_PROGRESS, recordAnswer } from './store'
import { games, occurrence } from './testData'

const standard = games.filter((game) => game.isStandard)
const TODAY = '2026-12-29'

it('近 7 天含今天，第 8 天前的不算', () => {
  const log = ['2026-11-29', '2026-11-30', '2026-12-22', '2026-12-23', TODAY].map((day, i) => ({
    id: String(i), day, correct: i % 2 === 0,
  }))
  const progress = { ...EMPTY_PROGRESS, log }
  expect(accuracySince(progress, TODAY, 7)).toEqual({ answered: 2, correct: 1 })
  expect(accuracySince(progress, TODAY, 30)).toEqual({ answered: 4, correct: 2 })
  expect(accuracySince(EMPTY_PROGRESS, TODAY, 7)).toEqual({ answered: 0, correct: 0 })
})

it('已掌握：連續答對 3 次，答錯就退回；開局的小偏離不算進題數', () => {
  const url = standard.at(-1)!.url
  const list = [1, 3, 5].map((ply) => occurrence({ gameUrl: url, ply, fen: `${ply} w - - 0 1`, severity: ply === 5 ? null : 'mistake' }))
  const pool = buildPool(games, new Map([[url, list]]))
  let progress = EMPTY_PROGRESS
  for (const day of ['2026-12-01', '2026-12-02', '2026-12-05']) {
    for (const { id } of list) progress = recordAnswer(progress, [id], true, day)
  }
  expect(mastery(pool, progress)).toEqual({ mastered: 2, practised: 2, total: 2 })
  progress = recordAnswer(progress, [list[0].id], false, '2026-12-12')
  expect(mastery(pool, progress)).toEqual({ mastered: 1, practised: 2, total: 2 })
})

describe('各類失誤的變化', () => {
  const make = (index: number, part: Partial<Occurrence> = {}): [string, Occurrence[]] => {
    const gameUrl = standard.at(index)!.url
    return [gameUrl, [occurrence({ gameUrl, reason: { category: 'hung', text: '' }, ...part })]]
  }
  const clean = (count: number) => standard.slice(-count).map((game): [string, Occurrence[]] => [game.url, []])

  it('最近 20 盤和更早的比，換算成每 10 盤幾次；同一個局面錯兩次算兩次', () => {
    const pool = buildPool(games, new Map([...clean(40), make(-1), make(-21), make(-22), make(-23, { severity: null })]))
    expect(categoryTrend(pool, games)).toEqual({
      recentGames: 20, earlierGames: 20,
      rows: [{ category: 'hung', recent: 1, earlier: 2, recentRate: 0.5, earlierRate: 1 }],
    })
  })

  it('更早的不到 10 盤就不比', () => {
    const pool = buildPool(games, new Map([...clean(29), make(-1)]))
    expect(categoryTrend(pool, games)).toEqual({ recentGames: 20, earlierGames: 9, rows: [] })
  })
})
