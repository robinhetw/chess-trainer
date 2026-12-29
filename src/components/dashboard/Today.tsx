import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { reviewPath } from '../../lib/gameId'
import { SIDE_LABEL, formatDate } from '../../lib/labels'
import { formatMoves } from '../../lib/stats'
import { type PlanStatus, keepPlan, nextPlan, planStatus } from '../../practice/daily'
import type { Pool } from '../../practice/questions'
import type { Day } from '../../practice/schedule'
import { progressStore, useProgress } from '../../practice/store'
import { useSync } from '../../sync/sync'
import type { GameSummary } from '../../types'
import SaveNotice from '../practice/SaveNotice'

/** 排題前最多等同步這麼久，網路慢時才不會卡住 */
const WAIT_MS = 3_000

interface Props {
  /** 由舊到新 */
  games: GameSummary[]
  /** null 是還在準備 */
  pool: Pool | null
  today: Day
}

/** 首頁第一張卡：今天要做的三件事。 */
export default function Today({ games, pool, today }: Props) {
  const { progress } = useProgress()
  const ready = pool !== null && pool.analysed.size > 0
  const keep = keepPlan(progress, today)
  const { linked, busy } = useSync()
  const [waited, setWaited] = useState(false)
  /** 別台今天可能已經排好了，先看同步的結果 */
  const waiting = linked && busy && !waited

  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setWaited(true), WAIT_MS)
    return () => clearTimeout(timer)
  }, [waiting])

  useEffect(() => {
    if (!ready || keep || waiting) return
    progressStore.update((current) => {
      const plan = nextPlan(pool, games, current, today)
      return plan === current.plan ? current : { ...current, plan }
    })
  }, [ready, keep, waiting, pool, games, progress, today])

  const plan = progress.plan?.day === today ? progress.plan : null
  return (
    <section
      aria-label="今天的練習"
      className="rounded-lg border-2 border-board bg-card p-4 sm:p-6"
    >
      {pool === null || (ready && !plan) ? (
        <div className="min-h-72">
          <h1 className="text-2xl font-bold">今天的練習</h1>
          <p role="status" className="mt-3 text-muted">
            正在排今天的題目。
          </p>
        </div>
      ) : !plan || !ready ? (
        <>
          <h1 className="text-2xl font-bold">今天的練習</h1>
          <p className="mt-3">還沒有分析過的對局，所以排不出題目。先挑一盤讓引擎分析，錯的地方會自動變成題目。</p>
          <Link
            to="/review"
            className="mt-4 inline-block rounded-md bg-board px-5 py-2.5 font-medium text-white hover:bg-board/90"
          >
            挑一盤來分析
          </Link>
        </>
      ) : (
        <Tasks status={planStatus(plan, pool, progress, today)} />
      )}
      <div className="mt-3 empty:hidden">
        <SaveNotice />
        <SyncNotice />
      </div>
    </section>
  )
}

/** 同步停下來、要使用者處理時才出現。 */
function SyncNotice() {
  const { action } = useSync()
  if (!action) return null
  return (
    <p role="alert" className="text-sm text-loss">
      {action === 'relink' ? 'Dropbox 的授權過期或被取消了，' : 'Dropbox 裡的進度檔不見了，'}
      進度現在只存在這台。
      <Link to="/lab" className="underline">
        到錯題本最下面處理
      </Link>
    </p>
  )
}

function Tasks({ status }: { status: PlanStatus }) {
  const { mistakes, opening, review, minutes, done } = status
  const nothing = !mistakes.questions.length && !opening && !review
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h1 className="text-2xl font-bold">今天的練習</h1>
        <p className="text-muted" data-testid="today-time">
          {nothing ? '' : done ? '今天的都做完了' : `大約 ${minutes} 分鐘`}
        </p>
      </div>
      <ul className="mt-2 divide-y divide-line">
        <Task
          title={mistakes.questions.length ? `錯題 ${mistakes.questions.length} 題` : '錯題'}
          detail={
            mistakes.questions.length
              ? mistakesDetail(mistakes)
              : '今天沒有到期的題目，新題也都做過了。'
          }
          to="/lab/today"
          left={mistakes.left.length}
          total={mistakes.questions.length}
          action="開始做題"
        />
        <Task
          title="開局弱點"
          detail={opening ? openingDetail(opening) : '黑榜上的開局沒有還沒做過的題目，做過的到期會排進錯題。'}
          to="/lab/today-opening"
          left={opening?.left.length ?? 0}
          total={opening?.questions.length ?? 0}
          action="練這條"
        />
        <Task
          title={review ? '復盤 1 盤' : '復盤'}
          detail={
            review
              ? `最近精準度最低的那盤：${formatDate(review.game.endTime)} ${SIDE_LABEL[review.game.side]}對 ${review.game.opponent}，精準度 ${review.game.accuracy!.toFixed(1)}`
              : '最近分析過、有精準度的棋都看過了。'
          }
          to={review ? reviewPath(review.game.url) : '/review'}
          left={review && !review.done ? 1 : 0}
          total={review ? 1 : 0}
          action="開始復盤"
        />
      </ul>
      {done && (
        <p className="mt-3 text-sm text-muted">
          還想練的話，
          <Link to="/lab" className="text-board underline">
            錯題本
          </Link>
          隨時可以再做。
        </p>
      )}
    </>
  )
}

function mistakesDetail({ due, fresh }: PlanStatus['mistakes']): string {
  if (!due) return '都是新題，從你掉最多分、最近下的先挑'
  return fresh ? `到期 ${due}、新題 ${fresh}` : '都是到期要複習的'
}

function openingDetail({ side, moves, focus, repeats, questions }: NonNullable<PlanStatus['opening']>) {
  const name = `${SIDE_LABEL[side]} ${formatMoves(moves)}`
  if (focus && repeats > 1) return `${name}，複習你最常走錯的那一步（${repeats} 盤都沒走好）`
  if (focus) return `${name}，複習你虧最多的那一步`
  return `${name}，再練 ${questions.length} 個走錯過的局面`
}

function Task(props: {
  title: string
  detail: string
  to: string
  left: number
  total: number
  action: string
}) {
  const { title, detail, to, left, total, action } = props
  return (
    <li className="flex items-center gap-3 py-3 sm:gap-5">
      <div className="min-w-0 flex-1">
        <h2 className="font-bold">{title}</h2>
        <p className="text-sm break-words text-muted">{detail}</p>
      </div>
      {total > 0 &&
        (left > 0 ? (
          <Link
            to={to}
            aria-label={`${left < total ? '繼續' : action}：${title}`}
            className="shrink-0 rounded-md bg-board px-4 py-2.5 text-center font-medium text-white hover:bg-board/90 sm:min-w-32"
          >
            {left < total ? `繼續，剩 ${left} 題` : action}
          </Link>
        ) : (
          <p className="shrink-0 font-bold text-board">✓ 做完了</p>
        ))}
    </li>
  )
}
