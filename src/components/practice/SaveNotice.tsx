import { useProgress } from '../../practice/store'

/** 練習進度存不進去或壞掉時的說明，平常不會出現。 */
export default function SaveNotice() {
  const { unsaved, broken } = useProgress()
  if (!unsaved && !broken) return null
  return (
    <p role="alert" className="rounded-lg border border-loss bg-card p-3 text-sm text-loss">
      {unsaved
        ? '練習進度存不進這個瀏覽器，可能是空間滿了，或開了無痕模式。現在還能繼續練，但關掉網頁就會不見。先到錯題本最下面匯出進度。'
        : '以前的練習進度讀不懂，已經另外留了一份，這次先從頭開始記。有匯出過的話，可以到錯題本最下面匯入。'}
    </p>
  )
}
