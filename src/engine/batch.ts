import { UserError } from '../lib/errors'
import type { GameAnalysis, GameSummary } from '../types'
import { isCurrent } from './gameAnalyzer'

/** 批次分析（scripts/batch-analyze.mjs）用的規則，網站本身不會用到。 */

const idOf = (url: string) => url.split('/').at(-1)!

export interface BatchPlan {
  /** 要分析的，依順序 */
  todo: GameSummary[]
  /** 存檔裡還能用的，不用重跑 */
  done: GameAnalysis[]
}

/**
 * 決定要跑哪些棋。只跑標準棋，跳過存檔裡規則版本、執棋方和棋譜都一樣的。
 * 沒指定 ids 時，`first` 裡的先跑，其他由新到舊；有指定就照指定的順序。
 */
export function planBatch(
  games: GameSummary[],
  saved: GameAnalysis[],
  { ids = [], first = [], limit = Infinity }: { ids?: string[]; first?: string[]; limit?: number } = {},
): BatchPlan {
  const standard = games.filter((game) => game.isStandard && game.moves.length)
  const byId = new Map(standard.map((game) => [idOf(game.url), game]))
  const unknown = ids.filter((id) => !byId.has(id))
  if (unknown.length) throw new UserError(`找不到這幾盤標準棋：${unknown.join('、')}`)

  const newestFirst = [...standard].sort((a, b) => b.endTime - a.endTime).map((game) => idOf(game.url))
  const order = new Set(ids.length ? ids : [...first.filter((id) => byId.has(id)), ...newestFirst])

  const byUrl = new Map(standard.map((game) => [game.url, game]))
  const done = saved.filter((row) => {
    const game = byUrl.get(row.gameUrl)
    return game !== undefined && isCurrent(row, game)
  })
  const skip = new Set(done.map((row) => row.gameUrl))
  const todo = [...order].map((id) => byId.get(id)!).filter((game) => !skip.has(game.url))
  return { todo: todo.slice(0, limit), done }
}

/** 前三名的分析線只留前幾步，夠拿來接受別的好著法。說明用的 punishPv 和 bestPv 不動。 */
const TOP_LINE_PLIES = 6

export function compactAnalysis(analysis: GameAnalysis): GameAnalysis {
  return {
    ...analysis,
    marks: analysis.marks.map((mark) => ({
      ...mark,
      winLoss: Number(mark.winLoss.toFixed(4)),
      topLines: mark.topLines.map((line) => ({ ...line, moves: line.moves.slice(0, TOP_LINE_PLIES) })),
    })),
  }
}

/** 一盤一行，git 看差異才看得懂。順序固定，和分析的先後無關。 */
export function formatBundle(analyses: GameAnalysis[]): string {
  const rows = [...analyses].sort((a, b) => a.gameUrl.localeCompare(b.gameUrl, 'en'))
  return `{"analyses":[\n${rows.map((row) => JSON.stringify(row)).join(',\n')}\n]}\n`
}
