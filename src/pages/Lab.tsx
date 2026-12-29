import { Link } from 'react-router-dom'
import Backup from '../components/practice/Backup'
import CloudSync from '../components/practice/CloudSync'
import SaveNotice from '../components/practice/SaveNotice'
import { NEW_AT_ONCE, dueQuestions, newQuestions } from '../practice/select'
import type { Question } from '../practice/questions'
import { CATEGORIES, CATEGORY_LABEL } from '../practice/reasons'
import { useProgress } from '../practice/store'
import { usePool } from '../practice/usePool'
import { useToday } from '../practice/useToday'
import { useGames } from '../store/useGames'

const button = 'block rounded-md px-4 py-3 text-center font-medium sm:min-w-52'

/** 錯題本首頁：現在有幾題、可以從哪裡開始。 */
export default function Lab() {
  const { games, importError, analysesReady } = useGames()
  const pool = usePool(games, analysesReady)
  const { progress } = useProgress()
  const today = useToday()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">錯題本</h1>
        <p className="mt-1 max-w-2xl text-muted">
          題目都是你真的下過、當時走錯的局面。答對的隔 1、3、7、14 天再出，答錯的隔天再出。
        </p>
      </div>
      <SaveNotice />
      {importError && !games.length ? (
        <p role="alert">{importError}重新整理網頁再試一次。</p>
      ) : !pool ? (
        <p role="status">正在準備題目。</p>
      ) : (
        <Contents
          total={pool.questions.filter((question) => question.isMistake)}
          due={dueQuestions(pool, progress, today).length}
          fresh={newQuestions(pool, progress).length}
          analysed={pool.analysed.size}
        />
      )}
      <CloudSync />
      <Backup />
    </div>
  )
}

function Contents(props: {
  total: Question[]
  due: number
  fresh: number
  analysed: number
}) {
  const { total, due, fresh, analysed } = props
  if (!total.length) {
    return (
      <p>
        {analysed
          ? `分析過的 ${analysed} 盤裡沒有找到失誤，所以還沒有題目。`
          : '還沒有分析過的對局，所以沒有題目。'}
        <Link to="/review" className="text-board underline">
          到單盤復盤挑一盤分析
        </Link>
        ，分析完就會自動收題。
      </p>
    )
  }
  const counts = CATEGORIES.map((category) => ({
    category,
    count: total.filter((question) => question.main.reason.category === category).length,
  })).filter(({ count }) => count)
  return (
    <>
      <div>
        <p>
          <span className="text-2xl font-bold" data-testid="question-count">
            {total.length} 題
          </span>
          <span className="ml-2 text-muted">從 {analysed} 盤分析過的棋收來的</span>
        </p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          {due > 0 && (
            <Link to="/lab/due" className={`${button} bg-board text-white hover:bg-board/90`}>
              複習到期的 {due} 題
            </Link>
          )}
          {fresh > 0 && (
            <Link
              to="/lab/new"
              className={`${button} ${due ? 'border border-line bg-card hover:border-board' : 'bg-board text-white hover:bg-board/90'}`}
            >
              做 {Math.min(NEW_AT_ONCE, fresh)} 題新的
            </Link>
          )}
        </div>
        <p className="mt-2 text-sm text-muted">
          {due ? `到期 ${due} 題` : '今天沒有到期的題目'}，還有 {fresh} 題沒做過。
        </p>
      </div>
      <section aria-label="錯在哪裡">
        <h2 className="font-bold">錯在哪裡</h2>
        <ul className="mt-2 flex flex-wrap gap-2 text-sm">
          {counts.map(({ category, count }) => (
            <li key={category} className="rounded-md border border-line bg-card px-3 py-1.5">
              {CATEGORY_LABEL[category]} {count} 題
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm text-muted">
          照規則分的，一題只算一類。看不出明確原因的歸在「不好歸類」。
        </p>
      </section>
    </>
  )
}
