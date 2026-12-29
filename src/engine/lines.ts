import { Chess } from 'chess.js'
import type { MaterialSwing, Side } from '../types'

export interface LineStep {
  uci: string
  san: string
  /** 走完這步的局面 */
  fen: string
  side: Side
  captured: string | null
  promoted: boolean
  check: boolean
  mate: boolean
  over: boolean
}

/** 把 UCI 著法一步步走出來，遇到不合法的就停在那裡。 */
export function playLine(fen: string, moves: string[]): LineStep[] {
  const chess = new Chess(fen)
  const steps: LineStep[] = []
  for (const uci of moves) {
    try {
      const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
      steps.push({
        uci,
        san: move.san,
        fen: chess.fen(),
        side: move.color === 'w' ? 'white' : 'black',
        captured: move.captured ?? null,
        promoted: move.isPromotion(),
        check: chess.isCheck(),
        mate: chess.isCheckmate(),
        over: chess.isGameOver(),
      })
    } catch {
      break
    }
  }
  return steps
}

export interface LineFacts {
  /** 主要顯示的那幾步 */
  shown: LineStep[]
  /** 吃子的結果要再往下走幾步才定下來時，接在 shown 後面的那幾步；不需要就是空的 */
  rest: LineStep[]
  /** 走完 shown 加 rest 的吃子結果，從走第一步那方的角度。說不準時是 null */
  material: MaterialSwing | null
}

/** 後面幾個半回合都沒有吃子，才算安靜 */
const QUIET_PLIES = 3
/** 最多往顯示範圍後面再找幾步 */
const LOOKAHEAD_PLIES = 5
/** 結論之後至少還要看得到這麼多步 */
const MIN_KNOWN_PLIES = 2
/** 後面還在換子時，至少差這麼多才算明顯丟子 */
const CLEAR_LOSS = 2

export const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 }

/** 子力分，兵 1、馬和象 3、城堡 5、皇后 9。升變的兵多算它變成的子。 */
export function netMaterial({ gained, lost, promoted }: MaterialSwing): number {
  const sum = (pieces: string[]) => pieces.reduce((total, piece) => total + VALUE[piece], 0)
  return sum(gained) - sum(lost) - sum(promoted) + promoted.length
}

/**
 * 決定一條線要顯示到哪裡，並算出吃子結果。結論要同時符合：
 * - 下在局面安靜的地方：不是正在將軍，後面幾步也沒有要吃子。
 * - 分析線剩下的部分沒有推翻它。說打平的，後面就不能又少子。
 * 一直在換子、找不到安靜的地方時，只有「明顯丟子，而且到最後都沒有拿回來」才下結論。
 * 先看顯示範圍的最後一步，不行就沿著分析線往後找，再不行往回找；都找不到就不下結論。
 */
export function describeLine(
  fen: string,
  moves: string[],
  { min, max }: { min: number; max: number },
): LineFacts {
  const steps = playLine(fen, moves)
  const limit = Math.min(max, steps.length)
  const nets = runningNets(steps)
  const end = Math.min(steps.length, limit + LOOKAHEAD_PLIES)
  const forward = range(Math.max(1, limit), end)
  const back = range(Math.max(1, min), limit - 1).reverse()

  const settled =
    forward.find((count) => isQuiet(steps, count, QUIET_PLIES) && holds(steps, nets, count)) ??
    // 分析線太短時，往回找一個之後都沒有再吃子的地方
    back.find((count) => isQuiet(steps, count, steps.length)) ??
    [...forward, ...back].find(
      (count) =>
        nets[count - 1] <= -CLEAR_LOSS && isQuiet(steps, count, 1) && holds(steps, nets, count),
    )
  const material = settled === undefined ? null : countMaterial(steps.slice(0, settled))
  if (settled === undefined || !material) {
    return { shown: steps.slice(0, limit), rest: [], material: null }
  }
  const shown = steps.slice(0, Math.min(settled, limit))
  // 後面幾步沒有改變結果，就不用多提
  const same = JSON.stringify(material) === JSON.stringify(countMaterial(shown))
  return { shown, rest: same ? [] : steps.slice(shown.length, settled), material }
}

function range(from: number, to: number): number[] {
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)
}

/** 走完第 count 步之後，接下來 plies 步都沒有吃子或升變。 */
function isQuiet(steps: LineStep[], count: number, plies: number): boolean {
  const last = steps[count - 1]
  if (last.over) return true
  if (last.check) return false
  const next = steps.slice(count, count + plies)
  if (next.some(changesMaterial)) return false
  return steps.length - count >= MIN_KNOWN_PLIES || next.at(-1)?.over === true
}

function changesMaterial(step: LineStep): boolean {
  return step.captured !== null || step.promoted
}

/**
 * 分析線後面沒有推翻第 count 步的結論：虧的一直虧、賺的一直賺，最多差一個兵；打平的一直打平。
 * 換子換到一半的地方不算數。線斷在換子途中時，馬上吃回來之後說得通也可以。
 */
function holds(steps: LineStep[], nets: number[], count: number): boolean {
  const net = nets[count - 1]
  const agrees = (later: number) => {
    if (net === 0) return later === 0
    return net < 0 ? later < 0 && later <= net + 1 : later > 0 && later >= net - 1
  }
  return range(count + 1, steps.length).every((at) => {
    const next = steps[at]
    if (next) return changesMaterial(next) || agrees(nets[at - 1])
    return agrees(nets[at - 1]) || agrees(nets[at - 1] + recapture(steps[at - 1], steps[0].side))
  })
}

/** 最後一步吃了子、又馬上會被吃回來時，吃回來會讓子力分變多少（從 me 的角度）。 */
function recapture(step: LineStep, me: Side): number {
  const square = step.uci.slice(2, 4)
  const back = step.captured
    ? new Chess(step.fen).moves({ verbose: true }).find((move) => move.to === square)
    : undefined
  if (!back?.captured) return 0
  return step.side === me ? -VALUE[back.captured] : VALUE[back.captured]
}

/** 每走一步之後的子力分變化，從走第一步那方的角度。 */
function runningNets(steps: LineStep[]): number[] {
  let net = 0
  return steps.map((step) => {
    const sign = step.side === steps[0].side ? 1 : -1
    if (step.captured) net += sign * VALUE[step.captured]
    if (step.promoted) net += sign * (VALUE[step.uci[4]] - 1)
    return net
  })
}

/**
 * 從走第一步那一方的角度算。升變出來的子被吃掉，等於只丟了那個兵。
 * 自己有升變的子留在場上時，「吃到什麼」說明不了結果，回傳 null。
 */
function countMaterial(steps: LineStep[]): MaterialSwing | null {
  const gained: string[] = []
  const lost: string[] = []
  /** 升變出來、還在場上的子：格子 → 哪一方的什麼子 */
  const queens = new Map<string, { mine: boolean; piece: string }>()
  for (const { side, captured, uci, promoted } of steps) {
    const from = uci.slice(0, 2)
    const to = uci.slice(2, 4)
    const isMine = side === steps[0].side
    if (captured) {
      const piece = queens.delete(to) ? 'p' : captured
      // 同樣的子互換掉就抵銷，不用提
      const [own, other] = isMine ? [gained, lost] : [lost, gained]
      const pair = other.indexOf(piece)
      if (pair >= 0) other.splice(pair, 1)
      else own.push(piece)
    }
    const moved = queens.get(from)
    if (promoted) queens.set(to, { mine: isMine, piece: uci[4] })
    else if (moved) {
      queens.delete(from)
      queens.set(to, moved)
    }
  }
  const standing = [...queens.values()]
  if (standing.some(({ mine }) => mine)) return null
  return {
    gained: gained.sort(),
    lost: lost.sort(),
    promoted: standing.map(({ piece }) => piece).sort(),
  }
}

/** 實際那步加上對手的 2 到 4 步 */
const PUNISH = { min: 3, max: 5 }
/** 3 步殺剛好是 5 個半回合 */
const BEST = { min: 1, max: 5 }

export interface MarkFacts {
  /** 第一步是實際走的那步，後面是對手的懲罰線 */
  punish: LineFacts
  /** 第一步是最佳手 */
  best: LineFacts
}

/** 一個標記要顯示的兩條線。說明文字和畫面都從這裡來，兩邊才不會講不同的事。 */
export function describeMark(
  mark: { bestPv: string[]; punishPv: string[] },
  fenBefore: string,
  playedUci: string,
): MarkFacts {
  return {
    punish: describeLine(fenBefore, [playedUci, ...mark.punishPv], PUNISH),
    best: describeLine(fenBefore, mark.bestPv, BEST),
  }
}
