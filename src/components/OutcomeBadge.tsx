import { OUTCOME_LABEL } from '../lib/labels'
import type { Outcome } from '../types'

const STYLE: Record<Outcome, string> = {
  win: 'bg-win text-white',
  loss: 'bg-loss text-white',
  draw: 'bg-draw text-ink',
}

export default function OutcomeBadge({
  outcome,
  size = 'size-6 text-xs',
}: {
  outcome: Outcome
  size?: string
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded font-bold ${size} ${STYLE[outcome]}`}
    >
      {OUTCOME_LABEL[outcome]}
    </span>
  )
}
