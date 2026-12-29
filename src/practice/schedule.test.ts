import { describe, expect, it } from 'vitest'
import { type CardState, addDays, formatDay, grade, isDue, isMastered, toDay } from './schedule'

describe('日期', () => {
  it('用電腦的日曆日，不是 UTC，也不是滿 24 小時', () => {
    expect(toDay(new Date(2026, 11, 29, 0, 1))).toBe('2026-12-29')
    expect(toDay(new Date(2026, 11, 29, 23, 59))).toBe('2026-12-29')
  })
  it('跨月、跨年、閏年', () => {
    expect(addDays('2026-12-29', 3)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31')
    expect(formatDay('2027-01-05')).toBe('1/5')
  })
})

describe('間隔複習', () => {
  it('答對隔 1、3、7、14 天，之後都是 14 天', () => {
    let card: CardState | undefined
    let day = '2026-12-29'
    const gaps: number[] = []
    for (let i = 0; i < 6; i++) {
      card = grade(card, true, day)
      gaps.push((Date.parse(card.due) - Date.parse(day)) / 86_400_000)
      day = card.due
    }
    expect(gaps).toEqual([1, 3, 7, 14, 14, 14])
  })

  it('還沒到期就答對，間隔、到期日、連續次數都不動，也不能靠連練幾天算掌握', () => {
    const card = grade({ streak: 1, due: '2026-12-29', last: '2026-12-28' }, true, '2026-12-29')
    expect(card).toEqual({ streak: 2, due: '2027-01-01', last: '2026-12-29' })
    const early = grade(grade(card, true, '2026-12-30'), true, '2026-12-31')
    expect(early).toEqual({ streak: 2, due: '2027-01-01', last: '2026-12-31' })
    expect(isMastered(early)).toBe(false)
    // 到期那天答對才往下走；提早答錯照樣重來
    expect(grade(early, true, '2027-01-01')).toEqual({ streak: 3, due: '2027-01-08', last: '2027-01-01' })
    expect(grade(card, false, '2026-12-30')).toEqual({ streak: 0, due: '2026-12-31', last: '2026-12-30' })
  })

  it('答錯隔天再出，間隔從頭算', () => {
    const wrong = grade({ streak: 3, due: '2026-12-29', last: '2026-12-22' }, false, '2026-12-29')
    expect(wrong).toEqual({ streak: 0, due: '2026-12-30', last: '2026-12-29' })
    expect(isDue(wrong, '2026-12-29')).toBe(false)
    expect(isDue(wrong, '2026-12-30')).toBe(true)
    expect(grade(wrong, true, '2026-12-30').due).toBe('2026-12-31')
  })

  it('連續答對三次算掌握，答錯就不算', () => {
    expect(isMastered(undefined)).toBe(false)
    expect(isMastered({ streak: 2, due: '', last: '' })).toBe(false)
    const card = { streak: 3, due: '2026-12-29', last: '2026-12-22' }
    expect(isMastered(card)).toBe(true)
    expect(isMastered(grade(card, false, '2026-12-29'))).toBe(false)
  })
})
