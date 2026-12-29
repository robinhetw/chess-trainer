import type { ApiGame, ProfileStats } from '../types'

type Obj = Record<string, unknown>
const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isNumber = (value: unknown): value is number => Number.isFinite(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
const TWO_DAYS_SECONDS = 2 * 24 * 60 * 60
/** Unix 秒。上限擋掉誤傳的毫秒值，也避免日期格式化出錯。 */
const isTime = (value: unknown) => isNumber(value) && value > 0 && value < 1e11
const isMissing = (value: unknown) => value === undefined || value === null

const isPlayer = (value: unknown) =>
  isObject(value) && isText(value.username) && isNumber(value.rating) && isText(value.result)

const isAccuracies = (value: unknown) =>
  isObject(value) && isNumber(value.white) && isNumber(value.black)

/**
 * 必要欄位都在、型別也對，才算有效的對局。
 * 比現在晚超過兩天的對局時間一定是錯的，收下來會讓之後的同步從錯的月份開始抓。
 */
function hasRequiredFields(value: unknown, nowMs: number): value is Obj {
  return (
    isObject(value) &&
    isText(value.url) &&
    value.url.startsWith('https://') &&
    isTime(value.end_time) &&
    (value.end_time as number) <= nowMs / 1000 + TWO_DAYS_SECONDS &&
    isText(value.time_class) &&
    isText(value.rules) &&
    isPlayer(value.white) &&
    isPlayer(value.black)
  )
}

/**
 * 必要欄位有問題就回傳 null。選填欄位（棋譜、精準度、起始局面）壞掉時只拿掉那一欄，對局照留。
 */
export function cleanGame(value: unknown, nowMs = Date.now()): ApiGame | null {
  if (!hasRequiredFields(value, nowMs)) return null
  const game = { ...value }
  if (typeof game.pgn !== 'string') delete game.pgn
  if (typeof game.initial_setup !== 'string') delete game.initial_setup
  if (!isAccuracies(game.accuracies)) delete game.accuracies
  return game as unknown as ApiGame
}

export function splitGames(
  values: unknown[],
  nowMs = Date.now(),
): { valid: ApiGame[]; skipped: number } {
  const valid = values.map((value) => cleanGame(value, nowMs)).filter((game) => game !== null)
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
