import { describe, expect, it } from 'vitest'
import type { PositionEval, Score } from '../types'
import { judge, pickTurningPoints, toCp } from './scoring'

const cp = (value: number): Score => ({ type: 'cp', value })
const mate = (value: number): Score => ({ type: 'mate', value })
const after = (score: Score, end?: PositionEval['end']): PositionEval => ({ score, end })
const severity = (from: number, to: number) => judge(cp(from), after(cp(to)), 'white').severity

describe('分級', () => {
  it.each([
    [0, null],
    [69, null],
    [70, 'inaccuracy'],
    [149, 'inaccuracy'],
    [150, 'mistake'],
    [299, 'mistake'],
    [300, 'blunder'],
  ])('落差 %i', (drop, expected) => {
    expect(severity(100, 100 - drop)).toBe(expected)
    // 執黑：白方角度的分數往上才是變差
    expect(judge(cp(-100), after(cp(-100 + drop)), 'black').severity).toBe(expected)
  })

  it('走完還有 +500 以上就降一級，+499 不降', () => {
    expect(severity(1200, 800)).toBe('mistake')
    expect(severity(800, 500)).toBe('mistake')
    expect(severity(799, 499)).toBe('blunder')
    expect(severity(700, 550)).toBe('inaccuracy')
    expect(severity(600, 520)).toBeNull()
  })

  it('分數變好不算落差', () => {
    expect(judge(cp(0), after(cp(200)), 'white')).toMatchObject({ drop: 0, winLoss: 0 })
  })
})

describe('殺棋', () => {
  it('換算時當成 ±1500，一般分數也夾在裡面', () => {
    expect(toCp(mate(3), 'white')).toBe(1500)
    expect(toCp(mate(3), 'black')).toBe(-1500)
    expect(toCp(mate(-9), 'black')).toBe(1500)
    expect(toCp(cp(2400), 'white')).toBe(1500)
    expect(Object.is(toCp(cp(0), 'black'), 0)).toBe(true)
  })

  it('換一種殺法、多幾步殺，都不算失誤', () => {
    expect(judge(mate(2), after(mate(6)), 'white')).toMatchObject({ severity: null, tags: [] })
    expect(judge(mate(1), after(mate(1), 'checkmate'), 'white')).toMatchObject({ severity: null })
  })

  it.each([
    [1, true],
    [3, true],
    [4, false],
  ])('有 %i 步殺卻放掉', (moves, tagged) => {
    expect(judge(mate(moves), after(cp(0)), 'white').tags).toEqual(tagged ? ['MISSED_MATE'] : [])
    expect(judge(mate(-moves), after(cp(0)), 'black').tags).toEqual(tagged ? ['MISSED_MATE'] : [])
  })

  it('漏殺但還是大優：會降級，但一定留著標記', () => {
    expect(judge(mate(2), after(cp(900)), 'white').severity).toBe('mistake')
    expect(judge(mate(2), after(cp(1450)), 'white')).toMatchObject({
      severity: 'inaccuracy',
      tags: ['MISSED_MATE'],
    })
  })

  it('走完被 1 到 2 步殺才標 ALLOWED_MATE', () => {
    expect(judge(cp(0), after(mate(-2)), 'white').tags).toEqual(['ALLOWED_MATE'])
    expect(judge(cp(0), after(mate(1)), 'black').tags).toEqual(['ALLOWED_MATE'])
    expect(judge(cp(0), after(mate(-3)), 'white')).toMatchObject({ severity: 'blunder', tags: [] })
  })

  it('本來就逃不掉被殺時，不怪這一步', () => {
    expect(judge(mate(-5), after(mate(-1)), 'white')).toMatchObject({ severity: null, tags: [] })
    expect(judge(mate(-2), after(mate(-1)), 'white')).toMatchObject({ severity: null, tags: [] })
  })
})

it('+500 以上走成逼和是 STALEMATE_THROW，低於就不是', () => {
  const draw = after(cp(0), 'stalemate')
  expect(judge(cp(500), draw, 'white')).toMatchObject({ severity: 'blunder', tags: ['STALEMATE_THROW'] })
  expect(judge(cp(499), draw, 'white').tags).toEqual([])
  expect(judge(cp(-900), draw, 'white')).toMatchObject({ severity: null, tags: [] })
})

describe('轉折點', () => {
  const mark = (ply: number, from: number, to: number, side: 'white' | 'black' = 'white') => ({
    ply,
    side,
    ...judge(cp(from), after(cp(to)), 'white'),
  })

  it('用勝算排，輸定之後的大落差不會擠掉真正的轉折', () => {
    const early = mark(11, 50, -150)
    const lost = mark(41, -700, -1300)
    expect(lost.drop).toBeGreaterThan(early.drop)
    expect(pickTurningPoints([early, lost], 'white')).toEqual([11])
  })

  it('最多三個，由大到小，只算使用者的', () => {
    const marks = [
      mark(1, 0, -100),
      mark(3, 0, -300),
      mark(5, 0, -200),
      mark(7, 0, -400),
      mark(8, 0, -900, 'black'),
    ]
    expect(pickTurningPoints(marks, 'white')).toEqual([7, 3, 5])
    expect(pickTurningPoints([], 'white')).toEqual([])
  })
})
