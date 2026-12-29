import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BROKEN_KEY, EMPTY_PROGRESS, PROGRESS_KEY, ProgressStore, findCard, mergeProgress, parseProgress, recordAnswer, shareCards,
} from './store'

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    full: false,
    getItem: (key: string) => data.get(key) ?? null,
    setItem(key: string, value: string) {
      if (this.full) throw new DOMException('full', 'QuotaExceededError')
      data.set(key, value)
    },
  }
}
beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))

const DAY = '2026-12-29'

describe('記錄作答', () => {
  it('同一天只記第一次，隔天才會再記', () => {
    const first = recordAnswer(EMPTY_PROGRESS, ['a'], false, DAY)
    expect(recordAnswer(first, ['a'], true, DAY)).toBe(first)
    const next = recordAnswer(first, ['a'], true, '2026-12-30')
    expect(next.log.map((row) => row.correct)).toEqual([false, true])
    expect(next.cards.a.streak).toBe(1)
  })

  it('提早答對照樣記進作答紀錄，但排程不變', () => {
    const first = recordAnswer(EMPTY_PROGRESS, ['a'], true, DAY)
    const second = recordAnswer(first, ['a'], true, '2026-12-30')
    const early = recordAnswer(second, ['a'], true, '2026-12-31')
    expect(early.log).toHaveLength(3)
    expect(early.cards.a).toEqual({ ...second.cards.a, last: '2026-12-31' })
  })

  it('以前用別的 id 記的進度接得上', () => {
    const old = recordAnswer(EMPTY_PROGRESS, ['newer'], true, DAY)
    const next = recordAnswer(old, ['older', 'newer'], true, '2026-12-30')
    expect(findCard(next.cards, ['older', 'newer'])?.streak).toBe(2)
    expect(recordAnswer(next, ['older', 'newer'], true, '2026-12-30')).toBe(next)
  })
})

describe('存在瀏覽器裡', () => {
  it('重開還在，兩個分頁輪流寫也不會互相蓋掉', () => {
    const storage = memory()
    const one = new ProgressStore(() => storage)
    const two = new ProgressStore(() => storage)
    one.update((p) => recordAnswer(p, ['a'], true, DAY))
    two.update((p) => recordAnswer(p, ['b'], true, DAY))
    expect(Object.keys(new ProgressStore(() => storage).getState().progress.cards)).toEqual(['a', 'b'])
  })

  it('整份壞掉時從頭開始，舊的另外留著', () => {
    for (const text of ['{oops', '[]', '{"cards":1,"log":[]}']) {
      const storage = memory({ [PROGRESS_KEY]: text })
      const store = new ProgressStore(() => storage)
      expect(store.getState()).toMatchObject({ broken: true, progress: EMPTY_PROGRESS })
      store.update((p) => recordAnswer(p, ['a'], true, DAY))
      expect(store.getState()).toMatchObject({ broken: true, unsaved: false })
      expect(storage.data.get(BROKEN_KEY)).toBe(text)
      expect(new ProgressStore(() => storage).getState().broken).toBe(false)
    }
  })

  it('只有幾筆壞掉時，其他的留著', () => {
    const good = { streak: 1, due: '2026-12-30', last: DAY }
    const text = JSON.stringify({
      cards: { good, bad: { streak: 'x' }, worse: null },
      log: [{ id: 'good', day: DAY, correct: true }, { id: 1 }, null],
      plan: { day: DAY },
    })
    expect(parseProgress(text)).toEqual({
      cards: { good }, log: [{ id: 'good', day: DAY, correct: true }], reviewed: {}, plan: null,
    })
  })

  it('存不進去時進度留在記憶體並告知，之後存得進去就一起補存', () => {
    const storage = memory()
    const store = new ProgressStore(() => storage)
    storage.full = true
    store.update((p) => recordAnswer(p, ['a'], true, DAY))
    expect(store.getState().unsaved).toBe(true)
    store.reload()
    storage.full = false
    store.update((p) => recordAnswer(p, ['b'], true, DAY))
    expect(store.getState().unsaved).toBe(false)
    expect(Object.keys(parseProgress(storage.data.get(PROGRESS_KEY)!)!.cards)).toEqual(['a', 'b'])
  })

  it('瀏覽器不給用 localStorage 也不會壞', () => {
    const store = new ProgressStore(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    store.update((p) => recordAnswer(p, ['a'], true, DAY))
    expect(store.getState()).toMatchObject({ unsaved: true, progress: { cards: { a: { streak: 1 } } } })
  })
})

it('匯入時合併：每題留比較晚的，作答紀錄不重複', () => {
  const base = recordAnswer(EMPTY_PROGRESS, ['a'], true, DAY)
  const later = recordAnswer(recordAnswer(base, ['a'], false, '2026-12-30'), ['b'], true, '2026-12-30')
  for (const merged of [mergeProgress(base, later), mergeProgress(later, base)]) {
    expect(merged.cards).toEqual(later.cards)
    expect(merged.log).toHaveLength(3)
  }
})

it('重新分析後，合成一題裡最早那次不見了，進度還在', () => {
  const answered = recordAnswer(EMPTY_PROGRESS, ['old', 'new'], true, DAY)
  expect(findCard(answered.cards, ['new'])?.streak).toBe(1)
  expect(answered.log).toHaveLength(1)

  // 以前只存在最早那個 id 底下的，載入題目時補上
  const before = recordAnswer(EMPTY_PROGRESS, ['old'], true, DAY)
  const shared = shareCards(before, [['old', 'new'], ['other']])
  expect(shared.cards).toEqual({ old: before.cards.old, new: before.cards.old })
  expect(shareCards(shared, [['old', 'new'], ['other']])).toBe(shared)
})

it('匯入時丟掉不存在的日期', () => {
  const card = { streak: 1, due: '2026-12-30', last: '2026-12-29' }
  const cards = { ok: card, month: { ...card, due: '2026-99-99' }, day: { ...card, last: '2026-02-30' } }
  const log = [{ id: 'ok', day: '2026-12-29', correct: true }, { id: 'ok', day: '2026-13-01', correct: true }]
  const parsed = parseProgress(JSON.stringify({ cards, log, reviewed: { a: '2026-00-10', b: '2026-12-01' }, plan: null }))!
  expect(Object.keys(parsed.cards)).toEqual(['ok'])
  expect(parsed.log).toHaveLength(1)
  expect(parsed.reviewed).toEqual({ b: '2026-12-01' })
})
