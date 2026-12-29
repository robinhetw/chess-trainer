import { openingLines, type OpeningLine } from '../lib/stats'
import { parseMoves } from '../lib/games'
import type { GameSummary, Side } from '../types'
import { type Occurrence, type Pool, type Question } from './questions'
import { OPENING_MOVES } from './reasons'

/** 一條開局一次最多練幾題 */
export const OPENING_QUESTIONS = 5

export interface LineQuestion {
  question: Question
  /** 這條開局裡有幾盤棋在這個局面走錯 */
  games: number
}

export interface OpeningPractice {
  side: Side
  moves: string[]
  /** 這條開局下過幾盤標準棋 */
  total: number
  /** 其中有幾盤分析過 */
  analysed: number
  /** 最常走錯的在最前面 */
  list: LineQuestion[]
}

/**
 * 這條開局的前 12 步裡，走錯的局面。走錯的盤數多的排前面，一樣多就看總共虧了多少分。
 * 別條開局轉進來的同一個局面不算在盤數裡。
 */
export function practiceLine(
  { questions, games, analysed }: Pool,
  side: Side,
  moves: string[],
): OpeningPractice {
  const inLine = new Set(
    [...games.values()]
      .filter((g) => g.isStandard && g.side === side && moves.every((move, i) => g.moves[i] === move))
      .map((game) => game.url),
  )
  const rows = questions.flatMap((question) => {
    const here = question.occurrences.filter(
      (one) => inLine.has(one.gameUrl) && one.ply <= OPENING_MOVES * 2,
    )
    if (!here.length) return []
    return [{ question, games: new Set(here.map((one) => one.gameUrl)).size, lost: totalDrop(here) }]
  })
  rows.sort((a, b) => b.games - a.games || b.lost - a.lost || a.question.id.localeCompare(b.question.id))
  return {
    side,
    moves,
    total: inLine.size,
    analysed: [...inLine].filter((url) => analysed.has(url)).length,
    list: rows.slice(0, OPENING_QUESTIONS).map(({ question, games }) => ({ question, games })),
  }
}

const totalDrop = (list: Occurrence[]) => list.reduce((total, one) => total + one.drop, 0)

export interface WeakLine {
  side: Side
  line: OpeningLine
  moves: string[]
}

/** 黑榜上的開局，雙方都算，由差到好。 */
export function weakLines(games: GameSummary[]): WeakLine[] {
  return (['white', 'black'] as const)
    .flatMap((side) =>
      openingLines(games, side)
        .filter((line) => line.group === 'bad')
        .map((line) => ({ side, line, moves: parseMoves(line.name) })),
    )
    .sort((a, b) => a.line.score - b.line.score || b.line.tally.total - a.line.tally.total)
}

export const openingPath = (side: Side, moves: string[]) =>
  `/lab/opening?${new URLSearchParams({ side, line: moves.join(' ') })}`
