import type { ApiGame, ProfileStats } from '../types'

type Obj = Record<string, unknown>
const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isNumber = (value: unknown): value is number => Number.isFinite(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
/** Unix 秒。上限擋掉誤傳的毫秒值，也避免日期格式化出錯。 */
const isTime = (value: unknown) => isNumber(value) && value > 0 && value < 1e11
const isMissing = (value: unknown) => value === undefined || value === null

const isPlayer = (value: unknown) =>
  isObject(value) && isText(value.username) && isNumber(value.rating) && isText(value.result)

const isAccuracies = (value: unknown) =>
  isMissing(value) || (isObject(value) && isNumber(value.white) && isNumber(value.black))

/** 畫面和統計會用到的欄位都在、型別也對，才算有效的對局。 */
export function isValidGame(value: unknown): value is ApiGame {
  return (
    isObject(value) &&
    isText(value.url) &&
    value.url.startsWith('https://') &&
    isTime(value.end_time) &&
    isText(value.time_class) &&
    isText(value.rules) &&
    isPlayer(value.white) &&
    isPlayer(value.black) &&
    (value.pgn === undefined || typeof value.pgn === 'string') &&
    isAccuracies(value.accuracies)
  )
}

export function splitGames(values: unknown[]): { valid: ApiGame[]; skipped: number } {
  const valid = values.filter(isValidGame)
  return { valid, skipped: values.length - valid.length }
}

const isRatingPoint = (value: unknown) =>
  isMissing(value) || (isObject(value) && isNumber(value.rating) && isTime(value.date))

const isSection = (value: unknown, points: string[]) =>
  isMissing(value) || (isObject(value) && points.every((key) => isRatingPoint(value[key])))

/** 至少要有一種積分，而且會顯示的數字都正常。 */
export function isValidStats(value: unknown): value is ProfileStats {
  return (
    isObject(value) &&
    [value.chess_daily, value.chess_rapid, value.tactics].some(isObject) &&
    isSection(value.chess_daily, ['last', 'best']) &&
    isSection(value.chess960_daily, ['last', 'best']) &&
    isSection(value.chess_rapid, ['last', 'best']) &&
    isSection(value.tactics, ['highest', 'lowest'])
  )
}
