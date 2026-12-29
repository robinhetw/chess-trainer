import { useState } from 'react'
import { toDay } from '../../practice/schedule'
import { formatProgress, mergeProgress, parseProgress, progressStore } from '../../practice/store'

const button = 'rounded-md border border-line px-3 py-2 text-sm font-medium hover:border-board'

function download() {
  const text = formatProgress(progressStore.getState().progress)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `練習進度-${toDay(new Date())}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function Backup() {
  const [message, setMessage] = useState('')

  async function load(file: File) {
    const today = toDay(new Date())
    const imported = parseProgress(await file.text().catch(() => ''), today)
    if (!imported) {
      setMessage('這個檔案不是練習進度，沒有匯入。')
      return
    }
    progressStore.update((current) => mergeProgress(current, imported, today))
    if (progressStore.getState().unsaved) setMessage('讀到了，但存不進這個瀏覽器。')
    else setMessage(`已匯入，檔案裡有 ${new Set(imported.log.map(({ id }) => id)).size} 題的進度。`)
  }

  return (
    <section aria-label="備份進度" className="border-t border-line pt-5">
      <h2 className="font-bold">備份進度</h2>
      <p className="mt-1 text-sm text-muted">
        沒有同步時，練習進度只存在這個瀏覽器，清除網站資料就會不見。不想連結 Dropbox 或想多留一份，就匯出檔案。匯入時會和現在的合在一起。
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={download} className={button}>
          匯出進度
        </button>
        <label className={`${button} cursor-pointer focus-within:outline-2`}>
          匯入進度
          <input
            type="file"
            accept="application/json,.json"
            className="sr-only"
            onChange={(event) => {
              const [file] = event.target.files ?? []
              event.target.value = ''
              if (file) void load(file)
            }}
          />
        </label>
        <p role="status" className="text-sm">
          {message}
        </p>
      </div>
    </section>
  )
}
