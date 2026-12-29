import { useSyncExternalStore } from 'react'
import { describeError } from '../lib/errors'
import { type SyncResult, syncGames } from './chessCom'

export type SyncState =
  | { kind: 'idle' }
  | { kind: 'running'; message: string }
  | { kind: 'done'; message: string }
  | { kind: 'error'; message: string }

// 放在模組層級：換頁再回來，進度還在，也不會同時跑兩次
let state: SyncState = { kind: 'idle' }
const listeners = new Set<() => void>()

function setState(next: SyncState): void {
  state = next
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const getSyncState = (): SyncState => state
export const useSyncState = (): SyncState => useSyncExternalStore(subscribe, getSyncState)

/** 已經在同步時再呼叫不會有動作。 */
export async function startSync(sync: typeof syncGames = syncGames): Promise<void> {
  if (state.kind === 'running') return
  setState({ kind: 'running', message: '正在連線' })
  try {
    setState(describeSync(await sync((message) => setState({ kind: 'running', message }))))
  } catch (error) {
    setState({
      kind: 'error',
      message: describeError(
        error,
        '同步到一半出錯，新對局可能沒有全部存下來。重新整理網頁後再按一次。',
      ),
    })
  }
}

/** 只講真的發生的事：存了什麼、哪裡沒抓到、積分有沒有更新。 */
export function describeSync(result: SyncResult): SyncState {
  const { added, updated, skipped, failure, statsError } = result
  const saved = [added && `新增 ${added} 盤`, updated && `更新 ${updated} 盤`]
    .filter(Boolean)
    .join('、')
  const skippedNote = skipped ? `有 ${skipped} 筆對局資料不完整，已略過。` : ''

  if (failure) {
    const before = saved ? `已${saved}，但 ${failure.month} 沒抓到，積分也沒更新。` : ''
    return { kind: 'error', message: before + failure.message + skippedNote }
  }
  const games = saved ? `已${saved}` : skipped ? '沒有存入新對局' : '沒有新對局'
  if (statsError) {
    const statsNote = saved ? '但積分沒更新' : '積分也沒更新'
    return { kind: 'error', message: `${games}，${statsNote}。${statsError}${skippedNote}` }
  }
  return { kind: 'done', message: `${games}，積分已是最新。${skippedNote}` }
}
