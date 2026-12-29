import { useLiveQuery } from 'dexie-react-hooks'
import { startSync, useSyncState } from '../../api/syncStore'
import { formatDate } from '../../lib/labels'
import { getLastSync } from '../../store/db'

export default function SyncButton() {
  const state = useSyncState()
  const lastSync = useLiveQuery(getLastSync)
  const running = state.kind === 'running'
  const message =
    state.kind !== 'idle'
      ? state.message
      : lastSync
        ? `上次同步：${formatDate(lastSync / 1000)}`
        : '從 Chess.com 補抓新對局'

  return (
    <div className="sm:max-w-sm sm:text-right">
      <button
        type="button"
        onClick={() => void startSync()}
        disabled={running}
        className="w-full rounded-md bg-board px-4 py-2.5 font-medium text-white hover:bg-board/90 disabled:opacity-60 sm:w-auto"
      >
        {running ? '同步中' : '同步最新對局'}
      </button>
      <p
        role="status"
        className={`mt-1.5 text-sm ${state.kind === 'error' ? 'text-loss' : 'text-muted'}`}
      >
        {message}
      </p>
    </div>
  )
}
