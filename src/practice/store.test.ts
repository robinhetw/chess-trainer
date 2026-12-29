import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  type Attempt, BROKEN_KEY, EMPTY_PROGRESS, OLD_KEY, PROGRESS_KEY, type Progress, ProgressStore, addPositions,
  dailyAnswers, formatProgress, mergeProgress, parseProgress, recordAnswer,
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

  it('同一個局面用別的 id 記過，進度接得上，同一天也不會記兩次', () => {
    const old = recordAnswer(EMPTY_PROGRESS, ['newer'], true, DAY, 'P')
    const next = recordAnswer(old, ['older'], true, '2026-12-30', 'P')
    expect(next.cards).toEqual({ P: { streak: 2, due: '2027-01-02', last: '2026-12-30' } })
    expect(recordAnswer(next, ['newer'], false, '2026-12-30', 'P')).toBe(next)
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

  it('只有幾筆壞掉時，其他的留著；檔案裡的 cards 不採用，照紀錄重算', () => {
    const good: Attempt = { id: 'good', day: DAY, correct: true }
    const text = JSON.stringify({
      cards: { good: { streak: 9, due: '2030-01-01', last: DAY }, bad: null },
      log: [good, { id: 1 }, null, { ...good, position: 5 }],
      plan: { day: DAY },
    })
    expect(parseProgress(text, DAY)).toEqual({
      cards: { good: { streak: 1, due: '2026-12-30', last: DAY } }, log: [good], reviewed: {}, plan: null,
    })
  })

  it('換成新格式前先把舊的原樣留一份，之後不再蓋掉', () => {
    const old = JSON.stringify({ ...recordAnswer(EMPTY_PROGRESS, ['a'], true, DAY) })
    const storage = memory({ [PROGRESS_KEY]: old })
    const store = new ProgressStore(() => storage, () => DAY)
    store.update((p) => recordAnswer(p, ['b'], true, DAY))
    store.update((p) => recordAnswer(p, ['c'], true, DAY))
    expect(storage.data.get(OLD_KEY)).toBe(old)
    expect(new ProgressStore(() => storage, () => DAY).getState().progress.log.map((row) => row.id)).toEqual(['a', 'b', 'c'])
  })

  it('比這個網站還新的格式不亂讀', () => {
    expect(parseProgress(JSON.stringify({ ...EMPTY_PROGRESS, version: 99 }), DAY)).toBeNull()
    expect(parseProgress(formatProgress(EMPTY_PROGRESS), DAY)).toEqual(EMPTY_PROGRESS)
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
    expect(Object.keys(parseProgress(storage.data.get(PROGRESS_KEY)!, DAY)!.cards)).toEqual(['a', 'b'])
  })

  it('瀏覽器不給用 localStorage 也不會壞', () => {
    const store = new ProgressStore(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    store.update((p) => recordAnswer(p, ['a'], true, DAY))
    expect(store.getState()).toMatchObject({ unsaved: true, progress: { cards: { a: { streak: 1 } } } })
  })
})

describe('合併兩台裝置', () => {
  const day = (n: number) => `2026-01-${String(n).padStart(2, '0')}`
  const play = (from: Progress, ...rows: [number, boolean][]) =>
    rows.reduce((p, [n, correct]) => recordAnswer(p, ['q'], correct, day(n), 'Q'), from)
  const base = play(EMPTY_PROGRESS, [6, true], [7, true], [10, true])

  it('離線答錯的那次不會被另一台後來的答對蓋掉', () => {
    const a = play(base, [12, true])
    const b = play(base, [11, false])
    for (const merged of [mergeProgress(a, b, day(12)), mergeProgress(b, a, day(12))]) {
      expect(merged.cards.Q).toEqual({ streak: 1, due: day(13), last: day(12) })
      expect(merged.log).toHaveLength(5)
    }
  })

  it('同一天一台對一台錯，算答錯，成績也只算一題', () => {
    const a = play(base, [17, true])
    const b = recordAnswer(base, ['other'], false, day(17), 'Q')
    for (const merged of [mergeProgress(a, b, day(17)), mergeProgress(b, a, day(17))]) {
      expect(merged.cards.Q).toEqual({ streak: 0, due: day(18), last: day(17) })
      expect(dailyAnswers(merged.log).filter((row) => row.day === day(17))).toEqual([
        { key: 'Q', day: day(17), correct: false },
      ])
    }
  })

  it('日期比今天晚的留著但先不算，到了那天才算', () => {
    const merged = mergeProgress(base, play(base, [20, false]), day(12))
    expect(merged.log).toHaveLength(4)
    expect(merged.cards).toEqual(base.cards)
    expect(parseProgress(formatProgress(merged), day(20))!.cards.Q.streak).toBe(0)
  })

  it('復盤留比較早的日期，只有一邊有安排就用那份', () => {
    const plan = { day: DAY, mistakes: ['q'], opening: null, review: null }
    const a = { ...EMPTY_PROGRESS, reviewed: { x: day(3), y: day(5) }, plan }
    const b = { ...EMPTY_PROGRESS, reviewed: { x: day(2), z: day(1) } }
    expect(mergeProgress(a, b, DAY)).toMatchObject({ reviewed: { x: day(2), y: day(5), z: day(1) }, plan })
    expect(mergeProgress(b, a, DAY)).toMatchObject({ reviewed: { x: day(2), y: day(5), z: day(1) }, plan })
  })

  it('兩邊的安排不同：先看哪天，再看誰做得多、排得多；日期跑掉的不採用', () => {
    const plan = (on: number, ...mistakes: string[]) => ({ day: day(on), mistakes, opening: null, review: null })
    const both = (a: Progress['plan'], b: Progress['plan'], log: Attempt[] = []) => {
      const [x, y] = [{ ...EMPTY_PROGRESS, plan: a, log }, { ...EMPTY_PROGRESS, plan: b }]
      const merged = mergeProgress(x, y, day(7)).plan
      expect(mergeProgress(y, x, day(7)).plan).toEqual(merged)
      return merged
    }
    expect(both(plan(7, 'a'), plan(6, 'b', 'c'))).toEqual(plan(7, 'a'))
    expect(both(plan(7, 'a'), plan(7, 'b', 'c'))).toEqual(plan(7, 'b', 'c'))
    expect(both(plan(7, 'a'), plan(7, 'b', 'c'), [{ id: 'a', day: day(7), correct: true }])).toEqual(plan(7, 'a'))
    expect(both(plan(7, 'a'), plan(7, 'b', 'c'), [{ id: 'a', day: day(6), correct: true }])).toEqual(plan(7, 'b', 'c'))
    expect(both(plan(7, 'a'), plan(7, 'b'))).toEqual(plan(7, 'a'))
    expect(both(plan(7, 'a'), plan(8, 'b', 'c'))).toEqual(plan(7, 'a'))
  })

  it('隨便怎麼合併，順序和次數都不影響結果', () => {
    // 固定的亂數，失敗時重跑結果一樣
    let seed = 7
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const make = (): Progress => {
      const log = Array.from({ length: random(12) }, (): Attempt => {
        const id = 'abcd'[random(4)]
        // a 和 b 是同一個局面；有些是沒有局面的舊紀錄
        const position = { a: 'P', b: 'P', c: 'C', d: undefined }[id]
        return { id, day: day(1 + random(9)), correct: random(2) === 0, ...(position && random(2) && { position }) }
      })
      const reviewed = Object.fromEntries(['x', 'y'].filter(() => random(2)).map((url) => [url, day(1 + random(9))]))
      return mergeProgress({ ...EMPTY_PROGRESS, log, reviewed }, EMPTY_PROGRESS, day(7))
    }
    const merge = (a: Progress, b: Progress) => mergeProgress(a, b, day(7))
    for (let i = 0; i < 500; i++) {
      const [a, b, c] = [make(), make(), make()]
      expect(merge(a, b)).toEqual(merge(b, a))
      expect(merge(merge(a, b), c)).toEqual(merge(a, merge(b, c)))
      expect(merge(a, a)).toEqual(a)
      expect(merge(merge(a, b), b)).toEqual(merge(a, b))
    }
  })
})

it('舊紀錄補上局面後，同一題的不同 id 接成一條；認不得的原樣留著', () => {
  let old = recordAnswer(EMPTY_PROGRESS, ['new'], true, '2026-12-27')
  old = recordAnswer(old, ['old'], true, '2026-12-28')
  old = recordAnswer(old, ['gone'], false, DAY)
  const positions = new Map([['new', 'P'], ['old', 'P'], ['other', 'O']])
  const filled = addPositions(old, positions, DAY)
  expect(filled.cards).toEqual({
    P: { streak: 2, due: '2026-12-31', last: '2026-12-28' }, gone: old.cards.gone,
  })
  expect(addPositions(filled, positions, DAY)).toBe(filled)
})

it('匯入時丟掉不存在的日期', () => {
  const log = [{ id: 'ok', day: '2026-12-29', correct: true }, { id: 'ok', day: '2026-13-01', correct: true }]
  const parsed = parseProgress(JSON.stringify({ cards: {}, log, reviewed: { a: '2026-00-10', b: '2026-12-01' }, plan: null }), DAY)!
  expect(Object.keys(parsed.cards)).toEqual(['ok'])
  expect(parsed.log).toHaveLength(1)
  expect(parsed.reviewed).toEqual({ b: '2026-12-01' })
})
