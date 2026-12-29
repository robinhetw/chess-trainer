import { Link, useLocation } from 'react-router-dom'
import { analysisQueue, progressRatio, useAnalysisQueue } from '../engine/analysisQueue'
import { reviewPath } from '../lib/gameId'
import ProgressBar from './ProgressBar'

/** 背景分析的進度，每一頁都看得到。 */
export default function AnalysisBar() {
  const { current, pending, added, done, skipped, failures, cancelled } = useAnalysisQueue()
  const { pathname } = useLocation()

  const finished = done + skipped + failures.length
  const total = finished + pending.length + (current ? 1 : 0)
  // 只分析一盤，而且正在看那一盤時，頁面上已經有進度了
  if (current && added === 1 && pathname === reviewPath(current.url)) return null
  if (!current && added <= 1 && !failures.length) return null

  return (
    <section aria-label="背景分析" className="border-b border-line bg-card">
      <div className="mx-auto max-w-6xl px-4 py-3">
        {current ? (
          <div className="flex items-center gap-4">
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="truncate text-sm">
                正在分析第 {finished + 1} 盤，共 {total} 盤
                {current.opponent && (
                  <>
                    ：
                    <Link to={reviewPath(current.url)} className="underline">
                      對 {current.opponent}
                    </Link>
                  </>
                )}
              </p>
              <ProgressBar ratio={progressRatio(current.progress)} label="這一盤的分析進度" />
            </div>
            <button
              type="button"
              onClick={() => analysisQueue.cancel()}
              disabled={current.stopping}
              className="shrink-0 rounded-md border border-line px-3 py-2 text-sm font-medium hover:border-board disabled:opacity-60"
            >
              {current.stopping ? '正在停止' : '全部取消'}
            </button>
          </div>
        ) : (
          <div className="flex items-start gap-4 text-sm">
            <div className="min-w-0 flex-1">
              <p role="status">
                {cancelled ? '已取消，' : '分析結束，'}
                {[
                  `完成 ${done} 盤`,
                  skipped && `略過 ${skipped} 盤（分析過或不是標準棋）`,
                  failures.length && `${failures.length} 盤失敗`,
                ]
                  .filter(Boolean)
                  .join('、')}
                。
              </p>
              {failures.length > 0 && (
                <ul className="mt-1 max-h-32 overflow-y-auto text-loss">
                  {failures.map(({ url, opponent, message }) => (
                    <li key={url}>
                      <Link to={reviewPath(url)} className="underline">
                        {opponent ? `對 ${opponent}` : '這盤'}
                      </Link>
                      ：{message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button
              type="button"
              onClick={() => analysisQueue.dismiss()}
              className="shrink-0 rounded-md border border-line px-3 py-1.5 font-medium hover:border-board"
            >
              關閉
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
