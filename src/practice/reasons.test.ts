import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { describeMark } from '../engine/lines'
import { mateIn } from '../engine/scoring'
import type { MoveMark, Score } from '../types'
import { collectOccurrences } from './questions'
import { findReason } from './reasons'
import { byUrl, fixtureAnalyses } from './testData'

const cp = (value: number): Score => ({ type: 'cp', value })
const mate = (value: number): Score => ({ type: 'mate', value })
const base: MoveMark = {
  ply: 41, side: 'white', severity: 'blunder', tags: [], drop: 330, winLoss: 0.3,
  before: cp(30), after: { score: cp(-300) }, bestMove: '', topLines: [], punishPv: [], bestPv: [],
}
/** 走法用空白隔開的 UCI。line 的第一步是實際走的那步。 */
function reason(fen: string, line: string, best: string, part: Partial<MoveMark> = {}) {
  const [played, ...punishPv] = line.split(' ')
  const bestPv = best.split(' ')
  const mark = { ...base, punishPv, bestPv, bestMove: bestPv[0], ...part }
  return findReason({ mark, facts: describeMark(mark, fen, played), fen })
}

// 1.e4 e5 2.Nf3 Nc6，輪白走。子還很多，不是殘局
const OPEN = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'
const CALM = 'f1c4 g8f6 d2d3 f8c5 h2h3 h7h6 a2a3 a7a6'
const HANG = 'f3d4 c6d4 h2h3 h7h6 a2a3 a7a6 b2b3'

/**
 * 走到那一步時，子力分剛好差 net。同樣的記號出現過兩次以上，就一定要講是第幾次。
 * 沒講走到哪一步的，是畫面顯示的前 5 步以內。
 */
function addsUp(text: string, steps: ReturnType<typeof walk>, net: number): boolean {
  const point = /走到(?:第 (\d+) 次)? (\S+?)，/.exec(text)
  if (!point) return steps.slice(0, 5).some((step) => step.net === net)
  const same = steps.filter((step) => step.san === point[2])
  if (point[1]) return same[Number(point[1]) - 1]?.net === net
  return same[0]?.net === net
}

// 要拿別的檔案來查時：PRACTICE_DATA=public/data/analyses.json
const analyses = fixtureAnalyses(process.env.PRACTICE_DATA)

describe('每一類都要有證據', () => {
  it('送子：下一步就被白吃', () => {
    expect(reason(OPEN, HANG, CALM)).toEqual({
      category: 'hung', text: '走完 Nd4，對手 Nxd4 就白吃你一隻馬。',
    })
    // 自己先吃了一個兵
    expect(reason(OPEN, 'f3e5 c6e5 h2h3 h7h6 a2a3 a7a6 b2b3', CALM)).toEqual({
      category: 'hung', text: '走完 Nxe5，對手 Nxe5 就吃掉你一隻馬，你只換到一個兵。',
    })
  })

  it('馬上吃得回來、結果不明，或走最佳手也一樣會丟，都不能說是送子', () => {
    // 換馬：Bb5 被 Nd4 換掉前先吃回來
    const swap = 'f3d4 e5d4 d1h5 d8h4 h5h4 g8f6 h4d8 e8d8 h2h3 h7h6 a2a3 a7a6'
    expect(reason(OPEN, swap, CALM).category).not.toBe('hung')
    expect(reason(OPEN, 'f3d4 c6d4', CALM)).toEqual({ category: 'other', text: '引擎認為這步更好：Bc4。' })
    expect(reason(OPEN, HANG, 'f3g5 d8g5 h2h3 h7h6 a2a3 a7a6 b2b3').category).toBe('other')
  })

  it('馬上在同一格吃回來的，是換子不是送子', () => {
    // daily-350177125 的 13...Bxb4：馬被吃，但兵馬上吃回那隻象
    const real = analyses.find((row) => row.gameUrl.endsWith('/350177125'))!
    const found = collectOccurrences(byUrl.get(real.gameUrl)!, real).find((one) => one.ply === 26)
    expect(found?.reason.category).not.toBe('hung')
  })

  it('漏看戰術：最佳手吃子而且得子，走的那步沒有', () => {
    const fen = 'r1b1kbnr/pppp1ppp/2n5/4q3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 4'
    const quiet = 'a2a3 a7a6 h2h3 h7h6 b2b3 b7b6'
    expect(reason(fen, quiet, 'f3e5 c6e5 h2h3 h7h6 a2a3 a7a6 b2b3')).toEqual({
      category: 'tactic',
      text: '這裡有 Nxe5 可以吃子，照引擎的線走，你會吃到一個皇后，被吃掉一隻馬，子力分多 6。',
    })
    // 走的那步也得到一樣多
    expect(reason(fen, 'f3e5 c6e5 h2h3 h7h6 a2a3 a7a6 b2b3', 'f3e5 c6e5 h2h3 h7h6 a2a3 a7a6 b2b3').category).toBe('other')
    // 只多一個兵不算
    expect(reason(OPEN, quiet, 'f1b5 a7a6 b5c6 d7c6 f3e5 h7h6 h2h3 b7b6 a2a3 h6h5').category).toBe('other')
  })

  it('漏看戰術：有殺棋沒走', () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/1R4K1 w - - 0 1'
    expect(reason(fen, 'g1f1 g8f8', 'b1b8', { before: mate(1), after: { score: cp(500) } })).toEqual({
      category: 'tactic', text: '這裡 Rb8# 可以直接將殺。',
    })
    // 換一種殺法不算漏掉
    expect(reason(fen, 'g1f1 g8f8', 'b1b8', { before: mate(1), after: { score: mate(3) } }).category).toBe('endgame')
  })

  it('王的安全：走完會被將殺；本來就逃不掉的不算', () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2'
    const after = { score: mate(-1) }
    expect(reason(fen, 'g2g4 d8h4', 'e2e4 b8c6', { after })).toEqual({
      category: 'king', text: '走完 g4，對手下一步 Qh4# 就將殺。',
    })
    expect(reason(fen, 'g2g3 d7d6', 'e2e4 b8c6', { after: { score: mate(-3) } }).text).toBe(
      '走完 g3，對手有 3 步殺，從 d6 開始。',
    )
    expect(reason(fen, 'g2g4 d8h4', 'e2e4 b8c6', { before: mate(-2), after }).category).toBe('other')
    expect(reason(fen, 'g2g3 d7d6', 'e2e4 b8c6', { after: { score: mate(-9) } }).category).toBe('other')
  })

  it('王的安全：連續兩次將軍才算，一次不算，殘局不算', () => {
    const fen = 'rnb1kbnr/pppp1ppp/8/4p3/4P2q/8/PPPP1PPP/RNBQKBNR w KQkq - 0 3'
    expect(reason(fen, 'g1h3 h4f2 h3f2 f8c5', CALM).category).toBe('other')
    expect(reason(fen, 'f1e2 h4f2 e1f2 f8c5 f2f1 a7a6 h2h3 h7h6', 'b1c3 b8c6')).toEqual({
      category: 'king', text: '走完 Be2，對手可以連續將軍，先 Qxf2+，再 Bc5+。',
    })
    const rooks = '7k/8/8/8/8/6r1/5r2/K7 w - - 0 1'
    expect(reason(rooks, 'a1b1 f2f1 b1c2 g3g2', 'a1b1').category).toBe('endgame')
  })

  it('走完就和棋', () => {
    const fen = '7k/8/5KQ1/8/8/8/8/8 w - - 0 1'
    const end = { before: mate(1), after: { score: cp(0), end: 'stalemate' as const } }
    expect(reason(fen, 'g6f7', 'g6g7', end)).toEqual({
      category: 'endgame', text: '走完 Qf7，對手沒被將軍，卻一步都不能走，直接變成逼和。',
    })
  })

  it('過幾步才會少子的，照原本的分類，再補一句少了什麼', () => {
    expect(reason(OPEN, 'a2a3 h7h6 f3e5 c6e5 b2b3 a7a6 g2g3 b7b6 h2h3', CALM)).toEqual({
      category: 'other',
      text: '引擎認為這步更好：Bc4。走 a3 的話，照引擎的線走，你會少掉一隻馬，只換到一個兵。',
    })
  })

  it('同樣的記號出現兩次時，講清楚走到第幾次', () => {
    // daily-400290267 的 27.Kc1：雙方都走了 Rxd3
    const fen = 'r2r2k1/2p3pp/p3p1n1/1p3p2/1PPqbP2/PR1B2PP/2Q5/3K1R2 w - - 4 27'
    const line = 'd1c1 e4d3 b3d3 d4d3 c2d3 d8d3 h3h4 g6e7 h4h5 g8f7 h5h6 d3a3 c1c2'
    expect(reason(fen, line, 'd1e2 h7h6').text).toContain('照引擎的線走到第 2 次 Rxd3，你會少掉一個城堡。')
  })

  it('都查不到證據時，只看場上子力和第幾步，再不行就不猜', () => {
    const quiet = 'a2a3 a7a6'
    expect(reason(OPEN, quiet, 'h2h3 h7h6', { ply: 24 }).category).toBe('opening')
    expect(reason(OPEN, quiet, 'h2h3 h7h6', { ply: 25 })).toEqual({
      category: 'other', text: '引擎認為這步更好：h3。',
    })
    const six = 'r3k2r/pppp4/8/8/8/8/PPPP4/RN2KB1R w - - 0 1'
    expect(reason(six, 'a2a3 a7a6', 'b2b3 b7b6', { ply: 5 })).toEqual({
      category: 'endgame', text: '場上除了國王和兵只剩 6 個子，已經是殘局。引擎認為 b3 更好。',
    })
  })
})

/** 不用 lines.ts，自己數棋盤上的子來查每句話。 */
const POINTS: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
const NAME: Record<string, string> = { n: '一隻馬', b: '一隻象', r: '一個城堡', q: '一個皇后' }
const COUNT: Record<string, number> = { 一: 1, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6 }
const KIND: Record<string, number> = { 兵: 1, 馬: 3, 象: 3, 城堡: 5, 皇后: 9 }
/** 把「兩隻馬和一個兵」換算成分數 */
const points = (text: string) =>
  [...text.matchAll(/([一兩三四五六])[個隻](兵|馬|象|城堡|皇后)/g)].reduce((sum, [, n, kind]) => sum + COUNT[n] * KIND[kind], 0)
function walk(fen: string, line: string[]) {
  const chess = new Chess(fen)
  const color = chess.turn()
  const balance = () =>
    chess.board().flat().reduce((sum, p) => sum + (p ? (p.color === color ? 1 : -1) * POINTS[p.type] : 0), 0)
  const start = balance()
  const steps = line.map((uci) => {
    const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    return { san: move.san, to: move.to as string, captured: move.captured, check: chess.isCheck(), mate: chess.isCheckmate(), net: balance() - start }
  })
  // 線剛好停在吃子那步時，馬上吃得回來就再算一步
  const last = steps.at(-1)
  const back = last?.captured && chess.moves({ verbose: true }).find((move) => move.to === last.to)
  if (back) chess.move(back)
  return Object.assign(steps, { end: balance() - start })
}

it('真實對局的每一句理由都和分析線、局面對得起來', () => {
  const counts: Record<string, number> = {}
  const problems: string[] = []
  for (const analysis of analyses) {
    const game = byUrl.get(analysis.gameUrl)
    if (!game) continue
    for (const one of collectOccurrences(game, analysis)) {
      const { category, text } = one.reason
      counts[category] = (counts[category] ?? 0) + 1
      const mark = analysis.marks.find((m) => m.ply === one.ply)
      const punish = walk(one.fen, [one.played, ...(mark?.punishPv ?? [])])
      const best = walk(one.fen, mark?.bestPv ?? [one.best])
      const now = mateIn(one.after.score, one.side)
      const had = mateIn(one.before, one.side)
      const pieces = one.fen.split(' ')[0].match(/[qrbn]/gi)?.length ?? 0
      const claims: [boolean, string][] = []
      if (text.includes('對手有') || text.includes('下一步')) {
        claims.push([now !== null && now < 0 && now >= -5, '被殺'])
        const steps = /(\d+) 步殺/.exec(text)
        if (steps) claims.push([-now! === Number(steps[1]), '步數'])
        else claims.push([punish[1].mate && text.includes(punish[1].san), '一步殺'])
      } else if (/你有 \d+ 步殺|直接將殺/.test(text)) {
        claims.push([had !== null && had > 0 && !(now !== null && now > 0), '漏殺'])
        claims.push([text.includes(best[0].san), '漏殺的著法'])
      } else if (category === 'hung') {
        const reply = punish[1]
        claims.push([text.includes(`對手 ${reply.san} 就`) && text.includes(NAME[reply.captured!]), '被吃的子'])
        claims.push([punish.end <= -1 && Math.min(...punish.map((s) => s.net)) <= -2, '真的少子'])
        const back = punish[2]
        claims.push([!(back?.to === reply.to && POINTS[back.captured ?? 'k'] >= 3), '沒有馬上吃回來'])
      } else if (category === 'tactic') {
        claims.push([text.includes(best[0].san) && (!!best[0].captured || best[0].check), '吃子或將軍'])
        claims.push([best.end >= 1 && Math.max(...best.map((s) => s.net)) >= 2, '真的得子'])
        const got = /吃到(.+?)(?:，被吃掉(.+?)，子力分多 (\d+))?。$/.exec(text)
        if (got && !text.includes('步殺')) {
          const net = points(got[1]) - points(got[2] ?? '')
          claims.push([addsUp(text, best, net) && (!got[3] || Number(got[3]) === net), '得子加起來和棋盤一樣'])
        }
      } else if (category === 'king') {
        claims.push([punish[1].check && punish[3].check && text.includes(punish[1].san) && text.includes(punish[3].san), '連續將軍'])
      } else if (text.includes('和棋') || text.includes('逼和')) claims.push([!!one.after.end, '和棋'])
      else if (category === 'endgame') claims.push([pieces <= 6 && text.includes(pieces ? `只剩 ${pieces} 個子` : '只剩國王和兵'), '子數'])
      else if (category === 'opening') claims.push([one.ply <= 24 && text.includes(`第 ${Math.ceil(one.ply / 2)} 步`), '步數'])
      else claims.push([text.startsWith(`引擎認為這步更好：${best[0].san}。`), '不猜'])
      if (text.includes('你會少掉')) {
        const [, lost, gained = ''] = /少掉(.+?)(?:，只換到(.+?))?。$/.exec(text)!
        claims.push([addsUp(text, punish, points(gained) - points(lost)), '少掉的子加起來和棋盤一樣'])
      }
      for (const [ok, what] of claims) if (!ok) problems.push(`${one.id} ${what}：${text}`)
    }
  }
  if (process.env.PRACTICE_DATA) process.stdout.write(`${JSON.stringify(counts)}\n`)
  expect(problems).toEqual([])
  expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBeGreaterThan(20)
})
