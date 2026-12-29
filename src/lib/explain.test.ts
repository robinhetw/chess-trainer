import { describe, expect, it } from 'vitest'
import { FakeEngine, type ScoreOf } from '../engine/fakeEngine'
import { analyseGame, replay } from '../engine/gameAnalyzer'
import { describeMark } from '../engine/lines'
import { seedGames } from '../testing'
import type { MoveMark, Score } from '../types'
import { explain, formatEval, formatScore } from './explain'
import { summarizeAll } from './games'

const cp = (value: number): Score => ({ type: 'cp', value })
const mate = (value: number): Score => ({ type: 'mate', value })

it('分數從使用者的角度顯示', () => {
  expect(formatScore(cp(120), 'black')).toBe('-1.2')
  expect(formatScore(cp(-120), 'black')).toBe('+1.2')
  expect(formatScore(cp(-3), 'white')).toBe('0.0')
  expect(formatScore(mate(-3), 'black')).toBe('3 步殺')
  expect(formatScore(mate(-3), 'white')).toBe('被 3 步殺')
  expect(formatEval({ score: mate(1), end: 'checkmate' }, 'white')).toBe('將殺')
})

/** 後面接幾步不吃子的著法，讓局面安靜下來。 */
const FEN = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1'
const QUIET = ['a2a3', 'a7a6', 'h2h3', 'h7h6']
const base: MoveMark = {
  ply: 1, side: 'white', severity: 'blunder', tags: [], drop: 330, winLoss: 0.3,
  before: cp(30), after: { score: cp(-300) }, bestMove: 'f1c4', topLines: [],
  punishPv: ['c6e5', ...QUIET], bestPv: ['f1c4', 'g8f6', 'd2d3', 'f8c5', 'h2h3', 'h7h6', 'a2a3', 'a7a6'],
}
const text = (part: Partial<MoveMark> = {}, played = 'f3e5', fen = FEN) => {
  const mark = { ...base, ...part }
  return explain(mark, describeMark(mark, fen, played)).join('')
}

describe('吃子的說明和分析線一致', () => {
  it('這步自己吃了子，再被吃回來', () => {
    expect(text()).toBe(
      '走之前局面差不多，走完 Nxe5 變成對手明顯比較好（引擎評分從 +0.3 掉到 -3.0）。' +
        '對手會走 Nxe5。照這條線走，你會少掉一隻馬，只吃到一個兵（包括這步吃的），子力分少 2。' +
        '比較好的是 Bc4（引擎評分 +0.3）。',
    )
  })

  it('子力沒有虧也照實講換了什麼，不說沒有丟子', () => {
    // 白車吃掉黑車，自己被吃掉馬：賺 2 分
    const fen = 'r5k1/8/8/8/2b5/8/4N3/R5K1 w - - 0 1'
    const line = { bestPv: ['g1f2'], punishPv: ['g8f7', 'g1f2', 'c4e2', 'f2e1', 'e2c4', 'e1d2', 'f7f6', 'd2c3'] }
    expect(text(line, 'a1a8', fen)).toContain('你會吃到一個城堡（包括這步吃的），也會被吃掉一隻馬，子力分多 2，但引擎評分還是掉了。')
    expect(text(line, 'a1a8', 'b5k1/8/8/8/2b5/8/4N3/R5K1 w - - 0 1')).toContain(
      '你會吃到一隻象（包括這步吃的），也會被吃掉一隻馬，子力分沒有變，但引擎評分掉了。',
    )
  })

  it('吃子結果不明，或線裡沒有子力變化時，不下任何結論', () => {
    for (const punishPv of [['c6e5'], ['c6e5', 'd2d4', 'e5g6', 'd1d8', 'e8d8']]) {
      expect(text({ punishPv })).toContain('對手最強的回應是 Nxe5，可以點下面的著法一步步看。')
    }
    const quiet = text({ punishPv: ['a7a6', 'h2h3', 'h7h6', 'd2d3', 'd7d6', 'c2c3'] }, 'a2a3')
    expect(quiet).toContain('對手最強的回應是 a6')
    expect(quiet).not.toMatch(/丟子|少掉|局面也|吃虧在/)
  })

  it('要再走幾步才會丟子時，把後面的著法講出來', () => {
    const punishPv = ['a7a6', 'h2h3', 'h7h6', 'd2d3', 'd8h4', 'f3h4', ...['a6a5', 'g2g3', 'a5a4']]
    // 第 5 步之後才吃：對手送后，使用者多吃到皇后
    expect(text({ punishPv }, 'a2a3')).toContain('照這條線走到 Nxh4，你會吃到一個皇后，子力分多 9')
  })

  it('最佳手吃得到子時會講；數量用中文，中文之間沒有空格', () => {
    const fen = '6k1/8/8/3n1n2/8/2N3P1/8/3Q2K1 w - - 0 1'
    const bestPv = ['c3d5', 'g8f7', 'd1f3', 'f7e8', 'f3f5', 'e8d8', 'g1f2', 'd8e8', 'f2f3']
    const result = text({ bestMove: 'c3d5', bestPv, punishPv: ['g8f7', 'g1f2', 'f7g8', 'f2g1', 'g8f7'] }, 'g1h1', fen)
    expect(result).toContain('可以吃到兩隻馬。')
    expect(result).not.toMatch(/[\u4e00-\u9fff] +[\u4e00-\u9fff]/)
  })

  it('照最佳手走也會少子時，不全怪這一步', () => {
    expect(text({ bestMove: 'f3g5', bestPv: ['f3g5', 'd8g5', ...QUIET] })).toContain('不過就算走最佳手，照引擎的線走，也會少掉子。')
  })
})

it('走之前和走之後說法一樣時，大優的人不會被說成退步', () => {
  expect(text({ before: cp(1300), after: { score: cp(900) } })).toContain(
    '走之前和走之後都是你大幅領先，只是 Nxe5 讓優勢變小（引擎評分從 +13.0 掉到 +9.0）。',
  )
  expect(text({ before: cp(-600), after: { score: cp(-900) } })).toContain('Nxe5 又讓差距變大')
  expect(text({ before: cp(60), after: { score: cp(-60) } })).toContain('局面都差不多，不過 Nxe5 讓局面差了一點')
})

describe('從分析走到說明', () => {
  const [seed] = summarizeAll(seedGames())
  /** 白方在 fen 走 played，分析後取第一步的說明。 */
  async function analyse(fen: string, moves: string, scoreOf: ScoreOf, pv: string[], reason = 'resigned') {
    const game = { ...seed, isStandard: true, side: 'white' as const, startFen: fen, moves: moves.split(' '), reason }
    const result = await analyseGame(game, new FakeEngine(scoreOf, { [fen]: [pv[0]] }, [[fen, ...pv]]))
    const mark = result.marks.find((m) => m.ply === 1)!
    const { fens, moves: played } = replay(game)
    const facts = describeMark(mark, fens[0], played[0].uci)
    return { mark, facts, text: explain(mark, facts).join('') }
  }
  const TWO = '4k3/8/7R/8/8/8/8/R3K3 w - - 0 1'
  const THREE = '8/4k3/8/7R/8/8/8/R3K3 w - - 0 1'

  it.each([
    [2, TWO, 'Kd2 Kd7', ['h6h7', 'e8d8', 'a1a8'], 'Rh7'],
    [3, THREE, 'Kd2 Kd6', ['a1a6', 'e7d7', 'h5h7', 'd7e8', 'a6a8'], 'Ra6'],
  ])('漏掉 %i 步殺，而且那條線真的走到將殺', async (count, fen, moves, pv, first) => {
    const { mark, facts, text } = await analyse(fen, moves, (at) => (at === fen ? mate(count) : 600), pv)
    expect(mark).toMatchObject({ tags: ['MISSED_MATE'], severity: 'mistake' })
    expect(facts.best.shown.at(-1)!.mate).toBe(true)
    expect(facts.best.shown).toHaveLength(count * 2 - 1)
    expect(text).toContain(`這裡你有 ${count} 步殺，從 ${first} 開始。走 Kd2 就沒有殺棋了。`)
    expect(text).not.toContain('比較好的是')
  })

  it('大優時走成重複和棋', async () => {
    const moves = 'Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8 Nf3'.split(' ')
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
    const game = { ...seed, isStandard: true, side: 'white' as const, startFen, moves, reason: 'repetition' }
    const { fens, moves: played } = replay(game)
    const engine = new FakeEngine(() => 600, { [fens[8]]: ['g1f3', 'e2e4'] })
    const mark = (await analyseGame(game, engine)).marks.find((m) => m.ply === 9)!
    expect(explain(mark, describeMark(mark, fens[8], played[8].uci))).toEqual([
      '走完 Nf3 就和棋了，走之前是你大幅領先。',
      expect.stringMatching(/^比較好的是 e4（引擎評分 \+6\.0）/),
    ])
  })
})
