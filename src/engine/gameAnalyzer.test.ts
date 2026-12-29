import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { summarizeAll } from '../lib/games'
import { seedGames } from '../testing'
import type { GameSummary } from '../types'
import { FakeEngine, type ScoreOf } from './fakeEngine'
import {
  ANALYSIS_VERSION,
  type Progress,
  analyseGame,
  compareMove,
  isCurrent,
  replay,
  toMistakeCards,
} from './gameAnalyzer'
import { type AnalyseOptions, EngineCancelledError } from './stockfishWorker'

const START = new Chess().fen()
const seeds = summarizeAll(seedGames())

function game(moves: string, part: Partial<GameSummary> = {}): GameSummary {
  return { ...seeds[0], isStandard: true, side: 'white', reason: 'resigned', startFen: START, moves: moves.split(' '), ...part }
}
/** 走完前 n 步之後的局面。 */
const at = (g: GameSummary, ply: number) => replay(g).fens[ply]

describe('replay', () => {
  it('seed 的標準棋全部能重播，終局和資料一致', () => {
    const standard = seeds.filter((g) => g.isStandard)
    const raw = new Map(seedGames().map((g) => [g.url, g.fen]))
    const replays = standard.map((g) => replay(g))
    replays.forEach(({ fens }, i) => {
      expect(fens.at(-1)!.split(' ')[0]).toBe(raw.get(standard[i].url)!.split(' ')[0])
    })
    const count = (end: string) => replays.filter((r) => r.end === end).length
    expect(count('stalemate')).toBe(2)
    expect(count('draw')).toBe(1)
    expect(count('checkmate')).toBe(standard.filter((g) => g.reason === 'checkmated').length)
  })

  it('升變、吃過路兵、入堡都轉成引擎的寫法', () => {
    const g = game('e4 a6 e5 d5 exd6 Nf6 Nf3 Bf5 Be2 Nc6 O-O Qd7 Re1 O-O-O dxc7 a5 cxd8=Q+')
    const uci = replay(g).moves.map((m) => m.uci)
    expect(uci[4]).toBe('e5d6')
    expect(uci[10]).toBe('e1g1')
    expect(uci[13]).toBe('e8c8')
    expect(uci[16]).toBe('c7d8q')
  })

  it('壞掉的棋譜給中文說明', () => {
    expect(() => replay(game('e4 e5 Ke4'))).toThrow('棋譜讀不懂')
  })
})

describe('碰到節點上限時，兩邊還是用同一個深度比', () => {
  /** 每次搜尋實際能算到的深度，依序給 */
  const run = async (...reachable: number[]) => {
    const calls: AnalyseOptions[] = []
    const result = await compareMove(START, 'a2a3', async (_, options) => {
      const depth = Math.min(options.depth, reachable[calls.length] ?? 99)
      calls.push(options)
      const moves = options.searchMoves ?? ['e2e4', 'd2d4']
      return moves.map((move, i) => ({ rank: i + 1, depth, score: { type: 'cp', value: -i }, moves: [move] }))
    }, { depth: 16, multiPv: 2 })
    return { calls, depths: [result.topLines[0].depth, result.played.depth] }
  }
  it('最佳手只算到 13 層，實際那步也只算到 13 層', async () => {
    const { calls, depths } = await run(13)
    expect(calls).toEqual([{ depth: 16, multiPv: 2, fresh: true }, { depth: 13, searchMoves: ['a2a3'] }])
    expect(depths).toEqual([13, 13])
  })
  it('實際那步比較淺時，最佳手退到一樣的深度重算', async () => {
    const { calls, depths } = await run(16, 11)
    expect(calls[2]).toEqual({ depth: 11, multiPv: 2 })
    expect(depths).toEqual([11, 11])
  })
  it('沒碰到上限就只有兩次搜尋', async () => {
    expect((await run()).depths).toEqual([16, 16])
    expect((await run()).calls).toHaveLength(2)
  })
})

describe('analyseGame', () => {
  it('標出失誤，最佳手和實際那步用同一個局面、同一個深度比', async () => {
    const g = game('e4 e5 Qh5 Nc6 Qxe5+ Nxe5')
    const blunder = at(g, 5)
    const lost = [at(g, 5), at(g, 6)]
    const engine = new FakeEngine((fen) => (lost.includes(fen) ? -800 : 30), { [at(g, 4)]: ['g1f3'] })
    const result = await analyseGame(g, engine)
    expect(result.marks).toHaveLength(1)
    expect(result.marks[0]).toMatchObject({
      ply: 5, side: 'white', severity: 'blunder', drop: 830, bestMove: 'g1f3',
      before: { type: 'cp', value: 30 }, after: { score: { type: 'cp', value: -800 } },
    })
    expect(result.evals).toHaveLength(7)
    // 每一步都有最佳手和落差，細看過的那步用第二輪的結果
    expect(result.bestMoves).toHaveLength(6)
    expect(result.bestMoves[4]).toBe('g1f3')
    expect(result.drops).toEqual([0, 0, 0, 0, 830, 0])
    const deep = engine.calls.filter(({ options }) => options.depth !== 12)
    expect(deep).toEqual([
      { fen: at(g, 4), options: { depth: 16, multiPv: 3, fresh: true } },
      { fen: at(g, 4), options: { depth: 16, searchMoves: ['h5e5'] } },
    ])
    // 每次細看都先清掉引擎的記憶，第一輪不用
    expect(engine.calls.every(({ options }) => !!options.fresh === (options.depth > 12 && !options.searchMoves))).toBe(true)
    // 掃描 7 個局面、細看 2 次、兩條分析線太短各接 1 次。記最佳手不用多問引擎
    expect(engine.calls).toHaveLength(11)
    expect(engine.calls.slice(0, 7).map(({ fen }) => fen)).toEqual(replay(g).fens)
    expect(blunder).toBe(at(g, 5))
    expect(result.turningPoints).toEqual([5])
    expect(isCurrent(result, g)).toBe(true)
    expect(isCurrent({ ...result, version: 0 }, g)).toBe(false)
    expect(isCurrent({ ...result, bestMoves: undefined as never }, g)).toBe(false)
    expect(isCurrent(result, { ...g, moves: g.moves.slice(1) })).toBe(false)
  })

  it('第二輪覺得沒事，標記就拿掉', async () => {
    const g = game('e4 e5 a3 Nc6')
    const bad = at(g, 3)
    const engine = new FakeEngine((fen, depth) => (fen === bad && depth === 12 ? -300 : 0))
    const result = await analyseGame(g, engine)
    expect(engine.calls.some(({ options }) => options.depth === 16)).toBe(true)
    expect(result.marks).toEqual([])
    expect(result.evals[3].score.value).toBe(0)
    expect(result.drops[2]).toBe(0)
  })

  it('淺層要等對手回一步才看出來的失誤，也會細看', async () => {
    const g = game('e4 e5 h3 Nc6 a3 h6')
    // 第 3 步走壞，但淺層走完當下還看不出來，對手第 4 步之後才掉
    const collapsed = [4, 5, 6].map((ply) => at(g, ply))
    const engine = new FakeEngine(
      (fen, depth) => (collapsed.includes(fen) || (depth === 16 && fen === at(g, 3)) ? -800 : 0),
      { [at(g, 2)]: ['g1f3'] },
    )
    const own = (await analyseGame(g, engine)).marks.filter((m) => m.side === 'white')
    expect(own.map((m) => [m.ply, m.severity])).toEqual([[3, 'blunder']])
  })

  it('兩輪差很多時，用更深的第三次來決定', async () => {
    const g = game('e4 e5 h3 Nc6')
    const run = (deepest: number) => {
      const score: ScoreOf = (fen, depth) =>
        fen !== at(g, 3) ? 0 : depth === 12 ? -400 : depth === 16 ? -20 : deepest
      return analyseGame(g, new FakeEngine(score, { [at(g, 2)]: ['g1f3'] }))
    }
    expect((await run(-350)).marks.map((m) => [m.ply, m.drop])).toEqual([[3, 350]])
    expect((await run(-10)).marks).toEqual([])
  })

  it('實際那步就是引擎的最佳手時不標', async () => {
    const g = game('e4 e5 a3 Nc6')
    const engine = new FakeEngine((fen) => (fen === at(g, 3) ? -300 : 0), { [at(g, 2)]: ['a2a3'] })
    expect((await analyseGame(g, engine)).marks).toEqual([])
  })

  it('執黑時也是自己的失誤變成錯題卡，對手的不會', async () => {
    const g = game('f3 e5 a3 Qg5 g4 Nf6', { side: 'black' })
    // 白方第 5 步走壞，黑方第 4 步走壞
    const value: Record<string, number> = { [at(g, 4)]: 400, [at(g, 5)]: 0, [at(g, 6)]: 0 }
    const engine = new FakeEngine((fen) => value[fen] ?? 0, { [at(g, 3)]: ['g8f6'] })
    const result = await analyseGame(g, engine)
    expect(result.marks.map((m) => [m.ply, m.side, m.drop])).toEqual([
      [4, 'black', 400],
      [5, 'white', 400],
    ])
    expect(toMistakeCards(g, result)).toEqual([
      expect.objectContaining({
        id: `${g.url}#4`, ply: 4, side: 'black', playedMove: 'Qg5', bestMove: 'Nf6',
        drop: 400, severity: 'blunder', fenBefore: at(g, 3),
      }),
    ])
    expect(toMistakeCards(g, result)[0].analysisVersion).toBe(ANALYSIS_VERSION)
    expect(toMistakeCards(g, result)[0].punishingLine.length).toBeGreaterThanOrEqual(2)
  })

  it('終局不問引擎：將殺算贏，最後一步不會被當成失誤', async () => {
    const fool = game('f3 e5 g4 Qh4#', { side: 'black' })
    const black = await analyseGame(fool, new FakeEngine((fen) => (fen === at(fool, 3) ? { type: 'mate', value: -1 } : 0)))
    expect(black.evals.at(-1)).toEqual({ score: { type: 'mate', value: -1 }, end: 'checkmate' })
    expect(black.marks.filter((m) => m.side === 'black')).toEqual([])

    const white = await analyseGame({ ...fool, side: 'white' }, new FakeEngine((fen) => (fen === at(fool, 3) ? { type: 'mate', value: -1 } : 0)))
    expect(white.marks).toEqual([expect.objectContaining({ ply: 3, tags: ['ALLOWED_MATE'], severity: 'blunder' })])
  })

  it('自己的殺棋步數，走完要少一步', async () => {
    const g = game('e4 e5 a3 Nc6')
    const mate = (value: number) => ({ type: 'mate', value }) as const
    // 走之前 mate 2；淺層以為放掉了，深層發現還是有殺
    const engine = new FakeEngine((fen, depth) =>
      fen === at(g, 2) ? mate(2) : fen === at(g, 3) ? (depth === 12 ? 0 : mate(5)) : 0,
    )
    const result = await analyseGame(g, engine)
    expect(result.marks.filter((m) => m.side === 'white')).toEqual([])
  })

  it('大優走成逼和', async () => {
    const g = game('Qf7', { startFen: '7k/8/6K1/8/8/8/5Q2/8 w - - 0 1', reason: 'stalemate' })
    const result = await analyseGame(g, new FakeEngine(() => 900, { [g.startFen]: ['f2f8'] }))
    expect(result.evals[1]).toEqual({ score: { type: 'cp', value: 0 }, end: 'stalemate' })
    expect(result.marks[0]).toMatchObject({
      severity: 'blunder', tags: ['STALEMATE_THROW'], drop: 900, punishPv: [],
    })
    expect(toMistakeCards(g, result)).toHaveLength(1)
  })

  it('重複和棋：引擎不知道會重複，也不能把同一步當成最佳手', async () => {
    const g = game('Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8 Nf3', { reason: 'repetition' })
    expect(replay(g).end).toBe('draw')
    const engine = new FakeEngine(() => 600, { [at(g, 8)]: ['g1f3', 'e2e4'] })
    const mark = (await analyseGame(g, engine)).marks.find((m) => m.ply === 9)
    expect(mark).toMatchObject({ bestMove: 'e2e4', drop: 600, after: { end: 'draw' } })
  })

  it('認輸和超時的最後局面照常問引擎', async () => {
    const g = game('e4 e5', { reason: 'timeout' })
    const engine = new FakeEngine(() => 20)
    expect((await analyseGame(g, engine)).evals.at(-1)).toEqual({ score: { type: 'cp', value: 20 } })
  })

  it('只有一步的棋也能分析；沒走子和 Chess960 給說明', async () => {
    expect((await analyseGame(game('e4'), new FakeEngine())).evals).toHaveLength(2)
    await expect(analyseGame(game('e4', { moves: [] }), new FakeEngine())).rejects.toThrow('沒有走子')
    await expect(analyseGame(game('e4', { isStandard: false }), new FakeEngine())).rejects.toThrow('不是標準棋')
  })

  it('取消時先等引擎停下來才結束，同一個引擎可以馬上接著用', async () => {
    const engine = new FakeEngine()
    const controller = new AbortController()
    const progress: Progress[] = []
    const pending = analyseGame(game('e4 e5 a3'), engine, {
      signal: controller.signal,
      onProgress: (p) => {
        progress.push(p)
        if (p.done === 2) engine.hang = true
      },
    })
    const failed = expect(pending).rejects.toBeInstanceOf(EngineCancelledError)
    await new Promise((resolve) => setTimeout(resolve, 5))
    controller.abort()
    await failed
    expect(engine.cancels).toBe(1)
    expect(progress.at(-1)).toEqual({ phase: 'scan', done: 2, total: 4 })
    engine.hang = false
    expect((await analyseGame(game('e4'), engine)).evals).toHaveLength(2)
  })
})
