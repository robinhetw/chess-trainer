import { type MouseEvent, useLayoutEffect, useRef, useState } from 'react'
import { toCp, winChance } from '../../engine/scoring'
import type { GameAnalysis } from '../../types'
import { SEVERITY_FILL } from './severity'

const HEIGHT = 120
const PAD = 6

interface Props {
  analysis: GameAnalysis
  ply: number
  onSelect: (ply: number) => void
}

/** 整盤的勝算走勢，從使用者的角度看，點哪裡就跳到那一步。 */
export default function EvalGraph({ analysis, ply, onSelect }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useLayoutEffect(() => {
    const element = ref.current!
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    setWidth(element.clientWidth)
    return () => observer.disconnect()
  }, [])

  const { evals, side, marks } = analysis
  const last = evals.length - 1
  const step = (width - PAD * 2) / Math.max(1, last)
  const x = (i: number) => PAD + i * step
  const y = (i: number) => PAD + (HEIGHT - PAD * 2) * (1 - winChance(toCp(evals[i].score, side)))
  const middle = HEIGHT / 2
  const line = evals.map((_, i) => `${x(i)},${y(i)}`).join(' ')

  function onClick(event: MouseEvent<SVGSVGElement>) {
    const offset = event.clientX - event.currentTarget.getBoundingClientRect().left - PAD
    onSelect(Math.min(last, Math.max(0, Math.round(offset / step))))
  }

  return (
    <div ref={ref} className="relative" style={{ height: HEIGHT }}>
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label="整盤評分走勢，線越高你越好。點圖上的位置會跳到那一步"
          className="block cursor-pointer rounded-md bg-page"
          onClick={onClick}
        >
          <polygon
            points={`${x(0)},${middle} ${line} ${x(last)},${middle}`}
            className="fill-board/15"
          />
          <line x1={0} x2={width} y1={middle} y2={middle} className="stroke-draw" />
          <line x1={x(ply)} x2={x(ply)} y1={0} y2={HEIGHT} className="stroke-ink" />
          <polyline points={line} className="fill-none stroke-board stroke-2" strokeLinejoin="round" />
          {marks
            .filter((mark) => mark.side === side)
            .map((mark) => (
              <circle
                key={mark.ply}
                cx={x(mark.ply)}
                cy={y(mark.ply)}
                r={analysis.turningPoints.includes(mark.ply) ? 5 : 3}
                className={`stroke-card ${SEVERITY_FILL[mark.severity]}`}
              />
            ))}
        </svg>
      )}
      <span className="pointer-events-none absolute top-1 left-2 text-xs text-muted">你比較好</span>
      <span className="pointer-events-none absolute bottom-1 left-2 text-xs text-muted">
        對手比較好
      </span>
    </div>
  )
}
