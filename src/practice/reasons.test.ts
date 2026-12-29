import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { describeMark } from '../engine/lines'
import { mateIn } from '../engine/scoring'
import { swapOff, tailRange } from '../lib/explainClaims'
import type { GameAnalysis, MoveMark, Score } from '../types'
import { type Occurrence, collectOccurrences } from './questions'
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

// 直接查網站會送出去的那 88 盤
const analyses = fixtureAnalyses('public/data/analyses.json')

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
    // 馬上在別的地方吃回一個子，是互吃
    const desperado = 'a2a3 e4f3 c3d5 f3g2'
    expect(reason('r1bqkb1r/pppp1ppp/2n5/3n4/4p3/2N2N2/PPPPBPPP/R1BQK2R w KQkq - 0 6', desperado, 'c3d5 e4f3').category).not.toBe('hung')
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
    const quiet = 'a2a3 e5e7 h2h3 h7h6 b2b3 b7b6'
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
    // daily-370370371 的 13.Nc3：雙方都走了 Bxa3
    expect(real('370370371#25').one.reason.text).toContain('照引擎的線走到第 2 次 Bxa3，你會少掉一個皇后，只換到一隻象。')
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
    return { san: move.san, to: move.to as string, fen: chess.fen(), promotion: move.promotion, captured: move.captured, check: chess.isCheck(), mate: chess.isCheckmate(), net: balance() - start }
  })
  const net = balance() - start
  const tail = tailRange(chess.fen(), color, net)
  // 線斷掉之後，輪到走的那方先把最划算的吃掉
  return Object.assign(steps, { tail, end: chess.turn() === color ? tail.high : tail.low })
}

type Claims = [ok: boolean, what: string][]

/** 對手下一步吃子之後，照棋盤算這筆帳；不是當場丟子就回傳 null。 */
function lostAtOnce(punish: ReturnType<typeof walk>) {
  const [first, reply, answer] = punish
  if (!reply?.captured || POINTS[reply.captured] < 3 || first.promotion || reply.promotion) return null
  const back = swapOff(reply.fen, reply.to)
  const took = answer?.captured && answer.to === reply.to ? POINTS[answer.captured] : 0
  const elsewhere = !!answer?.captured && answer.to !== reply.to && POINTS[answer.captured] >= 3
  // 合法又划算的吃回來，引擎的線卻沒走，就說不準
  const unclear = back > 1 && back !== took
  const got = POINTS[first.captured ?? 'k'] + (back > 1 ? took : 0)
  return { back, got, net: got - POINTS[reply.captured], traded: elsewhere || unclear }
}

/** 線上換完子的地方（下一步沒有吃子）和線的最後，淨分最多回到多少。 */
function bestLater(punish: ReturnType<typeof walk>): number {
  const pauses = punish.filter((_, i) => i >= 3 && i < punish.length - 1 && !punish[i + 1].captured && !punish[i + 1].promotion)
  return Math.max(punish.end, ...pauses.map((step) => step.net))
}

/** 查一題的理由，回傳講錯的地方。 */
function check(one: Occurrence, analysis: GameAnalysis, reason = one.reason): string[] {
  const { category, text } = reason
  const mark = analysis.marks.find((m) => m.ply === one.ply)
  const punish = walk(one.fen, [one.played, ...(mark?.punishPv ?? [])])
  const best = walk(one.fen, mark?.bestPv ?? [one.best])
  const now = mateIn(one.after.score, one.side)
  const had = mateIn(one.before, one.side)
  const board = one.fen.split(' ')[0]
  const pieces = board.match(/[qrbn]/gi)?.length ?? 0
  const endgame = pieces <= 6 && !(board.includes('q') && board.includes('Q'))
  const lost = lostAtOnce(punish)
  const claims: Claims = []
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
    const parts = /對手 (\S+) 就(白吃|吃掉)你(.+?)(?:，你只換到(.+))?。$/.exec(text)
    claims.push([parts?.[1] === reply.san && parts[3] === NAME[reply.captured!], '被吃的子'])
    claims.push([lost !== null && !lost.traded, '不是換子'])
    if (parts && lost) {
      claims.push([points(parts[4] ?? '') === lost.got, '換到什麼'])
      if (parts[2] === '白吃') claims.push([lost.back === 0 && lost.got === 0, '白吃'])
      claims.push([lost.net <= -2 && bestLater(punish) <= lost.net + 1, '後面沒有拿回來'])
    }
  } else if (category === 'tactic') {
    claims.push([text.includes(best[0].san) && (!!best[0].captured || best[0].check), '吃子或將軍'])
    const got = /吃到(.+?)(?:，被吃掉(.+?)，子力分多 (\d+))?。$/.exec(text)
    if (got) {
      const net = points(got[1]) - points(got[2] ?? '')
      claims.push([addsUp(text, best, net) && (!got[3] || Number(got[3]) === net), '得子加起來和棋盤一樣'])
      claims.push([net >= 2 && best.tail.low >= net - 1, '走到最後真的得子'])
    }
  } else if (category === 'king') {
    const [, first, , second, answer] = punish
    claims.push([first.check && second.check && text.includes(first.san) && text.includes(second.san), '連續將軍'])
    claims.push([!(second.captured && answer?.captured && answer.to === second.to), '將軍不是在換子'])
  } else if (text.includes('和棋') || text.includes('逼和')) claims.push([!!one.after.end, '和棋'])
  else if (category === 'endgame') claims.push([endgame && text.includes(pieces ? `只剩 ${pieces} 個子` : '只剩國王和兵'), '殘局'])
  else if (category === 'opening') {
    claims.push([one.ply <= 24 && text.startsWith(`第 ${Math.ceil(one.ply / 2)} 步還在開局，這步和引擎的建議不同。引擎認為 ${best[0].san} 更好。`), '開局'])
  } else claims.push([text.startsWith(`引擎認為這步更好：${best[0].san}。`), '不猜'])
  if (text.includes('你會少掉')) {
    const [, gone, gained = ''] = /少掉(.+?)(?:，只換到(.+?))?。$/.exec(text)!
    const net = points(gained) - points(gone)
    claims.push([addsUp(text, punish, net), '少掉的子加起來和棋盤一樣'])
    claims.push([punish.tail.high <= net + 1, '走到最後真的少子'])
  }
  // 反過來查：當場丟子，而且走最佳手不會丟，就一定要歸在送子。有殺棋、走完就和棋的先講那個
  const dropped = lost && !lost.traded && lost.net <= -2 && bestLater(punish) <= lost.net + 1 && best.end >= lost.net + 2
  if (dropped && mark && !one.after.end && !/步殺|將殺/.test(text)) claims.push([category === 'hung', '當場丟子要講'])
  return claims.filter(([ok]) => !ok).map(([, what]) => `${one.id.split('/').at(-1)} ${what}：${text}`)
}

const all = analyses.flatMap((analysis) => {
  const game = byUrl.get(analysis.gameUrl)
  return game ? collectOccurrences(game, analysis).map((one) => ({ one, analysis })) : []
})
const real = (id: string) => all.find(({ one }) => one.id.endsWith(`/${id}`))!

it('88 盤的每一句理由都和分析線、局面對得起來', () => {
  expect(all.filter(({ one }) => one.severity).length).toBeGreaterThan(300)
  expect(all.flatMap(({ one, analysis }) => check(one, analysis))).toEqual([])
}, 120_000)

describe('上線後被抓到的假話', () => {
  // 著法、當時的分類和文字、檢查器要說哪裡錯、現在的文字
  it.each([
    ['853547894#24', 'opening', '第 12 步還在開局，這步和引擎的建議不同。引擎認為 h6 更好。走 b4 的話，照引擎的線走到第 2 次 Nxe4，你會少掉一隻馬，只換到一個兵。',
      '走到最後真的少子', '第 12 步還在開局，這步和引擎的建議不同。引擎認為 h6 更好。'],
    ['859594976#66', 'hung', '走完 Nd6，對手 Bxd6 就白吃你一隻馬。', '白吃', '引擎認為這步更好：Re8。走 Nd6 的話，照引擎的線走，你會少掉一隻馬。'],
    ['370370371#63', 'hung', '走完 Ba3，對手 Bxa3 就白吃你一隻象。', '白吃', '這裡有 Qd5+ 可以將軍，照引擎的線走，你會吃到一隻象，被吃掉一個兵，子力分多 2。'],
    ['374457241#7', 'hung', '走完 Nxf7，對手 Kxf7 就白吃你一隻馬。', '白吃', '走完 Nxf7，對手 Kxf7 就吃掉你一隻馬，你只換到一個兵。'],
    ['287694560#19', 'hung', '走完 Bxd5，對手 Qxd5 就白吃你一隻象。', '白吃', '走完 Bxd5，對手 Qxd5 就吃掉你一隻象，你只換到一個兵。'],
    ['397206895#30', 'king', '走完 Rh3，對手可以連續將軍，先 Qg4+，再 Qxe6+。', '將軍不是在換子', '引擎認為這步更好：Rh4。'],
    ['397206895#32', 'king', '走完 Re8，對手可以連續將軍，先 Qg4+，再 Qxe6+。', '將軍不是在換子', '引擎認為這步更好：Qf4。'],
    ['400290267#55', 'king', '走完 Qc3，對手可以連續將軍，先 Qe3+，再 Qxd2+。', '將軍不是在換子',
      '引擎認為這步更好：Rxd3。走 Qc3 的話，照引擎的線走到 Bxc4，你會少掉一個城堡和一個兵。'],
    ['880037935#22', 'opening', '第 11 步還在開局，這步和引擎的建議不同。引擎認為 Nxe4 更好。', '當場丟子要講', '走完 Nxd4，對手 Nxd6+ 就吃掉你一個皇后，你只換到一隻馬和一個兵。'],
    ['515203761#11', 'opening', '第 6 步還在開局，這步和引擎的建議不同。引擎認為 Qe2 更好。', '當場丟子要講', '走完 Bd2，對手 Bxb5 就白吃你一隻象。'],
    ['398132191#20', 'opening', '第 10 步還在開局，這步和引擎的建議不同。引擎認為 Qg6 更好。', '當場丟子要講', '走完 Qd4+，對手 Nxd4 就吃掉你一個皇后，你只換到一隻馬。'],
    ['375681377#19', 'opening', '第 10 步還在開局，這步和引擎的建議不同。引擎認為 Be3 更好。', '當場丟子要講', '走完 g3，對手 Bxg5 就白吃你一隻象。'],
    ['13088566681#19', 'king', '走完 c3，對手可以連續將軍，先 Nxd3+，再 Nxc1+。', '當場丟子要講', '走完 c3，對手 Nxd3+ 就白吃你一隻象。'],
    ['288857054#120', 'endgame', '場上除了國王和兵只剩 2 個子，已經是殘局。引擎認為 Kg6 更好。', '殘局', '引擎認為這步更好：Kg6。'],
  ] as const)('%s：檢查器抓得到，現在也講對了', (id, category, lie, what, text) => {
    const { one, analysis } = real(id)
    expect(check(one, analysis, { category, text: lie }).join()).toContain(what)
    expect(one.reason.text).toBe(text)
  })

  it.each([
    ['290928654#23', '走完 h4，對手 hxg5 就吃掉你一隻馬。'],
    ['400290267#17', '走完 Ng5，對手 Bxg5 就白吃你一隻馬。'],
    ['624365145#14', '走完 Qe6，對手 dxc4 就吃掉你一隻象。'],
  ])('%s：吃得回來但不划算，還是送子', (id, text) => {
    expect(real(id).one.reason).toEqual({ category: 'hung', text })
  })
})
