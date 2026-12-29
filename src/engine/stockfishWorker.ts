import { validateFen } from 'chess.js'
import { UserError } from '../lib/errors'
import type { PvLine, Score, Side } from '../types'

/** 用到才組出來，不在 Vite 裡執行的端對端測試才能引用這個檔案。 */
const engineFile = (ext: 'js' | 'wasm') =>
  `${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.${ext}`

const INIT_TIMEOUT_MS = 30_000
const STOP_TIMEOUT_MS = 3_000
/**
 * 每次搜尋最多算這麼多個節點。輸贏已定的局面，深度 16 會膨脹到平常的幾十倍，一次就要算一分鐘以上。
 * 平常的局面用不到這個上限，數字怎麼來的見 DEVLOG。
 */
export const MAX_NODES = 3_000_000

/**
 * 分析中引擎連續這麼多次檢查都沒有輸出，就當它掛了。最慢的情況是整次搜尋都沒有輸出，
 * 每秒只算得了 3 萬個節點的手機，算到上限要 100 秒，所以抓兩分鐘。
 * 用次數而不是用時間差：電腦睡眠或手機凍結網頁再醒來時，才不會馬上誤判。
 */
const WATCHDOG_TICK_MS = 5_000
const WATCHDOG_TICKS = 24

export class EngineError extends UserError {
  override name = 'EngineError'
}

export class EngineCancelledError extends EngineError {
  override name = 'EngineCancelledError'
  constructor() {
    super('分析已取消')
  }
}

export interface AnalyseOptions {
  /** 最多算到這個深度。先碰到 MAX_NODES 就停，實際深度看結果的 PvLine.depth */
  depth: number
  multiPv?: number
  /** 只算這幾步（UCI 著法）。用來拿實際走的那步和最佳手在同一個深度下比 */
  searchMoves?: string[]
  /** 先清掉引擎記得的結果，免得前面局面留下的分數影響這次 */
  fresh?: boolean
  /** 每次有新的分析線就呼叫 */
  onProgress?: (lines: PvLine[]) => void
}

export interface Analysis {
  fen: string
  /** UCI 著法；將殺或逼和的局面沒有著法可走，是 null */
  bestMove: string | null
  terminal: 'checkmate' | 'stalemate' | null
  /**
   * 依名次排列，全部都是同一個深度，而且是完整算完的那一層。可能比要求的淺。
   * terminal 局面是空陣列
   */
  lines: PvLine[]
}

export type EngineStatus = 'idle' | 'loading' | 'ready' | 'busy' | 'failed'

export function sideToMove(fen: string): Side {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white'
}

/**
 * UCI 的分數是「輪到走的那一方」的角度。這裡統一換成白方角度：
 * 正數白方好、負數黑方好，殺棋步數也一樣（mate -3 = 黑方三步內殺）。
 * 輪黑走時要變號，輪白走時不變。
 */
export function toWhiteScore(type: 'cp' | 'mate', value: number, turn: Side): Score {
  // `|| 0` 避免出現 -0
  return { type, value: (turn === 'white' ? value : -value) || 0 }
}

/** 這行輸出時已經算了幾個節點。 */
const nodesOf = (line: string) => Number(/ nodes (\d+)/.exec(line)?.[1] ?? 0)

/** 解析 info 行。沒有 PV 或只是上下界的分數不能用，回傳 null。 */
export function parseInfo(line: string, turn: Side): PvLine | null {
  if (!line.startsWith('info ') || / (lowerbound|upperbound)\b/.test(line)) return null
  const score = / score (cp|mate) (-?\d+)/.exec(line)
  const pv = / pv (.+)$/.exec(line)
  const depth = / depth (\d+)/.exec(line)
  if (!score || !pv || !depth) return null
  return {
    rank: Number(/ multipv (\d+)/.exec(line)?.[1] ?? 1),
    depth: Number(depth[1]),
    score: toWhiteScore(score[1] as 'cp' | 'mate', Number(score[2]), turn),
    moves: pv[1].trim().split(/\s+/),
  }
}

/**
 * worker 讀不到 wasm 時不會通知主執行緒，只會一直沒回應，所以先在這裡檢查。
 * worker 接著會從瀏覽器快取拿同一個檔案。
 */
async function checkWasm(): Promise<void> {
  const url = engineFile('wasm')
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  // 格式正確但內容是空的 wasm 也會讓 worker 一直沒回應，所以要確認真的有匯出東西
  const module = await WebAssembly.compile(await response.arrayBuffer())
  if (!WebAssembly.Module.exports(module).length) throw new Error(`${url}: empty wasm module`)
}

interface Search {
  fen: string
  turn: Side
  /** 每個名次最新的分析線，只給 onProgress 用 */
  lines: Map<number, PvLine>
  /** 深度 → 名次 → 分析線 */
  byDepth: Map<number, Map<number, PvLine>>
  sawMate: boolean
  started: boolean
  cancelled: boolean
  onProgress?: (lines: PvLine[]) => void
  resolve: (analysis: Analysis) => void
  reject: (error: Error) => void
}

/**
 * 單執行緒 Stockfish 的封裝，一次只跑一個局面。
 * 換局面前要先 `await cancel()`，等它結束才能再呼叫 analyse()，否則會丟「還在分析」的錯誤。
 * 引擎掛掉或 dispose 之後，再呼叫 init() 會重開一個 worker。
 */
export class StockfishEngine {
  status: EngineStatus = 'idle'

  private worker: Worker | null = null
  private ready: Promise<void> | null = null
  private abortInit: ((error: Error) => void) | null = null
  private onLine: ((line: string) => void) | null = null
  private watchdog: ReturnType<typeof setInterval> | undefined
  private silentTicks = 0
  private search: Search | null = null
  private idle: Promise<void> = Promise.resolve()
  private readonly createWorker: () => Worker

  private readonly checkFiles: () => Promise<void>

  constructor(
    createWorker: () => Worker = () => new Worker(engineFile('js')),
    checkFiles: () => Promise<void> = checkWasm,
  ) {
    this.createWorker = createWorker
    this.checkFiles = checkFiles
  }

  init(): Promise<void> {
    this.ready ??= this.start()
    return this.ready
  }

  private start(): Promise<void> {
    this.status = 'loading'
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => this.fail('引擎載入太久，沒有回應。重新整理網頁再試一次。'), INIT_TIMEOUT_MS)
      const abort = (error: Error) => {
        clearTimeout(timer)
        reject(error)
      }
      this.abortInit = abort
      this.onLine = (line) => {
        if (line === 'uciok') this.send('isready')
        if (line === 'readyok') {
          clearTimeout(timer)
          this.abortInit = null
          this.onLine = (next) => this.handleSearchLine(next)
          this.status = 'ready'
          resolve()
        }
      }
      this.checkFiles().then(
        () => {
          // 檢查期間可能已經 dispose 或逾時
          if (this.abortInit === abort) this.startWorker()
        },
        (cause: unknown) => {
          if (this.abortInit === abort) this.fail('引擎檔案讀不到。重新整理網頁再試一次。', cause)
        },
      )
    })
  }

  private startWorker(): void {
    try {
      const worker = this.createWorker()
      this.worker = worker
      worker.onmessage = (event: MessageEvent) => {
        this.silentTicks = 0
        for (const line of String(event.data).split('\n')) this.onLine?.(line.trim())
      }
      worker.onerror = (event) => {
        event.preventDefault()
        this.fail('引擎出錯，已經關閉。重新整理網頁再試一次。', event.message)
      }
      this.send('uci')
    } catch (cause) {
      this.fail('這個瀏覽器開不了引擎。', cause)
    }
  }

  /** 分析一個標準棋局面。分數一律是白方角度，見 toWhiteScore。 */
  async analyse(fen: string, options: AnalyseOptions): Promise<Analysis> {
    const { depth, multiPv = 1, searchMoves, fresh, onProgress } = options
    // Chess960 的入堡權寫法在這裡就會被擋下，不會送進引擎
    const check = validateFen(fen)
    if (!check.ok) throw new EngineError('這個局面不合法，引擎不能分析。', { cause: check.error })
    if (!Number.isInteger(depth) || depth < 1 || !Number.isInteger(multiPv) || multiPv < 1) {
      throw new EngineError('depth 和 multiPv 必須是正整數')
    }
    if (this.search) throw new EngineError('引擎還在分析上一個局面')

    // 先登記再等引擎載入，載入途中才取消得掉
    let search!: Search
    const result = new Promise<Analysis>((resolve, reject) => {
      search = {
        fen,
        turn: sideToMove(fen),
        lines: new Map(),
        byDepth: new Map(),
        sawMate: false,
        started: false,
        cancelled: false,
        onProgress,
        resolve,
        reject,
      }
    })
    this.search = search
    this.idle = result.then(
      () => {},
      () => {},
    )
    await this.init()
    if (this.search !== search) return result

    search.started = true
    this.status = 'busy'
    this.send(`setoption name MultiPV value ${multiPv}`)
    if (fresh) this.send('ucinewgame')
    this.send(`position fen ${fen}`)
    this.startWatchdog()
    this.send(`go depth ${depth} nodes ${MAX_NODES}${searchMoves ? ` searchmoves ${searchMoves.join(' ')}` : ''}`)
    return result
  }

  private handleSearchLine(line: string): void {
    const search = this.search
    if (!search) return
    if (line.startsWith('info ')) {
      if (search.cancelled) return
      if (line.includes(' score mate ')) search.sawMate = true
      const parsed = parseInfo(line, search.turn)
      if (!parsed) return
      search.lines.set(parsed.rank, parsed)
      // 碰到上限停下來時，引擎會把算到一半的那層也印出來，那種不能用
      if (nodesOf(line) < MAX_NODES) {
        const ranks = search.byDepth.get(parsed.depth) ?? new Map<number, PvLine>()
        search.byDepth.set(parsed.depth, ranks.set(parsed.rank, parsed))
      }
      search.onProgress?.(sortedLines(search))
      return
    }
    if (!line.startsWith('bestmove')) return

    clearInterval(this.watchdog)
    this.search = null
    this.status = 'ready'
    if (search.cancelled) {
      search.reject(new EngineCancelledError())
      return
    }
    const move = line.split(/\s+/)[1]
    const bestMove = !move || move === '(none)' ? null : move
    const lines = completeLines(search)
    search.resolve({
      fen: search.fen,
      bestMove: bestMove && (lines[0]?.moves[0] ?? bestMove),
      // 無子可動時，引擎用 mate 0 表示將殺、cp 0 表示逼和
      terminal: bestMove ? null : search.sawMate ? 'checkmate' : 'stalemate',
      lines,
    })
  }

  /**
   * 停掉目前的分析，等引擎真的停下來才結束。analyse() 會以 EngineCancelledError 失敗。
   * 呼叫後就不會再有 onProgress。下一次 analyse() 之前一定要 await 這個方法。
   */
  async cancel(): Promise<void> {
    const search = this.search
    if (!search) return
    if (!search.started) {
      this.search = null
      search.reject(new EngineCancelledError())
      return
    }
    if (!search.cancelled) {
      search.cancelled = true
      this.send('stop')
      const timer = setTimeout(() => {
        if (this.search === search) this.fail('引擎停不下來，已強制關閉')
      }, STOP_TIMEOUT_MS)
      void this.idle.then(() => clearTimeout(timer))
    }
    await this.idle
  }

  dispose(): void {
    this.shutdown(new EngineCancelledError())
    this.status = 'idle'
  }

  private fail(message: string, cause?: unknown): void {
    this.shutdown(new EngineError(message, { cause }))
    this.status = 'failed'
  }

  /** worker 有時會無聲無息地停掉，不會觸發 onerror。 */
  private startWatchdog(): void {
    clearInterval(this.watchdog)
    this.silentTicks = 0
    this.watchdog = setInterval(() => {
      if (++this.silentTicks >= WATCHDOG_TICKS) this.fail('引擎兩分鐘沒有回應，已經關掉。請再試一次。')
    }, WATCHDOG_TICK_MS)
  }

  private shutdown(error: Error): void {
    clearInterval(this.watchdog)
    this.worker?.terminate()
    this.worker = null
    this.ready = null
    this.onLine = null
    this.abortInit?.(error)
    this.abortInit = null
    this.search?.reject(error)
    this.search = null
  }

  private send(command: string): void {
    this.worker?.postMessage(command)
  }
}

const sorted = (lines: Map<number, PvLine>) => [...lines.values()].sort((a, b) => a.rank - b.rank)
const sortedLines = (search: Search) => sorted(search.lines)

/** 最深的、每個名次都算完的那一層。 */
function completeLines({ lines, byDepth }: Search): PvLine[] {
  const count = Math.max(0, ...[...byDepth.values()].map((ranks) => ranks.size))
  const depth = Math.max(...[...byDepth].filter(([, ranks]) => ranks.size === count).map(([d]) => d))
  return sorted(byDepth.get(depth) ?? lines)
}
