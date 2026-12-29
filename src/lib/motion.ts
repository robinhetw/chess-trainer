import type { CSSProperties } from 'react'

const SLIDE_MS = 300
const MOVED = 'rgba(230, 196, 60, 0.45)'

/** 系統設定了「減少動態效果」。 */
export const prefersStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** 棋子滑動要多久。 */
export const slideMs = () => (prefersStill() ? 0 : SLIDE_MS)

/**
 * 標出剛走的那步，吃子時目標格閃一下。
 * step 是第幾步：同一格連續吃子時要換一個動畫名稱，瀏覽器才會重播。
 */
export function moveStyles(uci: string | null, captured = false, step = 0): Record<string, CSSProperties> {
  if (!uci) return {}
  const target: CSSProperties = { backgroundColor: MOVED }
  if (captured && !prefersStill()) target.animation = `capture-${step % 2} 450ms ease-out`
  return { [uci.slice(0, 2)]: { backgroundColor: MOVED }, [uci.slice(2, 4)]: target }
}
