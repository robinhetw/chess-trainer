import { toCp, winChance } from '../../engine/scoring'
import { formatEval } from '../../lib/explain'
import type { PositionEval, Side } from '../../types'

/** 直的評分條。使用者那一方在下面，和棋盤同一個方向。 */
export default function EvalBar({ value, side }: { value: PositionEval | null; side: Side }) {
  const own = value ? winChance(toCp(value.score, side)) : 0.5
  const text = value ? formatEval(value, side) : ''
  const ownColor = side === 'white' ? '#ffffff' : '#33403a'
  const otherColor = side === 'white' ? '#33403a' : '#ffffff'
  return (
    <div
      role="img"
      aria-label={value ? `評分 ${text}，正數代表你比較好` : '還沒有評分'}
      className="relative w-4 shrink-0 overflow-hidden rounded-sm border border-draw sm:w-5"
      style={{ background: value ? otherColor : 'var(--color-line)' }}
    >
      {value && (
        <div
          className="absolute inset-x-0 bottom-0 transition-[height] duration-200"
          style={{ height: `${own * 100}%`, background: ownColor }}
        />
      )}
      <div className="absolute inset-x-0 top-1/2 h-px bg-loss" />
    </div>
  )
}
