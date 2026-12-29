import { validateFen } from 'chess.js'
import { replay } from '../engine/gameAnalyzer'
import { describeMark, playLine } from '../engine/lines'
import { INACCURACY_DROP, MISTAKE_DROP } from '../engine/scoring'
import type { GameAnalysis, GameSummary, PositionEval, Score, Side } from '../types'
import { CATEGORIES, type Category, OPENING_MOVES, type Reason, findReason, openingReason } from './reasons'

/** 和最佳手差這麼多以內都算答對（centipawn） */
export const ACCEPT_CP = 50

/** 收題或理由的規則有改就加一，本機存的舊結果才會重算。 */
export const COLLECT_VERSION = 3

/** 某一盤棋裡的一步錯棋。 */
export interface Occurrence {
  /** `${gameUrl}#${ply}`，重新分析後也不變 */
  id: string
  gameUrl: string
  ply: number
  /** 走錯之前的局面 */
  fen: string
  side: Side
  /** UCI 和 SAN */
  played: string
  playedSan: string
  best: string
  bestSan: string
  drop: number
  winLoss: number
  /** 失誤或嚴重失誤，會進錯題本。null 是開局裡差得比較少的，只有「練這條」會用到 */
  severity: 'mistake' | 'blunder' | null
  before: Score
  after: PositionEval
  /** 引擎細看過的前幾名，第一步和分數 */
  lines: { move: string; score: Score }[]
  reason: Reason
}

/** 要收哪幾步，只看分析結果，不用重走棋譜。 */
function pliesToCollect(game: GameSummary, analysis: GameAnalysis): number[] {
  const marks = new Map(analysis.marks.map((mark) => [mark.ply, mark]))
  return game.moves.flatMap((_, i) => {
    const mark = marks.get(i + 1)
    if (mark && mark.side !== game.side) return []
    if (mark && mark.severity !== 'inaccuracy') return [i + 1]
    const drop = analysis.drops[i]
    const limit = mark ? MISTAKE_DROP : INACCURACY_DROP
    return i < OPENING_MOVES * 2 && drop > ACCEPT_CP && drop < limit ? [i + 1] : []
  })
}

const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
const isMove = (value: unknown) => typeof value === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(value)
const isScore = (value: Score | undefined) =>
  (value?.type === 'cp' || value?.type === 'mate') && Number.isFinite(value.value)

/**
 * 事先算好或以前存下來的題目還能不能用。欄位壞掉、少了題目，或和分析結果對不起來，都要重算。
 * 只比對分析結果，不重走棋譜，所以很快。
 */
export function isIntact(list: unknown, game: GameSummary, analysis: GameAnalysis): list is Occurrence[] {
  if (!Array.isArray(list) || !Array.isArray(analysis.drops)) return false
  const allowed = new Set(pliesToCollect(game, analysis))
  const plies = new Set<number>()
  for (const one of list as (Partial<Occurrence> | null)[]) {
    const ply = one?.ply
    if (!one || ply === undefined || !allowed.has(ply) || plies.has(ply)) return false
    plies.add(ply)
    const mark = analysis.marks.find((row) => row.ply === ply)
    const severity = mark && mark.severity !== 'inaccuracy' ? mark.severity : null
    const matches =
      one.id === `${game.url}#${ply}` &&
      one.gameUrl === game.url &&
      one.side === game.side &&
      one.playedSan === game.moves[ply - 1] &&
      one.best === (mark?.bestMove ?? analysis.bestMoves[ply - 1]) &&
      one.drop === analysis.drops[ply - 1] &&
      one.severity === severity
    const readable =
      isMove(one.played) &&
      isText(one.bestSan) &&
      isText(one.fen) &&
      validateFen(one.fen).ok &&
      one.fen.split(' ')[1] === (game.side === 'white' ? 'w' : 'b') &&
      Number.isFinite(one.winLoss) &&
      isScore(one.before) &&
      isScore(one.after?.score) &&
      Array.isArray(one.lines) &&
      one.lines.every((line) => isMove(line?.move) && isScore(line.score)) &&
      CATEGORIES.includes(one.reason?.category as Category) &&
      isText(one.reason?.text)
    if (!matches || !readable) return false
  }
  // 失誤一定會變成題目，一題都不能少
  return analysis.marks.every((mark) => mark.side !== game.side || mark.severity === 'inaccuracy' || plies.has(mark.ply))
}

/**
 * 從一盤的分析結果找出自己走錯的地方：
 * - 失誤和嚴重失誤都收。還大幅領先、已經被降成小失誤的不收。
 * - 前 12 步另外收差超過 50 分的，給「練這條」用。50 分以內答題時會算對，拿來考沒有意義。
 *
 * drops 裡大部分是淺層的結果，但自己的著法只要差到 40 分以上，分析時就一定用深度 16 細看過，
 * 所以這裡收進來的都不是只靠淺層的數字。
 */
export function collectOccurrences(game: GameSummary, analysis: GameAnalysis): Occurrence[] {
  const marks = new Map(analysis.marks.map((mark) => [mark.ply, mark]))
  const plies = pliesToCollect(game, analysis)
  if (!plies.length) return []

  const { fens, moves } = replay({ ...game, moves: game.moves.slice(0, plies.at(-1)) })
  return plies.flatMap((ply): Occurrence[] => {
    const move = moves[ply - 1]
    if (move.side !== game.side) return []
    const fen = fens[ply - 1]
    const mark = marks.get(ply)
    const best = mark?.bestMove ?? analysis.bestMoves[ply - 1]
    const bestSan = playLine(fen, [best])[0]?.san
    if (!bestSan || best === move.uci) return []
    return [
      {
        id: `${game.url}#${ply}`,
        gameUrl: game.url,
        ply,
        fen,
        side: game.side,
        played: move.uci,
        playedSan: move.san,
        best,
        bestSan,
        drop: analysis.drops[ply - 1],
        winLoss: mark?.winLoss ?? 0,
        severity: mark && mark.severity !== 'inaccuracy' ? mark.severity : null,
        before: mark?.before ?? analysis.evals[ply - 1].score,
        after: mark?.after ?? analysis.evals[ply],
        lines: (mark?.topLines ?? []).map(({ moves: [first], score }) => ({ move: first, score })),
        reason: mark
          ? findReason({ mark, facts: describeMark(mark, fen, move.uci), fen })
          : openingReason(ply, bestSan),
      },
    ]
  })
}

/** 一題。不同盤下到同一個局面都走錯時，合成一題。 */
export interface Question {
  /** 最早那次的 id，之後再下到同一個局面也不會變 */
  id: string
  fen: string
  side: Side
  /** 出題和揭曉用的那一次：最近的失誤，沒有失誤就是最近的一次 */
  main: Occurrence
  /** 由新到舊 */
  occurrences: Occurrence[]
  isMistake: boolean
}

/** 同一個局面：擺法、輪誰走、入堡權、吃過路兵都一樣，不管是第幾步。 */
export const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ')

export interface Pool {
  questions: Question[]
  games: Map<string, GameSummary>
  /** 分析過的對局網址 */
  analysed: ReadonlySet<string>
}

/** 每一盤分析過的棋和它收到的錯棋，沒有錯棋的也要給空陣列。 */
export function buildPool(games: GameSummary[], collected: Map<string, Occurrence[]>): Pool {
  const byUrl = new Map(games.map((game) => [game.url, game]))
  const time = (one: Occurrence) => byUrl.get(one.gameUrl)!.endTime
  const groups = new Map<string, Occurrence[]>()
  for (const one of [...collected.values()].flat()) {
    if (!byUrl.has(one.gameUrl)) continue
    const key = positionKey(one.fen)
    const group = groups.get(key)
    if (group) group.push(one)
    else groups.set(key, [one])
  }
  const questions = [...groups.values()].map((group): Question => {
    const sorted = group.sort(
      (a, b) => time(b) - time(a) || b.gameUrl.localeCompare(a.gameUrl) || b.ply - a.ply,
    )
    const main = sorted.find((one) => one.severity) ?? sorted[0]
    return {
      id: sorted.at(-1)!.id,
      fen: main.fen,
      side: main.side,
      main,
      occurrences: sorted,
      isMistake: main.severity !== null,
    }
  })
  return { questions, games: byUrl, analysed: new Set(collected.keys()) }
}

/** 用任何一次的 id 都找得到題目。 */
export function questionIndex(questions: Question[]): Map<string, Question> {
  return new Map(questions.flatMap((q) => q.occurrences.map((one) => [one.id, q] as const)))
}
