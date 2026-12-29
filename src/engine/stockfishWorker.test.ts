import { describe, expect, it, vi } from 'vitest'
import { UserError } from '../lib/errors'
import { EngineCancelledError, MAX_NODES, StockfishEngine, parseInfo, toWhiteScore } from './stockfishWorker'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'

/** 照腳本回話的假 worker。`onGo` 決定收到 go 之後吐哪些行。 */
class FakeWorker {
  onmessage: ((event: { data: string }) => void) | null = null
  onerror: ((event: { message: string; preventDefault: () => void }) => void) | null = null
  sent: string[] = []
  terminated = false
  onGo: string[]
  constructor(onGo: string[] = []) {
    this.onGo = onGo
  }
  emit(...lines: string[]) {
    queueMicrotask(() => lines.forEach((data) => this.onmessage?.({ data })))
  }
  postMessage(command: string) {
    this.sent.push(command)
    if (command === 'uci') this.emit('id name Stockfish 19', 'uciok')
    if (command === 'isready') this.emit('readyok')
    if (command.startsWith('go')) this.emit(...this.onGo)
    if (command === 'stop') this.emit('bestmove e2e4')
  }
  terminate() {
    this.terminated = true
  }
}

function setup(onGo?: string[]) {
  const worker = new FakeWorker(onGo)
  return { worker, engine: new StockfishEngine(() => worker as unknown as Worker, async () => {}) }
}

describe('分數換成白方角度', () => {
  it('輪黑走時變號，殺棋也一樣', () => {
    expect(toWhiteScore('cp', 35, 'white')).toEqual({ type: 'cp', value: 35 })
    expect(toWhiteScore('cp', 35, 'black')).toEqual({ type: 'cp', value: -35 })
    expect(toWhiteScore('mate', 3, 'black')).toEqual({ type: 'mate', value: -3 })
    expect(toWhiteScore('mate', -2, 'black')).toEqual({ type: 'mate', value: 2 })
    expect(Object.is(toWhiteScore('cp', 0, 'black').value, 0)).toBe(true)
  })

  it('略過上下界分數和沒有 PV 的行', () => {
    expect(parseInfo('info depth 5 score cp 20 lowerbound pv e2e4', 'white')).toBeNull()
    expect(parseInfo('info depth 5 currmove e2e4', 'white')).toBeNull()
  })
})

describe('StockfishEngine', () => {
  it('回傳各條分析線，同名次以最後一次為準', async () => {
    const { worker, engine } = setup([
      'info depth 1 multipv 1 score cp 10 pv c7c5',
      'info depth 2 multipv 2 score cp -20 pv e7e6 d2d4',
      'info depth 2 multipv 1 score cp 15 nodes 9 pv e7e5 g1f3',
      'bestmove e7e5 ponder g1f3',
    ])
    const result = await engine.analyse(AFTER_E4, { depth: 2, multiPv: 2 })
    expect(result.bestMove).toBe('e7e5')
    expect(result.lines).toEqual([
      { rank: 1, depth: 2, score: { type: 'cp', value: -15 }, moves: ['e7e5', 'g1f3'] },
      { rank: 2, depth: 2, score: { type: 'cp', value: 20 }, moves: ['e7e6', 'd2d4'] },
    ])
    expect(worker.sent.slice(2)).toEqual([
      'setoption name MultiPV value 2',
      `position fen ${AFTER_E4}`,
      `go depth 2 nodes ${MAX_NODES}`,
    ])
    expect(engine.status).toBe('ready')
  })

  it('碰到節點上限時，用最後一層完整算完的結果，不混進算到一半的', async () => {
    const over = MAX_NODES + 500
    const { engine } = setup([
      'info depth 7 multipv 1 score cp 10 nodes 900 pv e7e5',
      'info depth 7 multipv 2 score cp 5 nodes 900 pv c7c5',
      'info depth 8 multipv 1 score cp 12 nodes 5000 pv c7c5',
      'info depth 8 multipv 2 score cp 4 nodes 5000 pv e7e5',
      // 停下來時：第 9 層只算完一條，另一條印的是上一層的，名次也變了
      `info depth 9 multipv 1 score cp -90 nodes ${over} pv g8f6`,
      `info depth 8 multipv 2 score cp 12 nodes ${over} pv c7c5`,
      'bestmove g8f6',
    ])
    const { lines, bestMove } = await engine.analyse(AFTER_E4, { depth: 16, multiPv: 2 })
    expect(lines.map((line) => [line.depth, line.rank, line.moves[0], line.score.value])).toEqual([
      [8, 1, 'c7c5', -12], [8, 2, 'e7e5', -4],
    ])
    expect(bestMove).toBe('c7c5')
  })

  it('可以只算指定的著法，depth 要放在 searchmoves 前面', async () => {
    const { worker, engine } = setup(['info depth 3 score cp 1 pv e2e4', 'bestmove e2e4'])
    await engine.analyse(START, { depth: 3, searchMoves: ['e2e4'] })
    expect(worker.sent.at(-1)).toBe(`go depth 3 nodes ${MAX_NODES} searchmoves e2e4`)
    expect(worker.sent).not.toContain('ucinewgame')
    await engine.analyse(START, { depth: 3, fresh: true })
    expect(worker.sent.slice(-3)).toEqual(['ucinewgame', `position fen ${START}`, `go depth 3 nodes ${MAX_NODES}`])
  })

  it('格式正確但內容是空的 wasm 馬上失敗', async () => {
    vi.stubGlobal(
      'fetch',
      async () => new Response(new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0])),
    )
    const worker = new FakeWorker()
    const engine = new StockfishEngine(() => worker as unknown as Worker)
    await expect(engine.init()).rejects.toThrow('引擎檔案讀不到')
    expect(worker.sent).toEqual([])
    vi.unstubAllGlobals()
  })

  it('分得出將殺和逼和', async () => {
    const mate = setup(['info depth 0 score mate 0', 'bestmove (none)'])
    expect(await mate.engine.analyse(START, { depth: 5 })).toMatchObject({
      bestMove: null, terminal: 'checkmate', lines: [],
    })
    const stale = setup(['info depth 0 score cp 0', 'bestmove (none)'])
    expect((await stale.engine.analyse(START, { depth: 5 })).terminal).toBe('stalemate')
  })

  it('取消後可以接著分析', async () => {
    const { worker, engine } = setup()
    await engine.init()
    const pending = expect(engine.analyse(START, { depth: 30 })).rejects.toThrow(EngineCancelledError)
    await Promise.resolve()
    await expect(engine.analyse(START, { depth: 1 })).rejects.toThrow('還在分析')
    await engine.cancel()
    await pending
    worker.onGo = ['info depth 1 score cp 1 pv e2e4', 'bestmove e2e4']
    expect((await engine.analyse(START, { depth: 1 })).bestMove).toBe('e2e4')
  })

  it('cancel() 之後不再呼叫 onProgress', async () => {
    const { worker, engine } = setup()
    await engine.init()
    const onProgress = vi.fn()
    const pending = expect(
      engine.analyse(START, { depth: 30, onProgress }),
    ).rejects.toThrow(EngineCancelledError)
    await Promise.resolve()
    worker.onmessage?.({ data: 'info depth 1 score cp 1 pv e2e4' })
    expect(onProgress).toHaveBeenCalledTimes(1)
    const cancelled = engine.cancel()
    worker.onmessage?.({ data: 'info depth 2 score cp 1 pv e2e4' })
    await cancelled
    await pending
    expect(onProgress).toHaveBeenCalledTimes(1)
  })

  it('wasm 讀不到時馬上失敗，不開 worker，之後可以重試', async () => {
    const worker = new FakeWorker(['info depth 1 score cp 1 pv e2e4', 'bestmove e2e4'])
    let broken = true
    const engine = new StockfishEngine(
      () => worker as unknown as Worker,
      async () => {
        if (broken) throw new Error('HTTP 404')
      },
    )
    const failure = engine.analyse(START, { depth: 1 })
    await expect(failure).rejects.toBeInstanceOf(UserError)
    await expect(failure).rejects.toThrow('引擎檔案讀不到')
    expect(worker.sent).toEqual([])
    broken = false
    expect((await engine.analyse(START, { depth: 1 })).bestMove).toBe('e2e4')
  })

  it('載入途中也能取消，不會送出 go', async () => {
    const { worker, engine } = setup()
    const pending = expect(engine.analyse(START, { depth: 30 })).rejects.toThrow(EngineCancelledError)
    await engine.cancel()
    await pending
    await engine.init()
    expect(worker.sent.some((c) => c.startsWith('go'))).toBe(false)
  })

  it('worker 出錯時回報錯誤並關掉 worker', async () => {
    const { worker, engine } = setup()
    await engine.init()
    const pending = expect(engine.analyse(START, { depth: 30 })).rejects.toMatchObject({
      message: '引擎出錯，已經關閉。重新整理網頁再試一次。',
      cause: 'boom',
    })
    await Promise.resolve()
    worker.onerror?.({ message: 'boom', preventDefault() {} })
    await pending
    expect(worker.terminated).toBe(true)
    expect(engine.status).toBe('failed')
  })

  it('worker 無聲無息停掉時，兩分鐘沒輸出就回報，之後可以重試', async () => {
    vi.useFakeTimers()
    try {
      const workers: FakeWorker[] = []
      const engine = new StockfishEngine(
        () => {
          const worker = new FakeWorker(
            workers.length ? ['info depth 1 score cp 1 pv e2e4', 'bestmove e2e4'] : [],
          )
          workers.push(worker)
          return worker as unknown as Worker
        },
        async () => {},
      )
      await engine.init()
      let failure: unknown = null
      engine.analyse(START, { depth: 30 }).catch((error: unknown) => (failure = error))
      // 慢，但一直有輸出：不算掛掉
      for (let i = 0; i < 5; i++) {
        await vi.advanceTimersByTimeAsync(110_000)
        workers[0].emit(`info depth ${i + 1} score cp 1 pv e2e4`)
        await vi.advanceTimersByTimeAsync(0)
      }
      expect(failure).toBeNull()
      await vi.advanceTimersByTimeAsync(125_000)
      expect(failure).toBeInstanceOf(UserError)
      expect(failure).toMatchObject({ message: '引擎兩分鐘沒有回應，已經關掉。請再試一次。' })
      expect(workers[0].terminated).toBe(true)

      expect((await engine.analyse(START, { depth: 1 })).bestMove).toBe('e2e4')
      expect(workers).toHaveLength(2)
      // 分析完就不再計時，閒著不會被當成掛掉
      await vi.advanceTimersByTimeAsync(300_000)
      expect(engine.status).toBe('ready')
    } finally {
      vi.useRealTimers()
    }
  })

  it('dispose 會關掉 worker 並中止分析', async () => {
    const { worker, engine } = setup()
    await engine.init()
    const pending = expect(engine.analyse(START, { depth: 30 })).rejects.toThrow(EngineCancelledError)
    engine.dispose()
    await pending
    expect(worker.terminated).toBe(true)
  })

  it('不合法的 FEN 和 Chess960 局面不會送進引擎', async () => {
    const { worker, engine } = setup()
    await expect(engine.analyse('亂寫', { depth: 1 })).rejects.toThrow('不能分析')
    await expect(
      engine.analyse('qbbnrnkr/pppppppp/8/8/8/8/PPPPPPPP/QBBNRNKR w HEhe - 0 1', { depth: 1 }),
    ).rejects.toThrow('不能分析')
    expect(worker.sent).toEqual([])
  })
})
