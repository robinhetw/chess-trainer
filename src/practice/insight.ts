import { Chess, type Color, type Square } from 'chess.js'
import { type LineFacts, type LineStep, VALUE, describeLine, exchange, netMaterial } from '../engine/lines'
import { PIECE, listPieces } from '../lib/explain'
import { mateIn } from '../engine/scoring'
import type { GameAnalysis, Score, Side } from '../types'
import type { Question } from './questions'

/** 一步棋的白話說明。沒有把握的不說，text 就是空的。 */
export interface Note {
  text: string
  /** 誰在攻擊誰 */
  arrows: { from: string; to: string }[]
}

/** 至少賺這麼多子力分才算攻擊得到 */
const REAL_GAIN = 2
const NAME: Record<string, string> = { ...PIECE, k: '王' }

const at = (square: string) => [square.charCodeAt(0) - 97, Number(square[1]) - 1]
const flip = (color: Color): Color => (color === 'w' ? 'b' : 'w')

/** 從 from 往 through 的方向，在 through 後面碰到的第一個子。不在同一條線上就沒有。 */
function behind(chess: Chess, from: string, through: string) {
  const [fx, fy] = at(from)
  const [tx, ty] = at(through)
  if (fx !== tx && fy !== ty && Math.abs(fx - tx) !== Math.abs(fy - ty)) return undefined
  const [dx, dy] = [Math.sign(tx - fx), Math.sign(ty - fy)]
  for (let x = tx + dx, y = ty + dy; x >= 0 && x < 8 && y >= 0 && y < 8; x += dx, y += dy) {
    const square = (String.fromCharCode(97 + x) + (y + 1)) as Square
    const piece = chess.get(square)
    if (piece) return { square, ...piece }
  }
  return undefined
}

/** square 在 a 和 b 之間的直線上。 */
function isBetween(square: string, a: string, b: string): boolean {
  const [[x, y], [ax, ay], [bx, by]] = [at(square), at(a), at(b)]
  const inside = (value: number, one: number, two: number) =>
    value >= Math.min(one, two) && value <= Math.max(one, two)
  return (
    square !== a && square !== b && (bx - ax) * (y - ay) === (by - ay) * (x - ax) &&
    inside(x, ax, bx) && inside(y, ay, by)
  )
}

/** 用 from 的子去吃 to，對手划算就吃回來，最後賺多少。不合法是 0。 */
function captureGain(chess: Chess, from: Square, to: Square): number {
  const [piece, target] = [chess.get(from), chess.get(to)]
  if (!piece || !target || target.type === 'k' || !chess.attackers(to, piece.color).includes(from)) return 0
  const board = new Chess(chess.fen())
  board.remove(from)
  board.put(piece, to)
  const [king] = board.findPiece({ type: 'k', color: piece.color })
  if (board.isAttacked(king, flip(piece.color))) return 0
  return VALUE[target.type] - exchange(board, to, flip(piece.color))
}

interface Threat {
  from: Square
  to: Square
  target: string
}

/** color 這方現在吃得到、而且划算的子，加上正在將軍的。兵不算。 */
function threats(chess: Chess, color: Color): Threat[] {
  return chess
    .board()
    .flat()
    .flatMap((piece) => {
      if (!piece || piece.color === color || piece.type === 'p') return []
      const { square: to, type: target } = piece
      return chess
        .attackers(to, color)
        .filter((from) => target === 'k' || captureGain(chess, from, to) >= REAL_GAIN)
        .map((from) => ({ from, to, target }))
    })
}

/** 被攻擊的子後面，同一條線上還有一個也吃得到的：前面的一讓開就輪到它。 */
function skewered(chess: Chess, { from, to, target }: Threat) {
  if (!'brq'.includes(chess.get(from)!.type)) return undefined
  const next = behind(chess, from, to)
  if (!next || next.color === chess.get(from)!.color || next.type === 'k' || next.type === 'p') return undefined
  if (target !== 'k' && VALUE[target] <= VALUE[next.type]) return undefined
  const open = without(chess, to)
  // 王不能拿掉再算划不划算，所以只看後面的子是不是比較值錢
  const gain = open ? captureGain(open, from, next.square) : 0
  return gain >= REAL_GAIN || (target === 'k' && VALUE[next.type] - VALUE[chess.get(from)!.type] >= REAL_GAIN)
    ? next
    : undefined
}

function without(chess: Chess, square: Square): Chess | null {
  if (chess.get(square)?.type === 'k') return null
  const board = new Chess(chess.fen())
  board.remove(square)
  return board
}

/** 剛走到 from 的子，把對手哪個子釘在更重要的子前面。 */
function pinned(chess: Chess, from: Square) {
  const { type, color } = chess.get(from)!
  if (!'brq'.includes(type)) return undefined
  for (const piece of chess.board().flat()) {
    if (!piece || piece.color === color || piece.type === 'k' || piece.type === 'p') continue
    if (!chess.attackers(piece.square, color).includes(from)) continue
    // 被釘的子可以直接把攻擊的吃掉，就不算
    if (chess.attackers(from, flip(color)).includes(piece.square)) continue
    const next = behind(chess, from, piece.square)
    if (!next || next.color === color) continue
    if (next.type === 'k') return { piece, next }
    const open = VALUE[next.type] > VALUE[piece.type] ? without(chess, piece.square) : null
    if (open && captureGain(open, from, next.square) >= REAL_GAIN) return { piece, next }
  }
  return undefined
}

/** 例如「王和城堡」「兩隻馬」 */
const names = (types: string[]) =>
  [...new Set(types)]
    .map((type) => {
      const same = types.filter((one) => one === type)
      return same.length > 1 ? listPieces(same) : NAME[type]
    })
    .join('、')
    .replace(/、([^、]*)$/, '和$1')

/** 說明 step 這步在做什麼。fenBefore 是走之前的局面，previous 是前一步。 */
export function describeStep(fenBefore: string, step: LineStep, previous?: LineStep): Note {
  const [from, to] = [step.uci.slice(0, 2) as Square, step.uci.slice(2, 4) as Square]
  const [old, now] = [new Chess(fenBefore), new Chess(step.fen)]
  const { type, color } = old.get(from)!
  const enemy = flip(color)
  const parts: string[] = []
  const arrows: Note['arrows'] = []

  if (step.captured) {
    const isBack = previous?.captured && previous.uci.slice(2, 4) === to
    parts.push(isBack ? `用${NAME[type]}吃回來` : `用${NAME[type]}吃掉${NAME[step.captured]}`)
  }
  if (step.promoted) parts.push(`兵升變成${NAME[step.uci[4]]}`)
  if (step.mate) return { text: `${[...parts, '將殺'].join('，')}。`, arrows }
  if (step.over) return { text: `${[...parts, '和棋'].join('，')}。`, arrows }

  const before = threats(old, color)
  const isNew = (threat: Threat) =>
    !before.some((one) => one.to === threat.to && (one.from === threat.from || (threat.from === to && one.from === from)))
  const fresh = threats(now, color).filter(isNew)
  const opened = fresh.filter((one) => one.from !== to && isBetween(from, one.from, one.to))
  // 剛走過去的子自己會被白吃，就不說它在攻擊什麼；將軍時對手要先處理，照說
  const isSafe = exchange(now, to, enemy) < REAL_GAIN
  const pin = isSafe ? pinned(now, to) : undefined
  const hits = fresh.filter((one) => one.from === to && (isSafe || step.check))
  // 只攻擊一個、又正好牽制住它，講牽制就好
  const direct = hits.length === 1 && hits[0].to === pin?.piece.square ? [] : hits
  const add = (list: Threat[]) => list.forEach((one) => arrows.push({ from: one.from, to: one.to }))
  const tail = (list: Threat[]) => {
    if (list.length !== 1) return ''
    const next = skewered(now, list[0])
    if (!next) return ''
    arrows.push({ from: list[0].to, to: next.square })
    return `，${NAME[list[0].target]}後面還有${NAME[next.type]}`
  }

  for (const slider of new Set(opened.map((one) => one.from))) {
    const list = opened.filter((one) => one.from === slider)
    add(list)
    const verb = list.some((one) => one.target === 'k') ? '將軍' : '攻擊'
    const others = list.filter((one) => one.target !== 'k').map((one) => one.target)
    const what = verb === '將軍' ? `將軍${others.length ? `，也攻擊${names(others)}` : ''}` : `攻擊${names(others)}`
    parts.push(`${NAME[type]}一讓開，後面的${NAME[now.get(slider)!.type]}就${what}${tail(list)}（閃擊）`)
  }

  if (direct.length > 1) {
    add(direct)
    parts.push(`${NAME[now.get(to)!.type]}同時攻擊${names(direct.map((one) => one.target))}（一次攻擊${direct.length === 2 ? '兩' : '多'}個子）`)
  } else if (direct.length) {
    add(direct)
    const [{ target }] = direct
    parts.push(`${target === 'k' ? '將軍' : `攻擊${NAME[target]}`}${tail(direct)}`)
  }
  if (step.check && !fresh.some((one) => one.target === 'k')) parts.push('將軍')

  if (pin && !direct.some((one) => one.to === pin.piece.square)) {
    arrows.push({ from: to, to: pin.piece.square }, { from: pin.piece.square, to: pin.next.square })
    parts.push(
      pin.next.type === 'k'
        ? `牽制${NAME[pin.piece.type]}，它後面是王，不能離開這條線`
        : `牽制${NAME[pin.piece.type]}，它一走開，後面的${NAME[pin.next.type]}就會被吃`,
    )
  }

  if (!parts.length) {
    if (/^O-O/.test(step.san)) parts.push('王車易位')
    else if (type !== 'k' && type !== 'p' && !old.isCheck() && exchange(old, from, enemy) >= REAL_GAIN && isSafe) {
      parts.push(`${NAME[type]}被攻擊，先移開`)
    }
  }
  return { text: parts.length ? `${parts.join('，')}。` : '', arrows }
}

export interface Line {
  steps: LineStep[]
  notes: Note[]
  /** 走完 steps 的吃子結果。說不準是 null */
  material: LineFacts['material']
}

const SHORT = { min: 3, max: 5 }
/** 說不準換子結果時，最多演這麼多步 */
const UNSURE_STEPS = 7

/** 一種走法的後續，停在換完子的地方。 */
export function buildLine(fen: string, moves: string[]): Line {
  let facts = describeLine(fen, moves, SHORT)
  // 換子換很久的，整條線都看過再下結論
  if (!facts.material) facts = describeLine(fen, moves, { min: SHORT.min, max: facts.steps.length })
  const all = [...facts.shown, ...facts.rest]
  const steps = facts.material ? all : all.slice(0, UNSURE_STEPS)
  return { steps, notes: notesOf(fen, steps), material: facts.material }
}

export const notesOf = (fen: string, steps: LineStep[]): Note[] =>
  steps.map((step, i) => describeStep(i ? steps[i - 1].fen : fen, step, steps[i - 1]))

/** 最佳手和它的後續。以前沒存就是空的。 */
export function bestMoves(question: Question, analyses: GameAnalysis[]): string[] {
  for (const one of question.occurrences) {
    const marks = analyses.find((row) => row.gameUrl === one.gameUrl)?.marks
    const line = marks?.find((mark) => mark.ply === one.ply)?.bestPv
    if (line?.[0] === question.main.best) return line
  }
  return []
}

/** 走完之後的結果，從 side 的角度。 */
export function describeResult({ steps, material }: Line): string {
  const last = steps.at(-1)
  if (last?.mate) return `走到 ${last.san} 將殺。`
  if (last?.over) return `走到 ${last.san} 和棋。`
  if (!material) return '後面還在換子，算不準賺賠。'
  const { gained, lost, promoted } = material
  const net = netMaterial(material)
  const parts = [
    ...(gained.length ? [`吃到${listPieces(gained)}`] : []),
    ...(lost.length ? [`被吃掉${listPieces(lost)}`] : []),
    ...(promoted.length ? ['對手的兵升變'] : []),
  ]
  const total = net ? `子力分${net > 0 ? '多' : '少'} ${Math.abs(net)}` : '子力分不變'
  return `${[...parts, total].join('，')}（走到 ${last!.san}）。`
}

/** 兩種走法差在哪裡。看得出來才說。 */
export function describeGap(best: Line, other: Line, scores: { best: Score; other: Score }, side: Side): string {
  if (mateIn(scores.best, side) !== null || mateIn(scores.other, side) !== null) return ''
  if (!best.material || !other.material || best.steps.at(-1)?.over || other.steps.at(-1)?.over) return ''
  const gap = netMaterial(best.material) - netMaterial(other.material)
  const change = `引擎評分差了 ${(Math.abs(scores.best.value - scores.other.value) / 100).toFixed(1)} 分`
  const [good, bad] = [best.steps[0].san, other.steps[0].san]
  if (gap === 0) return `這題沒有馬上賺到子：照這兩條線走，子力分一樣，但${change}，差在局面。`
  if (gap < 0) return `照這兩條線走，${bad} 的子力分反而多 ${-gap}，但${change}，局面比較差。`
  return `照這兩條線走，${good} 的子力分多 ${gap}，${change}。`
}
