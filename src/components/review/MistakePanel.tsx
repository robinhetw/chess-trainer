import { SEVERITY_LABEL, SEVERITY_SIGN, explain, scoreChange } from '../../lib/explain'
import type { LineStep, MarkFacts } from '../../engine/lines'
import type { MoveMark, Side } from '../../types'
import { SEVERITY_TEXT } from './severity'

export type LineKind = 'punish' | 'best'

interface Props {
  mark: MoveMark
  /** 使用者執哪一方 */
  side: Side
  /** 例如「11. Nf4」 */
  name: string
  facts: MarkFacts
  lines: Record<LineKind, LineStep[]>
  active: { kind: LineKind; step: number } | null
  onLine: (line: { kind: LineKind; step: number } | null) => void
}

export default function MistakePanel(props: Props) {
  const { mark, side, name, facts, lines, active, onLine } = props
  const best = lines.best[0]?.san ?? mark.bestMove
  const isOwn = mark.side === side
  const text = isOwn
    ? explain(mark, facts)
    : [
        `對手這步走得不好（你的引擎評分${scoreChange(mark.before, mark.after, side, '升到')}）。`,
        `他比較好的走法是 ${best}。`,
      ]

  const row = (kind: LineKind, title: string) =>
    lines[kind].length > 0 && (
      <div>
        <h3 className="text-sm text-muted">{title}</h3>
        <ol className="mt-1 flex flex-wrap gap-1.5">
          {lines[kind].map((step, i) => {
            const current = active?.kind === kind && active.step === i + 1
            return (
              <li key={i}>
                <button
                  type="button"
                  aria-current={current ? 'step' : undefined}
                  onClick={() => onLine({ kind, step: i + 1 })}
                  className={`rounded-md border px-2.5 py-1.5 text-sm font-medium ${
                    current ? 'border-board bg-board text-white' : 'border-line hover:border-board'
                  }`}
                >
                  {step.san}
                </button>
              </li>
            )
          })}
        </ol>
      </div>
    )

  return (
    <section
      aria-label="這步的說明"
      className="space-y-3 rounded-lg border border-line bg-card p-4"
    >
      <h2 className="text-lg font-bold">
        {name}{' '}
        <span className={SEVERITY_TEXT[mark.severity]}>
          {SEVERITY_SIGN[mark.severity]} {isOwn ? '' : '對手的'}
          {SEVERITY_LABEL[mark.severity]}
        </span>
      </h2>
      <div className="space-y-1.5">
        {text.map((sentence) => (
          <p key={sentence}>{sentence}</p>
        ))}
      </div>
      {row('punish', isOwn ? '對手的懲罰，點著法一步步看' : '你可以這樣懲罰，點著法一步步看')}
      {row('best', isOwn ? '改走最佳手會怎樣' : '他改走最佳手會怎樣')}
      {isOwn && text.some((sentence) => sentence.includes('子力分')) && (
        <p className="text-sm text-muted">
          子力分：兵 1、馬和象 3、城堡 5、皇后 9。引擎評分看的是整個局面，+1.0 大約等於多一個兵。
        </p>
      )}
      {active && (
        <button
          type="button"
          onClick={() => onLine(null)}
          className="rounded-md border border-board px-3 py-1.5 text-sm font-medium text-board hover:bg-board-soft"
        >
          回到實際對局
        </button>
      )}
    </section>
  )
}
