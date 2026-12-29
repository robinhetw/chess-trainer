import { Chess } from 'chess.js'
import { UserError } from '../lib/errors'
import type {
  BoardEnd,
  GameAnalysis,
  GameSummary,
  MistakeCard,
  MoveMark,
  PositionEval,
  PvLine,
  Score,
  Side,
} from '../types'
import { type LineFacts, describeMark, playLine } from './lines'
import { INACCURACY_DROP, judge, mateIn, pickTurningPoints } from './scoring'
import { type AnalyseOptions, type Analysis, EngineCancelledError } from './stockfishWorker'

/** 改了深度、門檻或標籤規則就加一，舊結果會當成沒分析過。 */
export const ANALYSIS_VERSION = 3

const SCAN_DEPTH = 12
/** 自己的著法算最深。對手的只是附帶標出來，算淺一點，整盤大約省三分之一的時間 */
const VERIFY = { depth: 16, multiPv: 3 }
const VERIFY_OPPONENT = { depth: 14, multiPv: 1 }
/** 第一輪看到落差有這麼大、第二輪卻說沒事時，再算深一點決定。平均一盤大約一步 */
const DISPUTED_DROP = 100
const VERIFY_DISPUTED = { depth: 18, multiPv: 1 }
/** 比最低門檻 70 低一些，淺層算得不準時才不會漏掉邊緣的失誤 */
const SUSPICIOUS_DROP = 40

/** 分析線最多存這麼長，用來判斷吃子的結果 */
const PV_PLIES = 12
/** 分析線太短、看不出結果時，從最後的局面再往下算一次 */
const EXTEND_DEPTH = 12

/** StockfishEngine 裡分析用得到的部分，測試時換成假的。 */
export interface AnalysisEngine {
  analyse(fen: string, options: AnalyseOptions): Promise<Analysis>
  cancel(): Promise<void>
}

export interface PlayedMove {
  san: string
  uci: string
  side: Side
}

export interface Replay {
  /** 比 moves 多一個，第 0 個是起始局面 */
  fens: string[]
  moves: PlayedMove[]
  end: BoardEnd | null
}

/** 重走一遍棋譜。棋譜有問題時丟出看得懂的錯誤。 */
export function replay(game: Pick<GameSummary, 'startFen' | 'moves' | 'reason'>): Replay {
  try {
    const chess = new Chess(game.startFen)
    const fens = [chess.fen()]
    const moves = game.moves.map((san): PlayedMove => {
      const move = chess.move(san)
      fens.push(chess.fen())
      return { san: move.san, uci: move.lan, side: move.color === 'w' ? 'white' : 'black' }
    })
    return { fens, moves, end: boardEnd(chess, game.reason) }
  } catch (cause) {
    throw new UserError('這盤的棋譜讀不懂，沒辦法分析。', { cause })
  }
}

/** Chess.com 判的子力不足比 chess.js 寬，所以也看對局的結束原因。 */
const BOARD_DRAWS = new Set(['repetition', 'insufficient', '50move'])

function boardEnd(chess: Chess, reason: string): BoardEnd | null {
  if (chess.isCheckmate()) return 'checkmate'
  if (chess.isStalemate()) return 'stalemate'
  if (
    chess.isInsufficientMaterial() ||
    chess.isThreefoldRepetition() ||
    chess.isDrawByFiftyMoves() ||
    BOARD_DRAWS.has(reason)
  ) {
    return 'draw'
  }
  return null
}

/** 終局不問引擎：將殺是走最後一步的人贏，其他都是和棋。 */
function endEval(end: BoardEnd, lastMover: Side): PositionEval {
  if (end !== 'checkmate') return { score: { type: 'cp', value: 0 }, end }
  return { score: { type: 'mate', value: lastMover === 'white' ? 1 : -1 }, end }
}

export interface Progress {
  phase: 'scan' | 'verify'
  done: number
  total: number
}

export interface AnalyseGameOptions {
  signal?: AbortSignal
  onProgress?: (progress: Progress) => void
}

/**
 * 分兩輪：先用淺的深度掃過整盤，再把可疑的著法算深一點。
 * 標記只看第二輪，第一輪誤判的會在這裡消掉。
 *
 * 取消（signal）時會等引擎真的停下來，才以 EngineCancelledError 失敗，
 * 所以呼叫端 await 完就可以直接用同一個引擎分析下一盤。
 */
export async function analyseGame(
  game: GameSummary,
  engine: AnalysisEngine,
  { signal, onProgress }: AnalyseGameOptions = {},
): Promise<GameAnalysis> {
  if (!game.isStandard) throw new UserError('這盤不是標準棋，引擎不能分析。')
  if (!game.moves.length) throw new UserError('這盤沒有走子，沒有東西可以分析。')
  const { fens, moves, end } = replay(game)

  const search = async (fen: string, options: AnalyseOptions): Promise<PvLine[]> => {
    if (signal?.aborted) throw new EngineCancelledError()
    let stopping: Promise<void> | undefined
    const stop = () => {
      stopping = engine.cancel()
    }
    signal?.addEventListener('abort', stop)
    try {
      const { lines } = await engine.analyse(fen, options)
      if (signal?.aborted) throw new EngineCancelledError()
      if (!lines.length) throw new UserError('引擎沒有算出結果，這盤先跳過。')
      return lines
    } catch (error) {
      if (signal?.aborted) throw new EngineCancelledError()
      throw error
    } finally {
      signal?.removeEventListener('abort', stop)
      await stopping
    }
  }

  // 第一輪
  const evals: PositionEval[] = []
  const bestMoves: string[] = []
  for (const [i, fen] of fens.entries()) {
    onProgress?.({ phase: 'scan', done: i, total: fens.length })
    if (end && i === moves.length) evals.push(endEval(end, moves[i - 1].side))
    else {
      const [best] = await search(fen, { depth: SCAN_DEPTH })
      evals.push({ score: best.score })
      if (i < moves.length) bestMoves.push(best.moves[0])
    }
  }
  // 走的就是最佳手時，前後兩次搜尋的誤差不算落差
  const drops = moves.map((move, i) =>
    move.uci === bestMoves[i] ? 0 : judge(evals[i].score, evals[i + 1], move.side).drop,
  )
  const scanDrops = new Map<number, number>()
  const suspects = moves.flatMap((move, i) => {
    const verdict = judge(evals[i].score, evals[i + 1], move.side)
    if (move.side !== game.side) {
      return verdict.drop >= INACCURACY_DROP || verdict.tags.length ? [i] : []
    }
    // 淺層常常要等對手回一步才看出問題，所以也拿對手走完之後的分數來比
    const afterReply = evals[i + 2] ? judge(evals[i].score, evals[i + 2], move.side).drop : 0
    const drop = Math.max(verdict.drop, afterReply)
    scanDrops.set(i, drop)
    return drop >= SUSPICIOUS_DROP || verdict.tags.length ? [i] : []
  })
  // 使用者的著法放最後寫回 evals，圖上的分數才會和他的失誤說明一致
  suspects.sort((a, b) => Number(moves[a].side === game.side) - Number(moves[b].side === game.side))

  // 第二輪
  const marks: MoveMark[] = []
  for (const [done, i] of suspects.entries()) {
    onProgress?.({ phase: 'verify', done, total: suspects.length })
    const after = i === moves.length - 1 && end ? evals[i + 1] : null
    const verify = (options: VerifyOptions) =>
      verifyMove(fens[i], fens[i + 1], moves[i], after, search, options)
    const isOwn = moves[i].side === game.side
    let checked = await verify(isOwn ? VERIFY : VERIFY_OPPONENT)
    const cleared = !checked.isBest && checked.drop < INACCURACY_DROP
    if (isOwn && cleared && scanDrops.get(i)! >= DISPUTED_DROP) {
      const deeper = await verify(VERIFY_DISPUTED)
      // 碰到節點上限時，單線的結果可能反而比較淺，那就不採用
      if (deeper.depth >= checked.depth) checked = deeper
    }
    evals[i] = { score: checked.before }
    evals[i + 1] = checked.after
    bestMoves[i] = checked.bestMove
    drops[i] = checked.isBest ? 0 : checked.drop
    if (checked.mark) marks.push({ ply: i + 1, ...checked.mark })
  }
  marks.sort((a, b) => a.ply - b.ply)

  return {
    gameUrl: game.url,
    version: ANALYSIS_VERSION,
    side: game.side,
    moves: game.moves,
    evals,
    bestMoves,
    drops,
    marks,
    turningPoints: pickTurningPoints(marks, game.side),
    analysedAt: Date.now(),
  }
}

interface VerifyOptions {
  depth: number
  multiPv: number
}

export type Search = (fen: string, options: AnalyseOptions) => Promise<PvLine[]>

/**
 * 同一個局面，比最佳手和指定的那一步。兩邊一定是同一個深度，分數才能直接相減。
 * 有一邊碰到節點上限、提早停下來時，另一邊也退到那個深度，所以結果可能比要求的淺。
 */
export async function compareMove(
  fen: string,
  move: string,
  search: Search,
  { depth, multiPv }: VerifyOptions,
): Promise<{ topLines: PvLine[]; played: PvLine }> {
  // 剛分析過後面的局面，引擎記得的分數會讓兩邊看起來一樣差，真的失誤反而看不出來
  let topLines = await search(fen, { depth, multiPv, fresh: true })
  const find = () => topLines.find((line) => line.moves[0] === move)
  let played = find()
  if (!played) {
    ;[played] = await search(fen, { depth: topLines[0].depth, searchMoves: [move] })
    if (played.depth < topLines[0].depth) {
      topLines = await search(fen, { depth: played.depth, multiPv })
      played = find() ?? played
    }
  }
  return { topLines, played }
}

/**
 * 最佳手和實際走的那步都從同一個局面、用同一個深度算，分數才能直接相減。
 * `ended` 是這步走完就終局時的評分，那種局面不能問引擎。
 */
async function verifyMove(
  fen: string,
  fenAfter: string,
  move: PlayedMove,
  ended: PositionEval | null,
  search: Search,
  { depth, multiPv }: VerifyOptions,
): Promise<{
  before: Score
  after: PositionEval
  /** UCI 著法 */
  bestMove: string
  /** 實際走的就是最佳手 */
  isBest: boolean
  /** 實際算完的深度 */
  depth: number
  drop: number
  mark: Omit<MoveMark, 'ply'> | null
}> {
  const { side } = move
  let topLines: PvLine[]
  let after = ended
  let reply: string[] = []
  if (after) topLines = await search(fen, { depth, multiPv, fresh: true })
  else {
    const compared = await compareMove(fen, move.uci, search, { depth, multiPv })
    topLines = compared.topLines
    after = { score: afterMove(compared.played.score, side) }
    reply = compared.played.moves.slice(1)
  }
  const reached = topLines[0].depth

  // 引擎看不到前面走過的局面，可能把造成重複和棋的那步當成最佳手，這時改看下一個選擇
  const best =
    (after.end === 'draw' && topLines.find((line) => line.moves[0] !== move.uci)) || topLines[0]
  const verdict = judge(best.score, after, side)
  const isBest = best.moves[0] === move.uci
  if (!verdict.severity || isBest) {
    return { before: best.score, after, bestMove: best.moves[0], isBest, depth: reached, drop: verdict.drop, mark: null }
  }
  const mateLine = { played: mateIn(after.score, side) !== null, best: mateIn(best.score, side) !== null }
  const punishPv = ended
    ? []
    : await extend(fenAfter, reply, search, (pv) =>
        isConclusive(describeMark({ punishPv: pv, bestPv: [] }, fen, move.uci).punish, mateLine.played),
      )
  const bestPv = await extend(fen, best.moves, search, (pv) =>
    isConclusive(describeMark({ punishPv: [], bestPv: pv }, fen, move.uci).best, mateLine.best),
  )
  return {
    before: best.score,
    after,
    bestMove: best.moves[0],
    isBest,
    depth: reached,
    drop: verdict.drop,
    mark: {
      side,
      severity: verdict.severity,
      tags: verdict.tags,
      drop: verdict.drop,
      winLoss: verdict.winLoss,
      before: best.score,
      after,
      bestMove: best.moves[0],
      topLines,
      punishPv,
      bestPv,
    },
  }
}

/** 有殺棋的線要走得到將殺，其他的線要看得出吃子結果。 */
function isConclusive({ shown, material }: LineFacts, mate: boolean): boolean {
  return mate ? shown.at(-1)?.mate === true : material !== null
}

/** 引擎給的分析線有時太短。還不夠下結論就從最後的局面接著算，只接一次。 */
async function extend(
  fen: string,
  moves: string[],
  search: Search,
  enough: (pv: string[]) => boolean,
): Promise<string[]> {
  const pv = moves.slice(0, PV_PLIES)
  const last = playLine(fen, pv).at(-1)
  if (last?.over || pv.length === PV_PLIES || enough(pv)) return pv
  const more = (await search(last?.fen ?? fen, { depth: EXTEND_DEPTH }))[0].moves
  return [...pv, ...more].slice(0, PV_PLIES)
}

/** 走子前算的「自己幾步殺」包含這一步，走完要少一步；被殺的步數不變。 */
function afterMove(score: Score, side: Side): Score {
  const mate = mateIn(score, side)
  if (mate === null || mate < 0) return score
  const left = Math.max(1, mate - 1)
  return { type: 'mate', value: side === 'white' ? left : -left }
}

/** 把使用者的轉折點做成錯題卡。對手的失誤不做。 */
export function toMistakeCards(game: GameSummary, analysis: GameAnalysis): MistakeCard[] {
  const { fens, moves } = replay(game)
  return analysis.turningPoints.map((ply) => {
    const mark = analysis.marks.find((m) => m.ply === ply)!
    const fenBefore = fens[ply - 1]
    const { punish, best } = describeMark(mark, fenBefore, moves[ply - 1].uci)
    return {
      id: `${game.url}#${ply}`,
      gameUrl: game.url,
      ply,
      fenBefore,
      side: mark.side,
      playedMove: moves[ply - 1].san,
      bestMove: best.shown[0]?.san ?? mark.bestMove,
      drop: mark.drop,
      severity: mark.severity,
      tags: mark.tags,
      topLines: mark.topLines,
      punishingLine: punish.shown.slice(1).map((step) => step.uci),
      analysisVersion: analysis.version,
      createdAt: analysis.analysedAt,
    }
  })
}

/** 存下來的結果還能不能用：規則版本和棋譜都要一樣，每一步的最佳手也要在（開發中的第 3 版曾經沒有存）。 */
export function isCurrent(analysis: GameAnalysis | undefined, game: GameSummary): boolean {
  return (
    analysis?.version === ANALYSIS_VERSION &&
    analysis.side === game.side &&
    analysis.moves.join(' ') === game.moves.join(' ') &&
    analysis.bestMoves?.length === game.moves.length
  )
}

