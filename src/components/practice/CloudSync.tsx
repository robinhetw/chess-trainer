import { useState } from 'react'
import { describeError } from '../../lib/errors'
import { redirectUri, sync, useSync } from '../../sync/sync'

const button =
  'rounded-md border border-line px-3 py-2 text-sm font-medium hover:border-board disabled:opacity-40'
const primary = 'rounded-md bg-board px-4 py-2.5 text-sm font-medium text-white hover:bg-board/90'

/** 用 Dropbox 讓不同裝置接著同一份進度練。 */
export default function CloudSync() {
  const { linked, busy, syncedAt, pending, problem, action } = useSync()
  const [failed, setFailed] = useState('')

  async function connect() {
    try {
      location.assign(await sync.startLogin(redirectUri()))
    } catch (error) {
      setFailed(describeError(error, '現在沒辦法連結，重新整理網頁再試一次。'))
    }
  }

  const status = busy
    ? '正在同步。'
    : pending
      ? '有新的進度還沒傳上去。'
      : syncedAt !== null
        ? `上次同步 ${new Date(syncedAt).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false })}。`
        : '還沒同步。'
  const trouble = failed || problem

  return (
    <section aria-label="同步進度" className="border-t border-line pt-5">
      <h2 className="font-bold">同步進度</h2>
      <p className="mt-1 text-sm text-muted">
        {linked
          ? '已連結 Dropbox。打開網站時會抓最新的進度，答完題會自動存上去。'
          : '連結 Dropbox 後，換電腦或手機都能接著練。每台裝置連結一次，約半年要重連一次。網站只碰得到自己的資料夾，看不到你其他檔案。'}
      </p>
      {trouble && (
        <p role="alert" className="mt-2 text-sm text-loss">
          {trouble}
        </p>
      )}
      {action === 'relink' && (
        <p role="alert" className="mt-2 text-sm text-loss">
          Dropbox 的授權過期或被取消了，重新連結才會繼續同步。這台的進度還在。
        </p>
      )}
      {action === 'missing' && (
        <p role="alert" className="mt-2 text-sm text-loss">
          Dropbox 裡的進度檔不見了，可能被刪掉或搬走。這台的進度還在，要用它重建嗎？想找回舊檔案的話，先到
          Dropbox 還原再同步。
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {linked ? (
          <>
            {action === 'missing' && (
              <button type="button" disabled={busy} onClick={() => void sync.run(true)} className={primary}>
                用這台的進度重建
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => void sync.run()} className={button}>
              立即同步
            </button>
            <button type="button" disabled={busy} onClick={() => void sync.unlink()} className={button}>
              中斷這台的連結
            </button>
            <p role="status" className="text-sm">
              {status}
            </p>
          </>
        ) : (
          <button type="button" onClick={() => void connect()} className={primary}>
            {action === 'relink' ? '重新連結 Dropbox' : '連結 Dropbox'}
          </button>
        )}
      </div>
    </section>
  )
}
