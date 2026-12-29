import { Chess } from 'chess.js'
import type { PvLine, Score } from '../types'
import type { AnalysisEngine } from './gameAnalyzer'
import type { AnalyseOptions, Analysis } from './stockfishWorker'

export type ScoreOf = (fen: string, depth: number) => Score | number

/**
 * 測試用的假引擎。`scoreOf` 給走完某個局面的評分（白方角度），
 * `best` 指定某個局面的最佳手（UCI），沒指定就拿第一個合法著法。
 * `pvs` 指定某個局面、某個第一步之後的完整分析線，沒指定就一路走第一個合法著法。格式是 [局面, ...著法]。
 * 收到終局的局面會丟錯，因為那種局面不該問引擎。
 */
export class FakeEngine implements AnalysisEngine {
  calls: { fen: string; options: AnalyseOptions }[] = []
  cancels = 0
  disposed = false
  /** 設成 true 之後的 analyse 會一直等到 cancel */
  hang = false
  private release: (() => void) | null = null
  private readonly scoreOf: ScoreOf
  private readonly best: Record<string, string[]>
  private readonly pvs: string[][]

  constructor(scoreOf: ScoreOf = () => 0, best: Record<string, string[]> = {}, pvs: string[][] = []) {
    this.scoreOf = scoreOf
    this.best = best
    this.pvs = pvs
  }

  async analyse(fen: string, options: AnalyseOptions): Promise<Analysis> {
    if (this.release) throw new Error('引擎還在忙')
    this.calls.push({ fen, options })
    const chess = new Chess(fen)
    const legal = chess.moves({ verbose: true }).map((move) => move.lan as string)
    if (!legal.length) throw new Error('終局不該送進引擎')
    if (this.hang) {
      await new Promise<void>((resolve) => (this.release = resolve))
      this.release = null
      throw new Error('stopped')
    }
    await Promise.resolve()
    const { depth, multiPv = 1, searchMoves } = options
    const roots = searchMoves ?? [...new Set([...(this.best[fen] ?? []), ...legal])]
    const lines = roots.slice(0, multiPv).map((uci, i): PvLine => {
      const next = new Chess(fen)
      next.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
      const value = this.scoreOf(searchMoves ? next.fen() : fen, depth)
      const score: Score = typeof value === 'number' ? { type: 'cp', value } : value
      const replies: string[] = []
      while (replies.length < 4 && !next.isGameOver()) {
        const [reply] = next.moves({ verbose: true })
        next.move(reply)
        replies.push(reply.lan)
      }
      const pv = this.pvs.find(([root, first]) => root === fen && first === uci)?.slice(1)
      return { rank: i + 1, depth, score, moves: pv ?? [uci, ...replies] }
    })
    return { fen, bestMove: lines[0].moves[0], terminal: null, lines }
  }

  async cancel(): Promise<void> {
    this.cancels++
    this.release?.()
    await Promise.resolve()
  }

  dispose(): void {
    this.disposed = true
  }
}
