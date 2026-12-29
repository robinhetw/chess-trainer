import { type LineFacts, type MarkFacts, netMaterial } from '../engine/lines'
import { mateIn, toCp } from '../engine/scoring'
import type { MoveMark, PositionEval, Score, Severity, Side } from '../types'

export const SEVERITY_LABEL: Record<Severity, string> = {
  inaccuracy: '小失誤',
  mistake: '失誤',
  blunder: '嚴重失誤',
}
export const SEVERITY_SIGN: Record<Severity, string> = {
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
}

const PIECE: Record<string, string> = { p: '兵', n: '馬', b: '象', r: '城堡', q: '皇后' }

/** 某一方角度的分數：+1.2、-3.5、3 步殺。 */
export function formatEval(value: PositionEval, side: Side): string {
  if (value.end === 'checkmate') return '將殺'
  if (value.end === 'stalemate') return '逼和'
  if (value.end === 'draw') return '和棋'
  return formatScore(value.score, side)
}

export function formatScore(score: Score, side: Side): string {
  const mate = mateIn(score, side)
  if (mate !== null) return mate > 0 ? `${mate} 步殺` : `被 ${-mate} 步殺`
  const pawns = (side === 'white' ? score.value : -score.value) / 100
  const text = pawns.toFixed(1)
  return Number(text) === 0 ? '0.0' : pawns > 0 ? `+${text}` : text
}

/** 例如「從 +0.3 掉到 -3.0」「從 -8.1 掉到被 4 步殺」。數字前後才留空格。 */
export function scoreChange(before: Score, after: PositionEval, side: Side, verb: string): string {
  const from = formatScore(before, side)
  const to = formatEval(after, side)
  const gapBefore = /\d$/.test(from) ? ' ' : ''
  const gapAfter = /^[+\-\d]/.test(to) ? ' ' : ''
  return `從 ${from}${gapBefore}${verb}${gapAfter}${to}`
}

/** 把分數講成局面，從走子方的角度。 */
function situation(score: Score, side: Side): string {
  const mate = mateIn(score, side)
  if (mate !== null) return mate > 0 ? '你有殺棋' : '對手有殺棋'
  const cp = toCp(score, side)
  const size = Math.abs(cp)
  if (size < INTRO.even) return '局面差不多'
  const who = cp > 0 ? '你' : '對手'
  if (size < INTRO.better) return `${who}稍微好一點`
  if (size < INTRO.winning) return `${who}明顯比較好`
  return `${who}大幅領先`
}
const INTRO = { even: 70, better: 200, winning: 500 }

const COUNT = ['', '一', '兩', '三', '四', '五', '六', '七', '八']
const COUNTER: Record<string, string> = { p: '個', n: '隻', b: '隻', r: '個', q: '個' }

/** 例如「兩隻馬和一個兵」 */
export function listPieces(pieces: string[]): string {
  const counts = ['q', 'r', 'b', 'n', 'p'].flatMap((piece) => {
    const count = pieces.filter((p) => p === piece).length
    return count ? [`${COUNT[count]}${COUNTER[piece]}${PIECE[piece]}`] : []
  })
  return counts.join('、').replace(/、([^、]*)$/, '和$1')
}

/** 結果要多走幾步才看得到時，講清楚走到哪一步。那幾步畫面上也點得到。 */
export function follow({ rest }: LineFacts): string {
  return rest.length ? `走到 ${rest.at(-1)!.san}` : '走'
}

/** 有正負號或數字的才叫引擎評分，「3 步殺」不用。 */
function engineScore(score: Score, side: Side): string {
  const text = formatScore(score, side)
  return score.type === 'mate' ? text : `引擎評分 ${text}`
}

/** 走最佳手前後的局面說法一樣時，換個方式講差別，不要說已經大優的人「退步」。 */
function sameSituation(situationText: string, played: string, cp: number): string {
  if (Math.abs(cp) < INTRO.even) return `走之前和走之後局面都差不多，不過 ${played} 讓局面差了一點`
  if (cp > 0) return `走之前和走之後都是${situationText}，只是 ${played} 讓優勢變小`
  return `走之前和走之後都是${situationText}，${played} 又讓差距變大`
}

/**
 * 說明使用者的一步棋為什麼吃虧。只講確定的事：分數、殺棋、照引擎的線走完的吃子結果。
 * - 吃子結果說不準（material 是 null）或沒有變化時就不提，不會說「沒有丟子」，也不猜是局面的問題。
 * - 沒有查證過的戰術名稱（牽制、雙重攻擊等）一律不提。
 */
export function explain(mark: MoveMark, { punish, best }: MarkFacts): string[] {
  const { side, tags, before, after } = mark
  const played = punish.shown[0].san
  const reply = punish.shown[1]?.san
  const bestSan = best.shown[0].san
  const had = mateIn(before, side)
  const now = mateIn(after.score, side)
  const text: string[] = []

  if (tags.includes('STALEMATE_THROW')) {
    text.push(
      `你本來大幅領先，走完 ${played}，對手沒被將軍，可是一步都不能走，直接變成逼和。贏棋變和棋。`,
    )
  } else if (after.end === 'draw') {
    text.push(`走完 ${played} 就和棋了，走之前是${situation(before, side)}。`)
  }
  if (tags.includes('MISSED_MATE')) {
    text.push(
      had === 1
        ? `這裡走 ${bestSan} 就直接將殺，${played} 錯過了。`
        : `這裡你有 ${had} 步殺，從 ${bestSan} 開始。走 ${played} 就沒有殺棋了。`,
    )
  }
  if (tags.includes('ALLOWED_MATE')) {
    if (now === -1 && reply) text.push(`走完 ${played}，對手下一步 ${reply} 就將殺。`)
    else text.push(`走完 ${played}，對手兩步就能將殺${reply ? `，從 ${reply} 開始` : ''}。`)
  }
  if (!text.length) {
    const from = situation(before, side)
    const to = situation(after.score, side)
    const change =
      from === to
        ? sameSituation(to, played, toCp(after.score, side))
        : `走之前${from}，走完 ${played} 變成${to}`
    text.push(`${change}（引擎評分${scoreChange(before, after, side, '掉到')}）。`)
  }

  const mateInvolved = tags.length > 0 || (now !== null && now < 0)
  const lossNet = punish.material && netMaterial(punish.material)
  const bestNet = best.material && netMaterial(best.material)
  if (!mateInvolved && reply) text.push(punishText(mark, punish, best, reply, bestNet))

  if (!tags.includes('MISSED_MATE')) {
    let gain = ''
    if (had === null && best.material && bestNet !== null && bestNet >= 1) {
      const { gained, lost } = best.material
      if (lossNet === null || bestNet > lossNet) {
        gain = lost.length
          ? `，照引擎的線${follow(best)}，你會吃到${listPieces(gained)}，也會被吃掉${listPieces(lost)}，子力分多 ${bestNet}`
          : `，照引擎的線${follow(best)}，可以吃到${listPieces(gained)}`
      }
    }
    text.push(`比較好的是 ${bestSan}（${engineScore(before, side)}）${gain}。`)
  }
  return text
}

function punishText(
  mark: MoveMark,
  punish: LineFacts,
  best: LineFacts,
  reply: string,
  bestNet: number | null,
): string {
  const { material, shown } = punish
  if (!material || (!material.lost.length && !material.gained.length && !material.promoted.length)) {
    return `對手最強的回應是 ${reply}，可以點下面的著法一步步看。`
  }
  const { gained, lost, promoted } = material
  const total = netMaterial(material)
  const captured = shown[0].captured
  const took = listPieces(gained) + (captured && gained.includes(captured) ? '（包括這步吃的）' : '')
  const line = `對手會走 ${reply}。照這條線${follow(punish)}，`

  if (total >= 0) {
    const result = total ? `子力分多 ${total}，但引擎評分還是掉了` : '子力分沒有變，但引擎評分掉了'
    return `${line}你會吃到${took}${lost.length ? `，也會被吃掉${listPieces(lost)}` : ''}，${result}。`
  }

  const parts = [
    ...promoted.map((piece) => `對手的兵會升變成${PIECE[piece]}`),
    ...(lost.length ? [`你會少掉${listPieces(lost)}`] : []),
    ...(gained.length ? [`${lost.length ? '' : '你'}只吃到${took}`] : []),
  ]
  if (parts.length > 1 || promoted.length) parts.push(`子力分少 ${-total}`)
  // 走最佳手也一樣會少這些子的話，要講清楚，不要讓人以為全是這步造成的
  const anyway =
    bestNet !== null && bestNet <= total ? `不過就算走最佳手，照引擎的線${follow(best)}，也會少掉子。` : ''
  const more = !anyway && mark.drop + total * 100 >= 150 ? '引擎評分掉得比子力分還多。' : ''
  return `${line}${parts.join('，')}。${more}${anyway}`
}
