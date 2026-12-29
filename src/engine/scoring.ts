import type { PositionEval, Score, Severity, Side, SpecialTag } from '../types'

/**
 * 分數怎麼算，全部集中在這個檔案：
 *
 * - 算落差時，殺棋一律當成 ±1500，一般分數也夾在 ±1500 以內。
 *   所以同樣是殺棋，3 步殺變 5 步殺不算失誤；+2000 掉到 +1600 也不算。
 * - 真正的殺棋步數留在 Score 裡，畫面顯示和特殊標籤都用它，不用夾過的數字。
 * - 畫面上的分數和這裡的 `side` 都是走子方（或使用者）的角度，正數代表這一方好。
 */
export const MATE_CP = 1500

export const INACCURACY_DROP = 70
export const MISTAKE_DROP = 150
export const BLUNDER_DROP = 300
/** 走完還有這個分數以上，算是仍然穩贏，失誤降一級 */
export const CLEARLY_WINNING = 500

const MISSED_MATE_IN = 3
const ALLOWED_MATE_IN = 2

const LOWER: Record<Severity, Severity | null> = {
  blunder: 'mistake',
  mistake: 'inaccuracy',
  inaccuracy: null,
}

/** 換成某一方的角度，再依上面的規則轉成可以相減的數字。 */
export function toCp(score: Score, side: Side): number {
  const own = side === 'white' ? score.value : -score.value
  if (score.type === 'mate') return own > 0 ? MATE_CP : -MATE_CP
  return Math.min(MATE_CP, Math.max(-MATE_CP, own)) || 0
}

/** 幾步內殺：正數是自己殺對方，負數是被殺；沒有殺棋是 null。 */
export function mateIn(score: Score, side: Side): number | null {
  if (score.type !== 'mate') return null
  return side === 'white' ? score.value : -score.value
}

/** 勝算，0 到 1。係數取自 Lichess 公開的公式，把 centipawn 換成實戰的勝率。 */
export function winChance(cp: number): number {
  return 1 / (1 + Math.exp(-0.00368208 * cp))
}

export interface Verdict {
  drop: number
  winLoss: number
  severity: Severity | null
  tags: SpecialTag[]
}

/** 比較「走最佳手」和「實際走的」，兩邊都是白方角度的分數。 */
export function judge(before: Score, after: PositionEval, side: Side): Verdict {
  const best = toCp(before, side)
  const played = toCp(after.score, side)
  const drop = Math.max(0, best - played)
  const tags = findTags(before, after, side)

  let severity: Severity | null =
    drop >= BLUNDER_DROP
      ? 'blunder'
      : drop >= MISTAKE_DROP
        ? 'mistake'
        : drop >= INACCURACY_DROP
          ? 'inaccuracy'
          : null
  if (severity && played >= CLEARLY_WINNING) severity = LOWER[severity]
  // 有特殊標籤的一定要留下標記，降級最多降到最輕的那一級
  if (tags.length) severity ??= 'inaccuracy'

  return { drop, winLoss: Math.max(0, winChance(best) - winChance(played)), severity, tags }
}

function findTags(before: Score, after: PositionEval, side: Side): SpecialTag[] {
  const tags: SpecialTag[] = []
  const had = mateIn(before, side)
  const now = mateIn(after.score, side)

  // 走最佳手也逃不掉被殺的話，不是這一步造成的
  const doomed = had !== null && had < 0
  if (now !== null && now < 0 && now >= -ALLOWED_MATE_IN && !doomed) tags.push('ALLOWED_MATE')
  // 換一種殺法、多繞幾步殺都不算漏掉
  if (had !== null && had > 0 && had <= MISSED_MATE_IN && !(now !== null && now > 0)) {
    tags.push('MISSED_MATE')
  }
  if (after.end === 'stalemate' && toCp(before, side) >= CLEARLY_WINNING) {
    tags.push('STALEMATE_THROW')
  }
  return tags
}

const MAX_TURNING_POINTS = 3
/** 少掉不到這麼多勝算的不算轉折，例如已經輸定之後又走錯。均勢時大約是 90 分 */
const MIN_TURNING_LOSS = 0.08

/** 挑出掉最多勝算的幾步，由大到小。用勝算排而不是用分數，輸定之後的大落差才不會擠掉真正的轉折。 */
export function pickTurningPoints(marks: { ply: number; side: Side; winLoss: number }[], side: Side) {
  return marks
    .filter((mark) => mark.side === side && mark.winLoss >= MIN_TURNING_LOSS)
    .sort((a, b) => b.winLoss - a.winLoss || a.ply - b.ply)
    .slice(0, MAX_TURNING_POINTS)
    .map((mark) => mark.ply)
}
