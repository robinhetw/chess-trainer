import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from 'react'
import { OUTCOME_LABEL, formatDate } from '../../lib/labels'
import { type AccuracyPoint, ROLLING_WINDOW, accuracyTrend, mean } from '../../lib/stats'
import type { GameSummary } from '../../types'
import Card from '../Card'

const HEIGHT = 300
const PAD = { top: 10, right: 10, bottom: 26, left: 32 }
const TOOLTIP_WIDTH = 176
const TICKS = [0, 25, 50, 75, 100]

const year = (point: AccuracyPoint) => formatDate(point.game.endTime).slice(0, 4)

export default function AccuracyTrend(props: { games: GameSummary[]; className?: string }) {
  const points = accuracyTrend(props.games)
  const standard = props.games.filter((g) => g.isStandard).length
  const latest = points.at(-1)?.rolling
  return (
    <Card
      title="精準度走勢"
      scope={`只看你自己這一方。標準棋 ${standard} 盤裡，有精準度的是 ${points.length} 盤`}
      className={props.className}
    >
      {points.length === 0 ? (
        <p className="text-muted">還沒有附精準度的對局。</p>
      ) : (
        <>
          {latest != null && (
            <p className="flex flex-wrap items-baseline gap-x-3">
              <span className="text-2xl font-bold">{latest.toFixed(1)}</span>
              <span className="text-muted">最近 {ROLLING_WINDOW} 盤平均</span>
            </p>
          )}
          <Chart points={points} />
          <ul className="mt-2 flex flex-wrap gap-x-5 text-sm text-muted">
            <li className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-draw" />
              單盤
            </li>
            <li className="flex items-center gap-2">
              <span className="h-0.5 w-4 bg-win" />
              最近 {ROLLING_WINDOW} 盤平均
            </li>
          </ul>
          <YearTable points={points} />
        </>
      )}
    </Card>
  )
}

function Chart({ points }: { points: AccuracyPoint[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [active, setActive] = useState<number | null>(null)

  useLayoutEffect(() => {
    const element = ref.current!
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    setWidth(element.clientWidth)
    return () => observer.disconnect()
  }, [])

  const innerWidth = Math.max(0, width - PAD.left - PAD.right)
  const innerHeight = HEIGHT - PAD.top - PAD.bottom
  const step = points.length > 1 ? innerWidth / (points.length - 1) : 0
  const x = (i: number) => PAD.left + i * step
  const y = (value: number) => PAD.top + innerHeight * (1 - value / 100)

  // 每年第一盤標年份，太擠就跳過
  let lastLabelX = -Infinity
  const yearLabels = points.flatMap((point, i) => {
    if (i > 0 && year(points[i - 1]) === year(point)) return []
    if (x(i) - lastLabelX < 38) return []
    lastLabelX = x(i)
    return [{ i, label: year(point) }]
  })
  const line = points
    .flatMap((p, i) => (p.rolling === null ? [] : [`${x(i)},${y(p.rolling)}`]))
    .join(' ')

  function onPointerMove(event: PointerEvent<SVGSVGElement>) {
    const offset = event.clientX - event.currentTarget.getBoundingClientRect().left - PAD.left
    const index = step ? Math.round(offset / step) : 0
    setActive(Math.min(points.length - 1, Math.max(0, index)))
  }

  function onKeyDown(event: KeyboardEvent) {
    const delta = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (!delta) return
    event.preventDefault()
    setActive((i) => Math.min(points.length - 1, Math.max(0, (i ?? points.length) + delta)))
  }

  const current = active === null ? null : points[active]
  return (
    <div ref={ref} className="relative mt-3" style={{ height: HEIGHT }}>
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`${points.length} 盤標準棋的精準度走勢，可用左右方向鍵逐盤查看`}
          tabIndex={0}
          className="block touch-pan-y"
          onPointerMove={onPointerMove}
          onPointerDown={onPointerMove}
          onPointerLeave={() => setActive(null)}
          onBlur={() => setActive(null)}
          onKeyDown={onKeyDown}
        >
          {TICKS.map((tick) => (
            <g key={tick}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(tick)}
                y2={y(tick)}
                className="stroke-line"
              />
              <text
                x={PAD.left - 8}
                y={y(tick) + 4}
                textAnchor="end"
                className="fill-muted text-xs"
              >
                {tick}
              </text>
            </g>
          ))}
          {yearLabels.map(({ i, label }) => (
            <text key={label} x={x(i)} y={HEIGHT - 6} className="fill-muted text-xs">
              {label}
            </text>
          ))}
          {active !== null && (
            <line
              x1={x(active)}
              x2={x(active)}
              y1={PAD.top}
              y2={HEIGHT - PAD.bottom}
              className="stroke-muted"
            />
          )}
          {points.map((point, i) => (
            <circle
              key={point.game.url}
              cx={x(i)}
              cy={y(point.accuracy)}
              r={i === active ? 5 : width < 480 ? 3 : 4}
              className={`stroke-card ${i === active ? 'fill-ink' : 'fill-draw'}`}
            />
          ))}
          <polyline points={line} className="fill-none stroke-win stroke-2" strokeLinejoin="round" />
        </svg>
      )}
      {current && active !== null && (
        <div
          role="status"
          className="pointer-events-none absolute top-0 rounded-md border border-line bg-card p-2 text-sm shadow-md"
          style={{ width: TOOLTIP_WIDTH, left: tooltipLeft(x(active), width) }}
        >
          <strong className="text-base">{current.accuracy.toFixed(1)}</strong>
          <span className="ml-2">{OUTCOME_LABEL[current.game.outcome]}</span>
          <span className="block truncate text-muted">
            {formatDate(current.game.endTime)} 對 {current.game.opponent}
          </span>
          {current.rolling !== null && (
            <span className="block text-muted">10 盤平均 {current.rolling.toFixed(1)}</span>
          )}
        </div>
      )}
    </div>
  )
}

/** 左半邊的點把說明放右側，右半邊放左側，再夾在圖表範圍內。 */
function tooltipLeft(pointX: number, width: number): number {
  const left = pointX > width / 2 ? pointX - TOOLTIP_WIDTH - 10 : pointX + 10
  return Math.max(0, Math.min(left, width - TOOLTIP_WIDTH))
}

function YearTable({ points }: { points: AccuracyPoint[] }) {
  const years = [...new Set(points.map(year))]
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-muted">看每年平均</summary>
      <table className="mt-2 w-full max-w-xs text-left">
        <thead className="text-muted">
          <tr>
            <th className="font-normal">年份</th>
            <th className="text-right font-normal">盤數</th>
            <th className="text-right font-normal">平均精準度</th>
          </tr>
        </thead>
        <tbody>
          {years.map((label) => {
            const values = points.filter((p) => year(p) === label).map((p) => p.accuracy)
            return (
              <tr key={label} className="border-t border-line">
                <td className="py-1">{label}</td>
                <td className="text-right">{values.length}</td>
                <td className="text-right">{mean(values).toFixed(1)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </details>
  )
}
