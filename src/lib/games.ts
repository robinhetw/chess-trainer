import { cleanGame } from './validate'
import type { ApiGame, GameSummary, Outcome } from '../types'

export const USERNAME = 'RobinTWno1'
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

const DRAW_RESULTS = new Set([
  'agreed',
  'stalemate',
  'repetition',
  'insufficient',
  '50move',
  'timevsinsufficient',
])

function toOutcome(result: string): Outcome {
  if (result === 'win') return 'win'
  return DRAW_RESULTS.has(result) ? 'draw' : 'loss'
}

/** 從 PGN 取出 SAN 著法，不驗證合法性，所以遇到任何內容都不會丟錯。 */
export function parseMoves(pgn: string | undefined): string[] {
  if (!pgn) return []
  return pgn
    .replace(/^\s*\[.*\]\s*$/gm, '')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\d+\.+/g, ' ')
    .split(/\s+/)
    .filter((token) => token && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(token))
}

/** 使用者不在這盤棋裡就回傳 null。 */
export function summarize(game: ApiGame): GameSummary | null {
  const user = USERNAME.toLowerCase()
  const isWhite = game.white.username.toLowerCase() === user
  if (!isWhite && game.black.username.toLowerCase() !== user) return null

  const me = isWhite ? game.white : game.black
  const opponent = isWhite ? game.black : game.white
  const side = isWhite ? 'white' : 'black'
  const outcome = toOutcome(me.result)
  const isStandard = game.rules === 'chess'
  return {
    url: game.url,
    endTime: game.end_time,
    side,
    outcome,
    reason: outcome === 'win' ? opponent.result : me.result,
    opponent: opponent.username,
    opponentRating: opponent.rating,
    accuracy: game.accuracies?.[side] ?? null,
    timeClass: game.time_class,
    rules: game.rules,
    isStandard,
    startFen: game.initial_setup || START_FEN,
    moves: isStandard ? parseMoves(game.pgn) : [],
  }
}

/** 由舊到新。壞掉的紀錄直接略過，不讓一筆壞資料拖垮整頁。 */
export function summarizeAll(games: ApiGame[]): GameSummary[] {
  return games
    .map((game) => cleanGame(game))
    .map((game) => game && summarize(game))
    .filter((game) => game !== null)
    .sort((a, b) => a.endTime - b.endTime)
}
