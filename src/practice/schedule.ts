/** 日期一律用使用者電腦的日曆日，寫成 2026-12-29。晚上答完，隔天早上就算下一天。 */
export type Day = string

const pad = (value: number) => String(value).padStart(2, '0')

export function toDay(date: Date): Day {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** 用年月日加，不用 24 小時加，換日光節約時間也不會差一天。 */
export function addDays(day: Day, days: number): Day {
  const [year, month, date] = day.split('-').map(Number)
  return toDay(new Date(year, month - 1, date + days))
}

/** 例如 1/5 */
export function formatDay(day: Day): string {
  const [, month, date] = day.split('-').map(Number)
  return `${month}/${date}`
}

/** 連續答對第 1、2、3、4 次之後隔幾天，再來都是 14 天 */
export const INTERVALS = [1, 3, 7, 14]
/** 到期時連續答對這麼多次算掌握 */
export const MASTERED_STREAK = 3

/** 一題的複習進度。 */
export interface CardState {
  /** 到期時連續答對幾次，提早練的不算 */
  streak: number
  due: Day
  last: Day
}

/** 還沒到期就先拿來練 */
export const isEarly = (card: CardState | undefined, today: Day) =>
  card !== undefined && !isDue(card, today)

/**
 * 答對就隔久一點，答錯隔天再來，從頭算起。
 * 還沒到期就答對的不算數：間隔、到期日、連續次數都不動，免得連練幾天就被當成記住了。
 */
export function grade(card: CardState | undefined, correct: boolean, today: Day): CardState {
  if (!correct) return { streak: 0, due: addDays(today, 1), last: today }
  if (card && isEarly(card, today)) return { ...card, last: today }
  const streak = (card?.streak ?? 0) + 1
  const interval = INTERVALS[Math.min(streak, INTERVALS.length) - 1]
  return { streak, due: addDays(today, interval), last: today }
}

export const isDue = (card: CardState, today: Day) => card.due <= today
export const isMastered = (card: CardState | undefined) => (card?.streak ?? 0) >= MASTERED_STREAK
