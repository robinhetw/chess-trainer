import type { GameSummary } from '../types'
import { cardOf } from './select'
import type { Pool } from './questions'
import { CATEGORIES, type Category } from './reasons'
import { type Day, addDays, isMastered } from './schedule'
import { type Progress, dailyAnswers } from './store'

export interface Accuracy {
  answered: number
  correct: number
}

/** 含今天在內最近幾天的作答。每題每天只算第一次。 */
export function accuracySince({ log }: Progress, today: Day, days: number): Accuracy {
  const from = addDays(today, 1 - days)
  const rows = dailyAnswers(log).filter((row) => row.day >= from && row.day <= today)
  return { answered: rows.length, correct: rows.filter((row) => row.correct).length }
}

export interface Mastery {
  mastered: number
  practised: number
  total: number
}

/** 只算錯題本裡的題目。 */
export function mastery({ questions }: Pool, progress: Progress): Mastery {
  const cards = questions.filter((q) => q.isMistake).map((q) => cardOf(progress, q))
  return {
    mastered: cards.filter(isMastered).length,
    practised: cards.filter((card) => card !== undefined).length,
    total: cards.length,
  }
}

/** 最近這麼多盤和更早的比 */
export const RECENT_GAMES = 20
/** 更早的不到這麼多盤就不比 */
export const MIN_EARLIER_GAMES = 10

export interface CategoryChange {
  category: Category
  /** 失誤次數 */
  recent: number
  earlier: number
  /** 平均每 10 盤幾次 */
  recentRate: number
  earlierRate: number
}

export interface CategoryTrend {
  recentGames: number
  earlierGames: number
  /** 更早的盤數不夠時是空的 */
  rows: CategoryChange[]
}

/**
 * 各類失誤變多還是變少：最近 20 盤和更早的比，平均每 10 盤出現幾次。
 * 看的是實戰，不是答題。只算分析過的標準棋，同一個局面錯兩次就算兩次。games 由舊到新。
 */
export function categoryTrend(
  { questions, analysed }: Pool,
  games: GameSummary[],
): CategoryTrend {
  const played = games.filter((game) => analysed.has(game.url))
  const recent = new Set(played.slice(-RECENT_GAMES).map((game) => game.url))
  const earlierGames = played.length - recent.size
  if (earlierGames < MIN_EARLIER_GAMES) return { recentGames: recent.size, earlierGames, rows: [] }

  const mistakes = questions.flatMap((q) => q.occurrences).filter((one) => one.severity)
  const rows = CATEGORIES.map((category): CategoryChange => {
    const same = mistakes.filter((one) => one.reason.category === category)
    const inRecent = same.filter((one) => recent.has(one.gameUrl)).length
    const earlier = same.length - inRecent
    return {
      category,
      recent: inRecent,
      earlier,
      recentRate: (inRecent / recent.size) * 10,
      earlierRate: (earlier / earlierGames) * 10,
    }
  })
  return { recentGames: recent.size, earlierGames, rows: rows.filter((row) => row.recent + row.earlier) }
}
