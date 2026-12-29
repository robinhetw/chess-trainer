import { expect, it, vi } from 'vitest'
import type { SyncResult } from './chessCom'
import { describeSync, getSyncState, startSync } from './syncStore'

const base: SyncResult = { added: 0, updated: 0, skipped: 0, failure: null, statsError: null }

it('同時按兩次只會跑一次，結束後可以再跑', async () => {
  let finish!: (result: SyncResult) => void
  const sync = vi.fn(() => new Promise<SyncResult>((resolve) => (finish = resolve)))
  const first = startSync(sync)
  await startSync(sync)
  expect(sync).toHaveBeenCalledTimes(1)
  expect(getSyncState().kind).toBe('running')
  finish(base)
  await first
  expect(getSyncState()).toEqual({ kind: 'done', message: '沒有新對局，積分已是最新。' })
  void startSync(sync)
  expect(sync).toHaveBeenCalledTimes(2)
  finish(base)
})

it('意料外的錯誤只進 console，畫面給中文說明', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  await vi.waitFor(() => expect(getSyncState().kind).toBe('done'))
  await startSync(() => Promise.reject(new TypeError("reading 'url'")))
  expect(getSyncState()).toMatchObject({ kind: 'error' })
  expect(JSON.stringify(getSyncState())).not.toContain('reading')
  expect(log).toHaveBeenCalled()
  log.mockRestore()
})

it('訊息照實說明存了什麼', () => {
  const failure = { month: '2027/01', message: '連不上。' }
  const text = (part: Partial<SyncResult>) => {
    const state = describeSync({ ...base, ...part })
    return 'message' in state ? `${state.kind} ${state.message}` : ''
  }
  expect(text({ added: 2, updated: 1 })).toBe('done 已新增 2 盤、更新 1 盤，積分已是最新。')
  expect(text({ failure })).toBe('error 連不上。')
  expect(text({ added: 1, failure })).toBe(
    'error 已新增 1 盤，但 2027/01 沒抓到，積分也沒更新。連不上。',
  )
  expect(text({ statsError: '格式不對。' })).toBe('error 沒有新對局，積分也沒更新。格式不對。')
  expect(text({ added: 1, statsError: '格式不對。' })).toBe(
    'error 已新增 1 盤，但積分沒更新。格式不對。',
  )
  expect(text({ skipped: 2, statsError: '格式不對。' })).toBe(
    'error 沒有存入新對局，積分也沒更新。格式不對。有 2 筆對局資料不完整，已略過。',
  )
  expect(text({ skipped: 3 })).toBe(
    'done 沒有存入新對局，積分已是最新。有 3 筆對局資料不完整，已略過。',
  )
})
