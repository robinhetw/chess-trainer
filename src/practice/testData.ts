import { readFileSync } from 'node:fs'
import { ANALYSIS_VERSION, replay } from '../engine/gameAnalyzer'
import { summarizeAll } from '../lib/games'
import { seedGames } from '../testing'
import type { GameAnalysis, GameSummary, MoveMark } from '../types'
import type { Occurrence } from './questions'

/** 測試共用的資料和小工具。 */

export const games = summarizeAll(seedGames())
export const byUrl = new Map(games.map((game) => [game.url, game]))
export const gameOf = (id: string): GameSummary => games.find((game) => game.url.endsWith(`/${id}`))!

/** 固定的 17 盤真實分析。舊格式沒有 drops 和 bestMoves 時，用標記補。 */
export function fixtureAnalyses(file = 'src/fixtures/analyses.json'): GameAnalysis[] {
  const raw = JSON.parse(readFileSync(file, 'utf8')) as GameAnalysis[] | { analyses: GameAnalysis[] }
  return (Array.isArray(raw) ? raw : raw.analyses).map((row) => {
    if (row.drops) return row
    const marks = new Map(row.marks.map((mark) => [mark.ply, mark]))
    return {
      ...row,
      version: ANALYSIS_VERSION,
      drops: row.moves.map((_, i) => marks.get(i + 1)?.drop ?? 0),
      bestMoves: row.moves.map((_, i) => marks.get(i + 1)?.bestMove ?? ''),
    }
  })
}

/** 一盤「什麼都沒錯」的分析，再把指定的標記或落差放進去。最佳手一定要給。 */
export function analysisOf(
  game: GameSummary,
  changes: { ply: number; best: string; drop: number; mark?: Partial<MoveMark> }[],
): GameAnalysis {
  const { moves } = replay(game)
  const cp = (value: number) => ({ type: 'cp' as const, value })
  const sign = game.side === 'white' ? 1 : -1
  const analysis: GameAnalysis = {
    gameUrl: game.url,
    version: ANALYSIS_VERSION,
    side: game.side,
    moves: game.moves,
    evals: Array.from({ length: moves.length + 1 }, () => ({ score: cp(0) })),
    bestMoves: moves.map((move) => move.uci),
    drops: moves.map(() => 0),
    marks: [],
    turningPoints: [],
    analysedAt: 1,
  }
  for (const { ply, best, drop, mark } of changes) {
    analysis.bestMoves[ply - 1] = best
    analysis.drops[ply - 1] = drop
    analysis.evals[ply] = { score: cp(-drop * sign) }
    if (!mark) continue
    analysis.marks.push({
      ply,
      side: game.side,
      severity: drop >= 300 ? 'blunder' : 'mistake',
      tags: [],
      drop,
      winLoss: drop / 1000,
      before: cp(0),
      after: { score: cp(-drop * sign) },
      bestMove: best,
      topLines: [{ rank: 1, depth: 16, score: cp(0), moves: [best] }],
      punishPv: [],
      bestPv: [best],
      ...mark,
    })
  }
  return analysis
}

export function occurrence(part: Partial<Occurrence> = {}): Occurrence {
  const gameUrl = part.gameUrl ?? games.at(-1)!.url
  const ply = part.ply ?? 5
  return {
    id: `${gameUrl}#${ply}`,
    gameUrl,
    ply,
    fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
    side: 'white',
    played: 'd1h5',
    playedSan: 'Qh5',
    best: 'g1f3',
    bestSan: 'Nf3',
    drop: 200,
    winLoss: 0.2,
    severity: 'mistake',
    before: { type: 'cp', value: 40 },
    after: { score: { type: 'cp', value: -160 } },
    lines: [
      { move: 'g1f3', score: { type: 'cp', value: 40 } },
      { move: 'b1c3', score: { type: 'cp', value: -10 } },
      { move: 'f1c4', score: { type: 'cp', value: -11 } },
    ],
    reason: { category: 'other', text: '引擎認為這步更好：Nf3。' },
    ...part,
  }
}
