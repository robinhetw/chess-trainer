import { describe, expect, it } from 'vitest'
import { type Occurrence, buildPool, positionKey } from './questions'
import type { Category } from './reasons'
import { cardOf, dueQuestions, newQuestions, pickNew } from './select'
import { EMPTY_PROGRESS, recordAnswer } from './store'
import { games, occurrence } from './testData'

const standard = games.filter((game) => game.isStandard)
/** 每一題放在不同的局面，才不會被合併 */
let serial = 0
const make = (gameUrl: string, winLoss: number, category: Category = 'other', part: Partial<Occurrence> = {}) =>
  occurrence({
    gameUrl, winLoss, ply: ++serial, fen: `${serial} w - - 0 1`, reason: { category, text: '' }, ...part,
  })
const poolOf = (list: Occurrence[]) => buildPool(games, new Map([['x', list]]))
const [latest, latest2, latest3] = standard.slice(-3).reverse().map((game) => game.url)

describe('挑新題', () => {
  it('嚴重的、近的先出', () => {
    const old = standard[0].url
    const list = [make(latest, 0.2), make(latest2, 0.4), make(old, 0.5)]
    expect(pickNew(poolOf(list).questions, poolOf(list), 3).map((q) => q.id)).toEqual(
      [list[1], list[0], list[2]].map((one) => one.id),
    )
  })

  it('同一類、同一盤的往後排', () => {
    const list = [
      make(latest, 0.5, 'hung'), make(latest, 0.45, 'hung'), make(latest2, 0.4, 'hung'), make(latest3, 0.3, 'tactic'),
    ]
    expect(pickNew(poolOf(list).questions, poolOf(list), 2).map((q) => q.id)).toEqual([list[0].id, list[3].id])
  })

  it('不夠時有幾題給幾題，結果每次都一樣', () => {
    const list = [make(latest, 0.3), make(latest, 0.3)]
    const pool = poolOf(list)
    const ids = pickNew(pool.questions, pool, 5).map((q) => q.id)
    expect(ids).toHaveLength(2)
    expect(pickNew([...pool.questions].reverse(), pool, 5).map((q) => q.id)).toEqual(ids)
  })
})

it('到期的照拖了多久排；還沒到期的、小偏離沒做過的都不出', () => {
  const list = [1, 2, 3].map(() => make(latest, 0.3))
  const small = make(latest, 0, 'opening', { severity: null })
  const pool = poolOf([...list, small])
  let progress = recordAnswer(EMPTY_PROGRESS, [list[0].id], false, '2026-12-27')
  progress = recordAnswer(progress, [list[1].id], false, '2026-12-28')
  const ids = (day: string) => dueQuestions(pool, progress, day).map((q) => q.id)
  expect(ids('2026-12-28')).toEqual([list[0].id])
  expect(ids('2026-12-29')).toEqual([list[0].id, list[1].id])
  expect(newQuestions(pool, progress).map((q) => q.id)).toEqual([list[2].id])
  // 練開局時答過的小偏離，到期也會回來
  progress = recordAnswer(progress, [small.id], true, '2026-12-28')
  expect(ids('2026-12-29')).toContain(small.id)
})

it('合併的題目用哪一次的 id 記的進度都認得', () => {
  const fen = 'same w - - 0 1'
  const pool = poolOf([make(latest, 0.3, 'other', { fen }), make(latest2, 0.3, 'other', { fen })])
  const [question] = pool.questions
  for (const { id } of question.occurrences) {
    expect(cardOf(recordAnswer(EMPTY_PROGRESS, [id], true, '2026-12-28'), question)?.streak).toBe(1)
  }
  // 別台裝置記的，這台沒有那盤棋，靠局面認得
  const other = recordAnswer(EMPTY_PROGRESS, ['elsewhere#9'], true, '2026-12-28', positionKey(fen))
  expect(cardOf(other, question)?.streak).toBe(1)
})
