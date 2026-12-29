import { type LineFacts, type MarkFacts, VALUE, netMaterial } from '../engine/lines'
import { mateIn } from '../engine/scoring'
import { listPieces } from '../lib/explain'
import type { MoveMark } from '../types'

export type Category = 'king' | 'hung' | 'tactic' | 'endgame' | 'opening' | 'other'

export const CATEGORY_LABEL: Record<Category, string> = {
  king: '王的安全',
  hung: '送子',
  tactic: '漏看戰術',
  endgame: '殘局失誤',
  opening: '開局偏離',
  other: '其他',
}
export const CATEGORIES = Object.keys(CATEGORY_LABEL) as Category[]

export interface Reason {
  category: Category
  /** 一句話，每一點都要能從存下來的分數、分析線或局面查到 */
  text: string
}

/** 前幾步算開局 */
export const OPENING_MOVES = 12
/** 雙方的后、車、馬、象加起來不超過這麼多個，就算殘局 */
export const ENDGAME_PIECES = 6
/** 幾步內的殺棋才拿來當理由，再長的一般人看不出來 */
const MATE_WITHIN = 5
/** 至少差這麼多子力分才算「得子」或「送子」 */
const CLEAR_GAIN = 2

const sum = (pieces: string[]) => pieces.reduce((total, piece) => total + VALUE[piece], 0)

export const moveNumber = (ply: number) => Math.ceil(ply / 2)

export function pieceCount(fen: string): number {
  return fen.split(' ')[0].replace(/[^qrbn]/gi, '').length
}

/**
 * 吃子結果要走到哪一步才算數。同一格換子時，兩邊常常走出一樣的記號（Rxd3、Rxd3），
 * 這裡沒有棋步可以點，要講清楚是第幾次。
 */
function upTo({ shown, rest }: LineFacts): string {
  if (!rest.length) return '走'
  const { san } = rest.at(-1)!
  const times = [...shown, ...rest].filter((step) => step.san === san).length
  return times > 1 ? `走到第 ${times} 次 ${san}` : `走到 ${san}`
}

interface Input {
  mark: MoveMark
  facts: MarkFacts
  /** 走錯之前的局面 */
  fen: string
}

/**
 * 判斷這步為什麼錯。由上往下，第一個查得到證據的就用：
 *
 * 1. 走完就和棋（逼和、重複局面等）：照子力歸在殘局或其他。
 * 2. 王的安全：走完 5 步內會被將殺，而走最佳手不會。
 * 3. 漏看戰術：本來 5 步內能將殺，走完就沒有了。
 * 4. 送子：對手下一步就吃掉一個子，結算時幾乎沒換到東西，而且走最佳手不會這樣。
 * 5. 漏看戰術：最佳手是吃子或將軍，照引擎的線能得子，而且比實際走的多。
 * 6. 王的安全：對手接下來連續兩步都是將軍（殘局的將軍很平常，不算）。
 * 7. 殘局失誤：只看場上剩幾個子。
 * 8. 開局偏離：只看是第幾步。
 * 9. 都不是就說「引擎認為這步更好」，不猜。
 *
 * 第 7 到 9 項如果照引擎的線確實會少子，再補一句少了什麼。
 * 吃子的結果說不準（material 是 null）時，第 4、5 項一律不成立，也不補那一句。
 */
export function findReason({ mark, facts, fen }: Input): Reason {
  const { punish, best } = facts
  const { side, after, ply } = mark
  const played = punish.shown[0].san
  const reply = punish.shown[1]
  const bestSan = best.shown[0].san
  const had = mateIn(mark.before, side)
  const now = mateIn(after.score, side)
  const isEndgame = pieceCount(fen) <= ENDGAME_PIECES

  if (after.end) {
    const text =
      after.end === 'stalemate'
        ? `走完 ${played}，對手沒被將軍，卻一步都不能走，直接變成逼和。`
        : `走完 ${played} 就和棋了。`
    return { category: isEndgame ? 'endgame' : 'other', text }
  }

  if (now !== null && now < 0 && now >= -MATE_WITHIN && !(had !== null && had < 0)) {
    const text = reply?.mate
      ? `走完 ${played}，對手下一步 ${reply.san} 就將殺。`
      : `走完 ${played}，對手有 ${-now} 步殺${reply ? `，從 ${reply.san} 開始` : ''}。`
    return { category: 'king', text }
  }

  if (had !== null && had > 0 && had <= MATE_WITHIN && !(now !== null && now > 0)) {
    const text = best.shown[0].mate
      ? `這裡 ${bestSan} 可以直接將殺。`
      : `這裡你有 ${had} 步殺，從 ${bestSan} 開始。走 ${played} 就沒有了。`
    return { category: 'tactic', text }
  }

  return (
    hungPiece(played, punish, best) ??
    missedTactic(punish, best) ??
    kingUnderFire(played, punish, isEndgame) ??
    withLoss(byPhase(fen, ply, bestSan, isEndgame), played, punish, best)
  )
}

function hungPiece(played: string, punish: LineFacts, best: LineFacts): Reason | null {
  const { material } = punish
  const reply = punish.shown[1]
  if (!material || !reply?.captured || VALUE[reply.captured] < 3) return null
  // 自己這步先吃了大子，或馬上在同一格吃回來，都是在換子，不是白送
  const [first, , answer] = punish.shown
  if (first.captured && VALUE[first.captured] >= 3) return null
  if (answer?.captured && answer.uci.slice(2, 4) === reply.uci.slice(2, 4)) return null
  const { gained, lost, promoted } = material
  const net = netMaterial(material)
  // 吃回一樣的子會在結算時抵銷，所以 lost 還有它，才是真的少掉
  if (!lost.includes(reply.captured) || promoted.length || sum(gained) > 1 || net > -CLEAR_GAIN) {
    return null
  }
  if (losesAnyway(best, net)) return null
  const piece = listPieces([reply.captured])
  return {
    category: 'hung',
    text: gained.length
      ? `走完 ${played}，對手 ${reply.san} 就吃掉你${piece}，你只換到${listPieces(gained)}。`
      : `走完 ${played}，對手 ${reply.san} 就白吃你${piece}。`,
  }
}

/** 走最佳手也會少差不多的子，就不能說是這一步送掉的。 */
function losesAnyway(best: LineFacts, net: number): boolean {
  if (best.material) return netMaterial(best.material) < net + CLEAR_GAIN
  const me = best.shown[0].side
  return best.shown.some((step) => step.side !== me && step.captured && VALUE[step.captured] >= 3)
}

function missedTactic(punish: LineFacts, best: LineFacts): Reason | null {
  const first = best.shown[0]
  if (!first.captured && !first.check) return null
  if (!best.material || !punish.material || best.material.promoted.length) return null
  const gain = netMaterial(best.material)
  if (gain < CLEAR_GAIN || gain < netMaterial(punish.material) + CLEAR_GAIN) return null
  const { gained, lost } = best.material
  const result = lost.length
    ? `你會吃到${listPieces(gained)}，被吃掉${listPieces(lost)}，子力分多 ${gain}`
    : `可以吃到${listPieces(gained)}`
  return {
    category: 'tactic',
    text: `這裡有 ${first.san} 可以${first.captured ? '吃子' : '將軍'}，照引擎的線${upTo(best)}，${result}。`,
  }
}

function kingUnderFire(played: string, { shown }: LineFacts, isEndgame: boolean): Reason | null {
  const [, first, , second] = shown
  if (isEndgame || !first?.check || !second?.check) return null
  return {
    category: 'king',
    text: `走完 ${played}，對手可以連續將軍，先 ${first.san}，再 ${second.san}。`,
  }
}

/** 不是馬上被吃、但走下去會少子的，照實補一句。 */
function withLoss(reason: Reason, played: string, punish: LineFacts, best: LineFacts): Reason {
  const { material } = punish
  if (!material?.lost.length || material.promoted.length) return reason
  const net = netMaterial(material)
  if (net > -CLEAR_GAIN || losesAnyway(best, net)) return reason
  const { gained, lost } = material
  const result = `你會少掉${listPieces(lost)}${gained.length ? `，只換到${listPieces(gained)}` : ''}`
  return { ...reason, text: `${reason.text}走 ${played} 的話，照引擎的線${upTo(punish)}，${result}。` }
}

function byPhase(fen: string, ply: number, bestSan: string, isEndgame: boolean): Reason {
  if (isEndgame) {
    const count = pieceCount(fen)
    const left = count ? `場上除了國王和兵只剩 ${count} 個子` : '場上只剩國王和兵'
    return { category: 'endgame', text: `${left}，已經是殘局。引擎認為 ${bestSan} 更好。` }
  }
  if (moveNumber(ply) <= OPENING_MOVES) return openingReason(ply, bestSan)
  return { category: 'other', text: `引擎認為這步更好：${bestSan}。` }
}

export function openingReason(ply: number, bestSan: string): Reason {
  return {
    category: 'opening',
    text: `第 ${moveNumber(ply)} 步還在開局，這裡就和引擎的建議不同了。引擎認為 ${bestSan} 更好。`,
  }
}
