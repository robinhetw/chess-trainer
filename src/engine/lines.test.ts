import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { describeLine, exchange, netMaterial, playLine } from './lines'

const FEN = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1'
const G4 = {
  fen: 'rnb1kbnr/ppp2ppp/8/3qp3/8/2P5/PP1P1PPP/RNBQKBNR w KQkq - 0 4',
  line: 'g2g4 d5h1 d2d4 h1g1 h2h3 h7h5 c1e3 h5g4 h3g4 g1g4 d1g4 c8g4 b1d2'.split(' '),
}
const range = { min: 1, max: 5 }
const sans = (steps: { san: string }[]) => steps.map((step) => step.san)

describe('describeLine', () => {
  it('同樣的子互換就抵銷，從先走的那方算', () => {
    // Nxe5 Nxe5：白方用馬換兵，後面兩步沒有吃子
    const line = ['f3e5', 'c6e5', 'd2d3', 'd7d6']
    expect(describeLine(FEN, line, range).material).toEqual({ gained: ['p'], lost: ['n'], promoted: [] })
  })

  it('後面還要吃子、或分析線在這裡斷掉，都不下結論', () => {
    expect(describeLine(FEN, ['f3e5'], range)).toMatchObject({ rest: [], material: null })
    expect(describeLine(FEN, ['b1c3', 'g8f6', 'f3e5', 'c6e5'], range).material).toBeNull()
  })

  it('雙重攻擊的那一步不算結束，會接到真的吃到子為止（299280632 第 40 步 Rc1）', () => {
    const fen = '2kr4/1p5p/pP4p1/P1p3P1/2P1p3/2n1K3/8/4R3 w - - 0 40'
    const line = ['e1c1', 'd8d3', 'e3f4', 'c3e2', 'f4e4', 'e2c1', 'e4f4', 'd3d2', 'f4e3']
    const facts = describeLine(fen, line.slice(0, 5), { min: 3, max: 4 })
    expect(sans(facts.shown)).toEqual(['Rc1', 'Rd3+', 'Kf4', 'Ne2+'])
    expect(facts.material).toBeNull()
    const settled = describeLine(fen, line, { min: 3, max: 4 })
    expect(sans(settled.rest)).toEqual(['Kxe4', 'Nxc1'])
    expect(settled.material).toEqual({ gained: ['p'], lost: ['r'], promoted: [] })
  })

  it('結果在顯示範圍內就定了，不另外接後面的步', () => {
    const line = ['f3e5', 'c6e5', 'd2d3', 'd7d6', 'a2a3', 'a7a6', 'h2h3', 'h7h6']
    const facts = describeLine(FEN, line, range)
    expect(facts.shown).toHaveLength(5)
    expect(facts.rest).toEqual([])
  })

  it('吃過路兵也算吃到兵，自己升變就不下結論', () => {
    const ep = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1'
    expect(describeLine(ep, ['e5d6', 'e8d7', 'e1d1', 'd7e8'], range).material).toEqual({ gained: ['p'], lost: [], promoted: [] })
    const promo = '4k3/P7/8/8/8/8/8/4K3 w - - 0 1'
    expect(describeLine(promo, ['a7a8q', 'e8d7', 'e1d1', 'd7e7'], range).material).toBeNull()
  })

  it('對手升變也算少子；升變的子馬上被吃掉，只算丟了兵', () => {
    const fen = '4k3/8/8/8/8/8/p6P/1R2K3 b - - 0 1'
    // 從白方看：h3 之後黑兵升變
    const white = fen.replace(' b ', ' w ')
    const promoted = describeLine(white, ['h2h3', 'a2a1q', 'e1e2', 'a1a7', 'e2d2', 'e8d7', 'd2c2'], range)
    expect(promoted.material).toEqual({ gained: [], lost: [], promoted: ['q'] })
    expect(netMaterial(promoted.material!)).toBe(-8)
    const taken = describeLine(white, ['h2h3', 'a2a1q', 'b1a1', 'e8d7', 'e1d2', 'd7c7', 'd2c2'], range)
    expect(taken.material).toEqual({ gained: ['p'], lost: [], promoted: [] })
  })

  it('後面一直換子，但明顯丟的子沒拿回來，就講出來（287374736 第 4 步 g4）', () => {
    const facts = describeLine(G4.fen, G4.line, { min: 3, max: 5 })
    expect(sans(facts.shown)).toEqual(['g4', 'Qxh1', 'd4', 'Qxg1', 'h3'])
    expect(facts.rest).toEqual([])
    expect(facts.material).toEqual({ gained: [], lost: ['n', 'r'], promoted: [] })
  })

  it('後面拿回來的，或線斷在換子途中說不準的，不說丟子', () => {
    // 先丟馬，後面又吃回一隻
    const back = ['f3e5', 'c6e5', 'd2d4', 'a7a6', 'd4e5', 'h7h6', 'h2h3', 'b7b6', 'a2a3', 'c7c6', 'b2b3']
    expect(describeLine(FEN, back, range).material).toEqual({ gained: ['p'], lost: [], promoted: [] })
    // 線斷在剛被吃掉的地方，不知道吃不吃得回來
    expect(describeLine(FEN, ['a2a3', 'a7a6', 'f3e5', 'c6e5'], range).material).toBeNull()
  })

  it('線斷掉的地方還有子等著被吃，會推翻結論的就不說（853547894 第 12 步 b4）', () => {
    const fen = 'r1bq1rk1/4bppp/p2p1n2/1pp3N1/3pP3/NP1Q3P/P1PP1PP1/R3KB1R b KQ - 1 12'
    // 最後 d5 同時捉馬和象，白方救不了兩個
    const line = 'b5b4 a3c4 f8e8 e1c1 e7f8 h3h4 h7h6 f2f4 f6e4 g5e4 c8f5 d1e1 d6d5'
    expect(describeLine(fen, line.split(' '), { min: 3, max: 5 })).toMatchObject({ rest: [], material: null })
  })

  it('同一格換子：只算合法、划算的吃法', () => {
    // 兵保護的馬：皇后去吃會虧，兵去吃才賺
    expect(exchange(new Chess('4k3/2p5/3n4/8/8/8/3Q4/4K3 w - - 0 1'), 'd6')).toBe(0)
    expect(exchange(new Chess('4k3/2p5/3n4/4P3/8/8/3Q4/4K3 w - - 0 1'), 'd6')).toBe(3)
    // 車被牽制住，不能去吃
    expect(exchange(new Chess('4r1k1/8/8/8/8/8/n3R3/4K3 w - - 0 1'), 'a2')).toBe(0)
  })

  it('後面又少子的，不說打平（904642925 第 14 步 c3）', () => {
    const fen = 'r1b1r1k1/ppp2ppp/2n5/8/1b2NB2/8/qPP1NQPP/2KR1B1R w - - 0 14'
    const line = 'c2c3 e8e4 e2g3 e4e8 c3b4 a2a1 c1c2 a1a4 c2c1 c8g4 f1d3 g4d1 h1d1'
    expect(describeLine(fen, line.split(' '), { min: 3, max: 5 })).toMatchObject({ rest: [], material: null })
  })

  it('不合法的著法就停在前面', () => {
    expect(playLine(FEN, ['f3e5', 'a1a8', 'c6e5'])).toHaveLength(1)
  })
})
