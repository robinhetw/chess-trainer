import { formatEval, formatScore } from '../../lib/explain'
import { type Line, describeGap, describeResult } from '../../practice/insight'
import type { PositionEval, Score, Side } from '../../types'

interface Props {
  side: Side
  best: { line: Line; score: Score }
  other: { line: Line; score: PositionEval }
}

/** 最佳手和走錯的那步，各會怎樣。 */
export default function Compare({ side, best, other }: Props) {
  const rows = [
    { ...best, name: '最佳手', value: formatScore(best.score, side) },
    { ...other, name: '走錯的', value: formatEval(other.score, side) },
  ]
  const gap = describeGap(best.line, other.line, { best: best.score, other: other.score.score }, side)
  return (
    <section aria-label="兩種走法比一比" className="border-t border-line pt-3">
      <h3 className="font-bold">兩種走法比一比</h3>
      <ul className="mt-2 space-y-2">
        {rows.map(({ name, line, value }) => (
          <li key={name} className="rounded-md border border-line bg-card px-3 py-2">
            <p className="flex items-baseline justify-between gap-3">
              <span>
                <span className="text-sm text-muted">{name}</span> <b>{line.steps[0].san}</b>
              </span>
              <b>{value}</b>
            </p>
            <p className="text-sm">{describeResult(line)}</p>
          </li>
        ))}
      </ul>
      {gap && <p className="mt-2 text-sm">{gap}</p>}
    </section>
  )
}
