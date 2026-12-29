import { Chess, type Square } from 'chess.js'
import type { MoveMark, Score } from '../types'

/**
 * 測試用：拿說明文字反過來對照棋盤和分數。
 * 故意不用 explain.ts、lines.ts、scoring.ts 的任何東西，自己讀中文、自己重走一遍，兩邊寫錯同一個地方的機會才小。
 * 每一句都要符合下面認得的句型，順序也要對，多一句少一句都算錯。
 */
export interface ClaimInput {
  fenBefore: string
  /** 畫面上主要顯示的兩條線，SAN。punish 的第一步是實際走的那步 */
  punish: string[]
  best: string[]
  /** 接在後面、要多走幾步才看得到結果的部分，沒有就是空的 */
  punishRest: string[]
  bestRest: string[]
  /** 引擎給的完整分析線，UCI，punish 一樣從實際那步開始 */
  punishPv: string[]
  bestPv: string[]
  mark: MoveMark
  text: string
}

export interface ClaimReport {
  /** 檢查了哪些說法 */
  checked: string[]
  problems: string[]
}

const PIECES: Record<string, string> = { 兵: 'p', 馬: 'n', 象: 'b', 城堡: 'r', 皇后: 'q' }
const COUNTERS: Record<string, string> = { 兵: '個', 馬: '隻', 象: '隻', 城堡: '個', 皇后: '個' }
const NUMBERS = ['', '一', '兩', '三', '四', '五', '六', '七', '八']
const WORTH: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

const SAN = '([KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|O-O(?:-O)?[+#]?)'
const PIECE = '[一兩三四五六七八][個隻](?:兵|馬|象|城堡|皇后)'
const LIST = `(${PIECE}(?:[、和]${PIECE})*)`
const SITUATION = '(局面差不多|(?:你|對手)(?:稍微好一點|明顯比較好|大幅領先|有殺棋))'
const VALUE = '(被 \\d+ 步殺|\\d+ 步殺|[+\\-]?\\d+\\.\\d)'
const CHANGE = `（引擎評分從 ${VALUE} ?掉到 ?${VALUE}）`
const form = (source: string) => new RegExp(`^${source}$`)

const FORMS = {
  stalemate: form(`你本來大幅領先，走完 ${SAN}，對手沒被將軍，可是一步都不能走，直接變成逼和`),
  stalemateEnd: form('贏棋變和棋'),
  draw: form(`走完 ${SAN} 就和棋了，走之前是${SITUATION}`),
  missedMateInOne: form(`這裡走 ${SAN} 就直接將殺，${SAN} 錯過了`),
  missedMate: form(`這裡你有 (\\d) 步殺，從 ${SAN} 開始`),
  missedMateEnd: form(`走 ${SAN} 就沒有殺棋了`),
  matedInOne: form(`走完 ${SAN}，對手下一步 ${SAN} 就將殺`),
  matedInTwo: form(`走完 ${SAN}，對手兩步就能將殺，從 ${SAN} 開始`),
  changed: form(`走之前${SITUATION}，走完 ${SAN} 變成${SITUATION}${CHANGE}`),
  sameEven: form(`走之前和走之後局面都差不多，不過 ${SAN} 讓局面差了一點${CHANGE}`),
  sameAhead: form(`走之前和走之後都是${SITUATION}，只是 ${SAN} 讓優勢變小${CHANGE}`),
  sameBehind: form(`走之前和走之後都是${SITUATION}，${SAN} 又讓差距變大${CHANGE}`),
  vague: form(`對手最強的回應是 ${SAN}，可以點下面的著法一步步看`),
  reply: form(`對手會走 ${SAN}`),
  result: form(`照這條線走(?:到 ${SAN})?，(.+)`),
  scoreDropsMore: form('引擎評分掉得比子力分還多'),
  anyway: form(`不過就算走最佳手，照引擎的線走(?:到 ${SAN})?，也會少掉子`),
  better: form(`比較好的是 ${SAN}（(?:引擎評分 )?${VALUE}）(?:，照引擎的線走(?:到 ${SAN})?，(.+))?`),
}
type Kind = keyof typeof FORMS

const RESULTS = {
  up: form(`你會吃到${LIST}(（包括這步吃的）)?(?:，也會被吃掉${LIST})?，子力分多 (\\d+)，但引擎評分還是掉了`),
  even: form(`你會吃到${LIST}(（包括這步吃的）)?，也會被吃掉${LIST}，子力分沒有變，但引擎評分掉了`),
  // 對手升變、少掉的、吃到的、子力差。後三個不一定都有
  down: form(
    `(?:對手的兵會升變成(皇后|城堡|象|馬)，?)?(?:你會少掉${LIST})?(?:，?你?只吃到${LIST}(（包括這步吃的）)?)?(?:，子力分少 (\\d+))?`,
  ),
  bestTrade: form(`你會吃到${LIST}，也會被吃掉${LIST}，子力分多 (\\d+)`),
  bestGain: form(`可以吃到${LIST}`),
}

type Balance = Record<string, number>

/** 「兩隻馬和一個兵」→ { n: 2, p: 1 }。量詞用錯、同一種子講兩次都算讀不懂，回傳 null。 */
function parsePieces(text: string | undefined): Balance | null {
  const balance: Balance = {}
  for (const part of text ? text.split(/[、和]/) : []) {
    const name = part.slice(2)
    if (COUNTERS[name] !== part[1] || balance[PIECES[name]]) return null
    balance[PIECES[name]] = NUMBERS.indexOf(part[0])
  }
  return balance
}

/** 盤面上每種子「自己的減對手的」。直接數棋盤，不管是怎麼吃的，升變也自然算對。 */
function count(chess: Chess, me: string): Balance {
  const balance: Balance = {}
  for (const square of chess.board().flat()) {
    if (square) balance[square.type] = (balance[square.type] ?? 0) + (square.color === me ? 1 : -1)
  }
  return balance
}
const minus = (a: Balance, b: Balance): Balance =>
  Object.fromEntries(['p', 'n', 'b', 'r', 'q'].map((p) => [p, (a[p] ?? 0) - (b[p] ?? 0)]))
const worth = (balance: Balance) =>
  Object.entries(balance).reduce((sum, [piece, n]) => sum + n * WORTH[piece], 0)
const same = (a: Balance, b: Balance) => Object.values(minus(a, b)).every((n) => n === 0)

interface Position {
  /** 走第一步的是哪一方 */
  me: string
  chess: Chess
  san: string
  balance: Balance
  net: number
  /** 這步有吃子或升變 */
  swaps: boolean
  captured: string | undefined
}

/** 走完整條引擎線，記下每一步之後的局面和子力變化。 */
function walk(fen: string, pv: string[]): Position[] {
  const chess = new Chess(fen)
  const me = chess.turn()
  const start = count(chess, me)
  return pv.map((uci) => {
    const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    const balance = minus(count(chess, me), start)
    return {
      me,
      chess: new Chess(chess.fen()),
      san: move.san,
      balance,
      net: worth(balance),
      swaps: !!move.captured || !!move.promotion,
      captured: move.captured,
    }
  })
}

/** 換子告一段落的地方：下一步沒有吃子；線在這裡結束的話，對方也不能馬上吃回來。 */
function isPause(line: Position[], i: number): boolean {
  if (i < line.length - 1) return !line[i + 1].swaps
  const square = line[i].san.replace(/=.|[+#]/g, '').slice(-2)
  return !line[i].swaps || !line[i].chess.moves({ verbose: true }).some((move) => move.to === square)
}

const POINTS: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

/** 輪到走的那方在這一格開始吃、雙方輪流吃回來，最多賺幾分。不吃是 0。故意不用 lines.ts 的算法。 */
export function swapOff(fen: string, square: string): number {
  const chess = new Chess(fen)
  const gains = chess
    .attackers(square as Square, chess.turn())
    .flatMap((from) => chess.moves({ square: from, verbose: true }))
    .filter((move) => move.to === square && move.captured && (!move.promotion || move.promotion === 'q'))
    .map((move) => POINTS[move.captured!] + (move.promotion ? 8 : 0) - swapOff(move.after, square))
  return Math.max(0, ...gains)
}

/** 換一方走。正在被將軍時不能換，回傳 null。 */
function passTurn(fen: string): string | null {
  if (new Chess(fen).isCheck()) return null
  const parts = fen.split(' ')
  parts[1] = parts[1] === 'w' ? 'b' : 'w'
  parts[3] = '-'
  return parts.join(' ')
}

/** 算過的局面記起來，同一條線會問好幾次 */
const tails = new Map<string, [now: number, next: number]>()

function targets(fen: string | null): number[] {
  if (!fen) return []
  const chess = new Chess(fen)
  const enemies = chess.board().flat().filter((piece) => piece && piece.color !== chess.turn())
  return enemies.map((piece) => swapOff(fen, piece!.square)).sort((a, b) => b - a)
}

/**
 * 線斷掉的地方，淨分還可能變成多少。輪到走的那方可以馬上吃一個；
 * 另一方同時盯著兩個子時，對手只救得了一個，另一個照樣會被吃。
 */
export function tailRange(fen: string, me: string, net: number): { low: number; high: number } {
  let known = tails.get(fen)
  if (!known) {
    known = new Chess(fen).isGameOver() ? [0, 0] : [targets(fen)[0] ?? 0, targets(passTurn(fen))[1] ?? 0]
    tails.set(fen, known)
  }
  const [now, next] = known
  return fen.split(' ')[1] === me ? { low: net - next, high: net + now } : { low: net - now, high: net + next }
}

/** 結論下在第 length 步之後站不站得住：那裡要安靜，後面也不能推翻。 */
function stands(line: Position[], length: number): boolean {
  const at = line[length - 1]
  if (at.chess.isGameOver()) return true
  if (at.chess.isCheck() || line.length - length < 2 || line[length].swaps) return false
  const agrees = (net: number) =>
    Math.sign(net) === Math.sign(at.net) && (at.net < 0 ? net - at.net <= 1 : at.net - net <= 1)
  return line.every((later, i) => {
    if (i < length) return true
    if (i < line.length - 1) return !isPause(line, i) || agrees(later.net)
    // 最後一步：接下來不管誰先吃，都還說得通
    const { low, high } = tailRange(later.chess.fen(), later.me, later.net)
    return at.net === 0 ? low >= -1 && high <= 1 : agrees(at.net < 0 ? high : low)
  })
}

/** 說到一半剛好換掉同樣的子也可以，只要換完結果一樣、而且站得住。 */
function standsAfterTrade(line: Position[], end: number): boolean {
  return [0, 1, 2, 3, 4, 5].some(
    (more) =>
      end + more <= line.length &&
      same(line[end + more - 1].balance, line[end - 1].balance) &&
      stands(line, end + more),
  )
}

function own(score: Score, side: MoveMark['side']): number {
  return side === 'white' ? score.value : -score.value
}

function situation(score: Score, side: MoveMark['side']): string {
  const value = own(score, side)
  if (score.type === 'mate') return value > 0 ? '你有殺棋' : '對手有殺棋'
  const size = Math.abs(value)
  if (size < 70) return '局面差不多'
  return `${value > 0 ? '你' : '對手'}${size < 200 ? '稍微好一點' : size < 500 ? '明顯比較好' : '大幅領先'}`
}

function scoreText(score: Score, side: MoveMark['side']): string {
  const value = own(score, side)
  if (score.type === 'mate') return value > 0 ? `${value} 步殺` : `被 ${-value} 步殺`
  const shown = (value / 100).toFixed(1)
  return Number(shown) === 0 ? '0.0' : Number(shown) > 0 ? `+${shown}` : shown
}

export function checkClaims(input: ClaimInput): ClaimReport {
  const { fenBefore, punish, best, punishRest, bestRest, mark, text } = input
  const { side, tags, before, after } = mark
  const checked: string[] = []
  const problems: string[] = []
  const claim = (name: string, ok: boolean, detail = text) => {
    checked.push(name)
    if (!ok) problems.push(`${name}：${detail}`)
  }

  const punishLine = walk(fenBefore, input.punishPv)
  const bestLine = walk(fenBefore, input.bestPv)
  const isPrefix = (sans: string[], line: Position[]) => sans.every((san, i) => san === line[i]?.san)
  claim('畫面上的線就是引擎的線', isPrefix([...punish, ...punishRest], punishLine) && isPrefix([...best, ...bestRest], bestLine))

  // 先把每一句認出來
  claim('句尾有句號', text.endsWith('。'))
  const sentences = text.split('。').slice(0, -1)
  const found = sentences.map((sentence) => {
    for (const [kind, pattern] of Object.entries(FORMS)) {
      const groups = pattern.exec(sentence)
      if (groups) return { kind: kind as Kind, groups: groups.slice(1) }
    }
    return null
  })
  claim('每一句都認得', found.every(Boolean), sentences.filter((_, i) => !found[i]).join('。'))
  if (!found.every((item) => item !== null)) return { checked, problems }
  claim('中文之間沒有多餘空格', !/[\u4e00-\u9fff] +[\u4e00-\u9fff]| {2}/.test(text))
  const get = (kind: Kind) => found.find((item) => item.kind === kind)?.groups

  // 該有的句子都要有，不該有的不能多，順序也要對
  const mated = after.score.type === 'mate' && own(after.score, side) < 0
  const opening: Kind[] = []
  if (tags.includes('STALEMATE_THROW')) opening.push('stalemate', 'stalemateEnd')
  else if (after.end === 'draw') opening.push('draw')
  if (tags.includes('MISSED_MATE')) {
    if (own(before, side) === 1) opening.push('missedMateInOne')
    else opening.push('missedMate', 'missedMateEnd')
  }
  if (tags.includes('ALLOWED_MATE')) opening.push(own(after.score, side) === -1 ? 'matedInOne' : 'matedInTwo')
  if (!opening.length) {
    const from = situation(before, side)
    opening.push(
      from !== situation(after.score, side)
        ? 'changed'
        : from === '局面差不多'
          ? 'sameEven'
          : own(after.score, side) > 0
            ? 'sameAhead'
            : 'sameBehind',
    )
  }
  const expected: Kind[] = [...opening]
  if (!tags.length && !mated && punish.length > 1) {
    if (get('vague')) expected.push('vague')
    else {
      expected.push('reply', 'result')
      if (get('scoreDropsMore')) expected.push('scoreDropsMore')
      if (get('anyway')) expected.push('anyway')
    }
  }
  if (!tags.includes('MISSED_MATE')) expected.push('better')
  claim('句子不多不少、順序對', found.map((item) => item.kind).join() === expected.join())

  // 開頭：走的是哪一步、局面和分數
  const played = punish[0]
  const scores = (from: string, to: string) =>
    claim('分數', from === scoreText(before, side) && to === scoreText(after.score, side))
  let groups = get('changed')
  if (groups) {
    const [from, san, to, a, b] = groups
    claim('走之前的局面', from === situation(before, side))
    claim('走完的局面', to === situation(after.score, side))
    claim('實際走的著法', san === played)
    scores(a, b)
  }
  groups = get('sameEven')
  if (groups) {
    claim('實際走的著法', groups[0] === played)
    scores(groups[1], groups[2])
  }
  groups = get('sameAhead') ?? get('sameBehind')
  if (groups) {
    claim('前後一樣的局面', groups[0] === situation(before, side) && groups[0] === situation(after.score, side))
    claim('實際走的著法', groups[1] === played)
    scores(groups[2], groups[3])
  }

  // 殺棋和終局
  const ends = (line: Position[], plies: number) => line[plies - 1]?.chess.isCheckmate() === true
  groups = get('stalemate')
  if (groups) {
    claim('逼和', groups[0] === played && punishLine[0].chess.isStalemate())
    claim('本來大幅領先', own(before, side) >= 500 || (before.type === 'mate' && own(before, side) > 0))
  }
  groups = get('draw')
  if (groups) claim('和棋', groups[0] === played && groups[1] === situation(before, side) && after.end === 'draw')
  groups = get('missedMateInOne')
  if (groups) claim('漏掉一步殺', groups[0] === best[0] && groups[1] === played && ends(bestLine, 1))
  groups = get('missedMate')
  if (groups) {
    const moves = Number(groups[0])
    claim('漏掉幾步殺', moves === own(before, side) && groups[1] === best[0] && ends(bestLine, moves * 2 - 1))
    claim('實際走的著法', get('missedMateEnd')?.[0] === played)
  }
  groups = get('matedInOne')
  if (groups) claim('一步被殺', groups[0] === played && groups[1] === punish[1] && ends(punishLine, 2))
  groups = get('matedInTwo')
  if (groups) claim('兩步被殺', groups[0] === played && groups[1] === punish[1] && ends(punishLine, 4))

  /** 「走到 X」要剛好是畫面上那條線的最後一步，沒有多走的就不能寫。 */
  const reaches = (name: string, san: string | undefined, rest: string[]) =>
    claim(`${name}走到哪一步`, san === rest.at(-1))

  // 對手的懲罰
  const punishEnd = punish.length + punishRest.length
  groups = get('vague')
  if (groups) {
    claim('對手的回應', groups[0] === punish[1])
    // 從對手的第 2 步之後，每個換完子的地方都少 2 分以上，就不能只說「自己看」
    const pauses = punishLine.filter((_, i) => i >= 4 && isPause(punishLine, i))
    const clear =
      punishLine.length >= 7 &&
      [5, 4, 3].some((n) => punishLine[n - 1].net <= -2 && stands(punishLine, n)) &&
      pauses.every((at) => at.net <= -2)
    claim('明顯丟子時不能含糊帶過', !clear)
  }
  groups = get('reply')
  if (groups) claim('對手的回應', groups[0] === punish[1])
  groups = get('result')
  if (groups) {
    const [reached, result] = groups
    reaches('懲罰線', reached, punishRest)
    checkResult(result, punishLine, punishEnd, '懲罰線')
  }
  const loss = punishLine[punishEnd - 1]?.net ?? 0
  if (get('scoreDropsMore')) claim('引擎評分掉得比子力分多', loss < 0 && mark.drop > -100 * loss)
  groups = get('anyway')
  if (groups) {
    reaches('最佳手的線', groups[0], bestRest)
    const end = best.length + bestRest.length
    claim('最佳手也會少子', loss < 0 && bestLine[end - 1].net <= loss && standsAfterTrade(bestLine, end))
  }

  // 最佳手
  groups = get('better')
  if (groups) {
    const [san, value, reached, result] = groups
    claim('最佳手', san === best[0])
    claim('最佳手的分數', value === scoreText(before, side))
    claim('分數的單位', text.includes(`（引擎評分 ${value}）`) === (before.type === 'cp'))
    if (result) {
      reaches('最佳手的線', reached, bestRest)
      checkResult(result, bestLine, best.length + bestRest.length, '最佳手的線')
    }
  }
  return { checked, problems }

  /** 吃子結果的說法，對照第 end 步之後的棋盤。 */
  function checkResult(result: string, line: Position[], end: number, name: string) {
    const at = line[end - 1]
    const detail = `線上是 ${JSON.stringify(at.balance)}，淨 ${at.net}：${result}`
    const is = name === '懲罰線' ? (['up', 'even', 'down'] as const) : (['bestTrade', 'bestGain'] as const)
    const kind = is.find((key) => RESULTS[key].test(result))
    claim(`${name}的說法認得`, kind !== undefined, detail)
    if (!kind) return
    const parts = RESULTS[kind].exec(result)!.slice(1)
    let gained: string | undefined
    let lost: string | undefined
    let including: string | undefined
    let points: string | undefined
    let promoted: string | undefined
    if (kind === 'up') [gained, including, lost, points] = parts
    else if (kind === 'even') [gained, including, lost] = parts
    else if (kind === 'down') [promoted, lost, gained, including, points] = parts
    else if (kind === 'bestTrade') [gained, lost, points] = parts
    else [gained] = parts

    const [took, gave] = [parsePieces(gained), parsePieces(lost)]
    claim(`${name}的子讀得懂`, took !== null && gave !== null, detail)
    if (!took || !gave) return
    const told = minus(took, gave)
    if (promoted) {
      // 對手多一個升變的子、少一個兵
      told[PIECES[promoted]] -= 1
      told.p += 1
      claim('升變', line.slice(0, end).some((step, i) => i % 2 === 1 && step.san.includes('=')), detail)
    }
    claim(`${name}的吃子`, same(told, at.balance), detail)
    if (points) claim(`${name}的子力差`, Number(points) === Math.abs(at.net), detail)
    const complicated = !!promoted || (!!lost && !!gained)
    if (kind === 'down') claim('有得有失時要講子力差', complicated === !!points, detail)
    const sign = kind === 'down' ? -1 : kind === 'even' ? 0 : 1
    claim(`${name}是賺是賠`, Math.sign(at.net) === sign, detail)
    if (name === '懲罰線') {
      const captured = line[0].captured
      const included = captured !== undefined && (took[captured] ?? 0) > 0
      claim('這步吃到的子', !!including === included, detail)
    }
    claim(`${name}的結論站得住`, standsAfterTrade(line, end), detail)
  }
}
