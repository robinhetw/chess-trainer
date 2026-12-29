import { analysisQueue, progressRatio, useAnalysisQueue } from '../../engine/analysisQueue'
import { SEVERITY_LABEL } from '../../lib/explain'
import type { GameAnalysis, GameSummary, Severity } from '../../types'
import ProgressBar from '../ProgressBar'

const ORDER: Severity[] = ['blunder', 'mistake', 'inaccuracy']

/** 這盤的分析狀態：還沒分析、排隊中、進行中、失敗，或分析完的摘要。 */
export default function AnalysisStatus({
  game,
  analysis,
  outdated,
}: {
  game: GameSummary
  analysis: GameAnalysis | null
  outdated: boolean
}) {
  const { current, pending, failures } = useAnalysisQueue()
  const running = current?.url === game.url ? current : null
  const waiting = pending.includes(game.url)
  const failure = failures.find((f) => f.url === game.url)

  if (running && !waiting) {
    return (
      <section aria-label="分析進度" className="space-y-3 rounded-lg border border-line bg-card p-4">
        <p>
          {running.stopping
            ? '正在停止。'
            : running.progress?.phase === 'verify'
              ? '正在細看可疑的著法。'
              : '正在快速看過整盤。'}
        </p>
        <ProgressBar ratio={progressRatio(running.progress)} label="分析進度" />
        <div className="flex items-center justify-between gap-3 text-sm text-muted">
          <span>可以先換頁，分析會繼續跑。</span>
          <button
            type="button"
            onClick={() => analysisQueue.cancel(game.url)}
            disabled={running.stopping}
            className="shrink-0 rounded-md border border-line px-3 py-1.5 font-medium text-ink hover:border-board disabled:opacity-60"
          >
            取消
          </button>
        </div>
      </section>
    )
  }

  if (waiting) {
    return (
      <section
        aria-label="分析進度"
        className="flex items-center justify-between gap-3 rounded-lg border border-line bg-card p-4"
      >
        <p>引擎正在分析別盤，這盤排隊中。</p>
        <button
          type="button"
          onClick={() => analysisQueue.cancel(game.url)}
          className="shrink-0 rounded-md border border-line px-3 py-1.5 text-sm font-medium hover:border-board"
        >
          不排了
        </button>
      </section>
    )
  }

  const alert = failure && (
    <p role="alert" className="text-loss">
      這次分析沒有完成。{failure.message}
    </p>
  )

  if (!analysis) {
    return (
      <section aria-label="分析" className="space-y-3 rounded-lg border border-line bg-card p-4">
        {alert || (
          <p>
            {outdated ? '這盤以前分析過，但分析方法改過，舊的結果不能用了，要重跑一次。' : '這盤還沒分析。'}
            引擎會找出你下錯的地方，通常要半分鐘到一分鐘多，手機會更久。
          </p>
        )}
        <button
          type="button"
          onClick={() => analysisQueue.add([game.url], { first: true })}
          className="w-full rounded-md bg-board px-4 py-2.5 font-medium text-white hover:bg-board/90"
        >
          {failure ? '再試一次' : '開始分析'}
        </button>
      </section>
    )
  }

  const counts = ORDER.flatMap((severity) => {
    const count = analysis.marks.filter(
      (mark) => mark.side === game.side && mark.severity === severity,
    ).length
    return count ? [`${SEVERITY_LABEL[severity]} ${count} 次`] : []
  })
  return (
    <div className="space-y-2">
      {alert}
      <p data-testid="summary">
        {counts.length ? `你這盤有${counts.join('、')}。` : '這盤沒找到你的明顯失誤。'}
      </p>
    </div>
  )
}
