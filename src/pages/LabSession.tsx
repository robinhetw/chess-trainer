import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import SaveNotice from '../components/practice/SaveNotice'
import Session from '../components/practice/Session'
import { pickOpening, pickToday, pickTodayOpening } from '../practice/questionSets'
import type { Pool, Question } from '../practice/questions'
import { toDay } from '../practice/schedule'
import { NEW_AT_ONCE, type QuestionSet, cardOf, dueQuestions, newQuestions, pickNew } from '../practice/select'
import { type Progress, progressStore } from '../practice/store'
import { usePool } from '../practice/usePool'
import { useGames } from '../store/useGames'

const DUE_AT_ONCE = 10

/** 做題頁。網址只寫哪一組題目，不寫是哪一盤，免得先透露是哪盤棋。 */
export default function LabSession() {
  const { set = '' } = useParams()
  const [search] = useSearchParams()
  const { games, importError, analysesReady } = useGames()
  const pool = usePool(games, analysesReady)
  if (importError && !games.length) return <p role="alert">{importError}重新整理網頁再試一次。</p>
  if (!pool) return <p role="status">正在準備題目。</p>
  return <Loaded key={`${set}?${search}`} set={set} search={search} pool={pool} />
}

function Loaded({ set, search, pool }: { set: string; search: URLSearchParams; pool: Pool }) {
  // 只在一開始挑一次，做到一半不會換題
  const [picked] = useState(() => pickSet(set, search, pool, progressStore.getState().progress))
  return (
    <div className="space-y-4">
      <SaveNotice />
      {picked.questions.length ? (
        <Session {...picked} games={pool.games} />
      ) : (
        <section className="max-w-xl space-y-4 py-4">
          <h1 className="text-2xl font-bold">{picked.title}</h1>
          <p>{picked.empty}</p>
          <p className="flex flex-wrap gap-x-5 gap-y-2">
            <Link to="/" className="font-medium text-board underline">
              回首頁
            </Link>
            <Link to="/lab" className="font-medium text-board underline">
              到錯題本
            </Link>
          </p>
        </section>
      )}
    </div>
  )
}

function pickSet(set: string, search: URLSearchParams, pool: Pool, progress: Progress): QuestionSet {
  const today = toDay(new Date())
  const notToday = (question: Question) => cardOf(progress, question)?.last !== today

  if (set === 'due') {
    return {
      title: '到期的錯題',
      questions: dueQuestions(pool, progress, today).slice(0, DUE_AT_ONCE),
      empty: '現在沒有到期的題目。',
    }
  }
  if (set === 'new') {
    return {
      title: '新的錯題',
      questions: pickNew(newQuestions(pool, progress), pool, NEW_AT_ONCE),
      empty: '錯題都做過一輪了，到期時會再出現。',
    }
  }
  if (set === 'opening') return pickOpening(search, pool, notToday)
  if (set === 'today') return pickToday(pool, progress, today)
  if (set === 'today-opening') return pickTodayOpening(pool, progress, today)
  return { title: '找不到這組題目', questions: [], empty: '網址可能不完整。' }
}
