import { Link } from 'react-router-dom'
import { toDay } from '../../practice/schedule'
import { progressStore, useProgress } from '../../practice/store'

/** 這盤是今天要復盤的那盤時才出現，看完按一下，首頁才會打勾。 */
export default function TodayReview({ url }: { url: string }) {
  const { plan, reviewed } = useProgress().progress
  const today = toDay(new Date())
  if (plan?.day !== today || plan.review !== url) return null
  const done = reviewed[url] !== undefined
  return (
    <section
      aria-label="今天的復盤"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-board bg-board-soft p-3"
    >
      <p>{done ? '今天的復盤做完了。' : '這是今天要復盤的那盤，看看轉折點錯在哪裡。'}</p>
      {done ? (
        <Link to="/" className="font-medium text-board underline">
          回首頁
        </Link>
      ) : (
        <button
          type="button"
          onClick={() =>
            progressStore.update((progress) => ({
              ...progress,
              reviewed: { ...progress.reviewed, [url]: today },
            }))
          }
          className="rounded-md bg-board px-4 py-2 font-medium text-white hover:bg-board/90"
        >
          看完了
        </button>
      )}
    </section>
  )
}
