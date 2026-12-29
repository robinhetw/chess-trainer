import { type AnalysisEngine, compareMove } from '../engine/gameAnalyzer'
import { playLine } from '../engine/lines'
import { toCp } from '../engine/scoring'
import { UserError } from '../lib/errors'
import { formatScore, scoreChange } from '../lib/explain'
import type { Score, Side } from '../types'
import { ACCEPT_CP, type Occurrence, type Question } from './questions'

const DEPTH = 16

export interface Judgement {
  correct: boolean
  /**
   * best：就是最佳手（或直接將殺）；tied：重算時引擎改選這步，和存下來的最佳手不同；near：差 50 分以內；worse：差超過 50 分；
   * game：和以前走的一樣；gaveUp：直接看答案；self：引擎沒幫上忙，自己判斷的
   */
  how: 'best' | 'tied' | 'near' | 'worse' | 'game' | 'gaveUp' | 'self'
  /** near 和 worse 才有，白方角度 */
  scores?: { best: Score; answer: Score }
  /** 當場用引擎算的才有：走了這步之後的分析線，UCI，第一步是對手 */
  reply?: string[]
}

/** 不用引擎就判斷得出來的。判斷不出來是 null。 */
export function judgeStored(question: Question, move: string): Judgement | null {
  const { main, occurrences, fen, side } = question
  if (move === main.best || playLine(fen, [move])[0]?.mate) return { correct: true, how: 'best' }
  if (occurrences.some((one) => one.played === move)) return { correct: false, how: 'game' }
  const line = main.lines.find((one) => one.move === move)
  return line ? compare(main.before, line.score, side) : null
}

/** 和分析整盤用同一種比法，平常是深度 16，見 compareMove。 */
export async function judgeWithEngine(
  engine: Pick<AnalysisEngine, 'analyse'>,
  { fen, side }: Question,
  move: string,
): Promise<Judgement> {
  const { topLines, played } = await compareMove(
    fen,
    move,
    async (at, options) => {
      const { lines } = await engine.analyse(at, options)
      if (!lines.length) throw new UserError('引擎沒有算出結果。')
      return lines
    },
    { depth: DEPTH, multiPv: 1 },
  )
  const [best] = topLines
  if (best.moves[0] === move) return { correct: true, how: 'tied' }
  return { ...compare(best.score, played.score, side), reply: played.moves.slice(1) }
}

function compare(best: Score, answer: Score, side: Side): Judgement {
  const correct = toCp(best, side) - toCp(answer, side) <= ACCEPT_CP
  return { correct, how: correct ? 'near' : 'worse', scores: { best, answer } }
}

/** 兩個分數差多少分。有殺棋時不能相減，是 null。 */
function pawnGap(best: Score, other: Score): string | null {
  if (best.type === 'mate' || other.type === 'mate') return null
  return (Math.abs(best.value - other.value) / 100).toFixed(1)
}

/** 拿這次的答案和最佳手比。 */
export function describeAnswer({ how, scores }: Judgement, side: Side): string {
  if (how === 'best') return '這就是最好的一步。'
  if (how === 'tied') return '剛才重算，引擎選的也是這步，所以算對。下面寫的最佳手是之前分析時選的。'
  if (how === 'game') return '和你以前走的一樣，就是要改掉的那步。'
  if (how === 'self') return '這步引擎沒有算，對錯是你自己判斷的。'
  if (!scores) return ''
  const { best, answer } = scores
  const gap = pawnGap(best, answer)
  const both = `引擎評分：你這步 ${formatScore(answer, side)}，最佳手 ${formatScore(best, side)}`
  if (gap === null) return `${both}。`
  if (gap === '0.0') return `和最佳手一樣好。${both}。`
  if (how === 'worse') return `比最佳手差 ${gap} 分。${both}。`
  // 分數超過 scoring.ts 的上限時，看起來差很多分，其實不影響輸贏
  return Number(gap) * 100 > ACCEPT_CP
    ? `兩步都是一面倒的局面，算對。${both}。`
    : `和最佳手只差 ${gap} 分，也算對。${both}。`
}

/** 當時那步虧了多少，例如「少了 3.3 分，引擎評分從 +0.3 掉到 -3.0」。 */
export function describeLoss({ before, after, side }: Occurrence): string {
  const gap = pawnGap(before, after.score)
  const change = `引擎評分${scoreChange(before, after, side, '掉到')}`
  return gap === null ? change : `少了 ${gap} 分，${change}`
}
