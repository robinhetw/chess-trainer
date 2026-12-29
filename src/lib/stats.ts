import type { GameSummary, Side } from '../types'

export interface Tally {
  total: number
  win: number
  loss: number
  draw: number
}

export function tally(games: GameSummary[]): Tally {
  const result: Tally = { total: games.length, win: 0, loss: 0, draw: 0 }
  for (const game of games) result[game.outcome]++
  return result
}

export function winRate(t: Tally): number {
  return t.total ? t.win / t.total : 0
}

/** 得分率：贏算 1 分，和算半分。 */
export function scoreRate(t: Tally): number {
  return t.total ? (t.win + t.draw / 2) / t.total : 0
}

// ---- 開局紅黑榜 ----

/** 少於這個盤數就不上榜，免得一兩盤的輸贏帶歪結論。 */
export const MIN_OPENING_GAMES = 5
export const GOOD_SCORE = 0.55
export const BAD_SCORE = 0.4
export const HOTSPOT_SCORE = 0.3

/** 從雙方各走一步，看到雙方各走兩步。 */
const OPENING_PLIES = [2, 3, 4]

export interface OpeningLine {
  /** 例如 "1. d4 d5 2. e3" */
  name: string
  tally: Tally
  score: number
  group: 'good' | 'even' | 'bad'
  isHotspot: boolean
}

export function formatMoves(moves: string[]): string {
  return moves.map((move, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${move}` : move)).join(' ')
}

/** 任一條著法開頭的戰績，只算標準棋。 */
export function openingTally(games: GameSummary[], side: Side, moves: string[]): Tally {
  return tally(
    games.filter(
      (g) => g.isStandard && g.side === side && moves.every((move, i) => g.moves[i] === move),
    ),
  )
}

/** 由差到好。較深的變化也會算進它上層的開局。 */
export function openingLines(games: GameSummary[], side: Side): OpeningLine[] {
  const own = games.filter((g) => g.isStandard && g.side === side)
  const buckets = new Map<string, GameSummary[]>()
  for (const game of own) {
    for (const plies of OPENING_PLIES) {
      if (game.moves.length < plies) continue
      const name = formatMoves(game.moves.slice(0, plies))
      const bucket = buckets.get(name)
      if (bucket) bucket.push(game)
      else buckets.set(name, [game])
    }
  }
  return [...buckets]
    .filter(([, bucket]) => bucket.length >= MIN_OPENING_GAMES)
    .map(([name, bucket]): OpeningLine => {
      const t = tally(bucket)
      const score = scoreRate(t)
      return {
        name,
        tally: t,
        score,
        group: score >= GOOD_SCORE ? 'good' : score <= BAD_SCORE ? 'bad' : 'even',
        isHotspot: score <= HOTSPOT_SCORE,
      }
    })
    .sort((a, b) => a.score - b.score || b.tally.total - a.tally.total)
}

// ---- 精準度 ----

export const ROLLING_WINDOW = 10

export interface AccuracyPoint {
  game: GameSummary
  accuracy: number
  /** 含這盤在內最近 10 盤的平均；前 9 盤沒有 */
  rolling: number | null
}

/** 只算標準棋，由舊到新。 */
export function accuracyTrend(games: GameSummary[]): AccuracyPoint[] {
  const rated = games.filter((g) => g.isStandard && g.accuracy !== null)
  return rated.map((game, i) => ({
    game,
    accuracy: game.accuracy!,
    rolling:
      i + 1 < ROLLING_WINDOW
        ? null
        : mean(rated.slice(i + 1 - ROLLING_WINDOW, i + 1).map((g) => g.accuracy!)),
  }))
}

export function mean(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length
}

/** 標準棋裡精準度最低的幾盤。`since` 是 Unix 秒。 */
export function reviewFirst(games: GameSummary[], count: number, since = 0): GameSummary[] {
  return games
    .filter((g) => g.isStandard && g.accuracy !== null && g.endTime >= since)
    .sort((a, b) => a.accuracy! - b.accuracy!)
    .slice(0, count)
}
