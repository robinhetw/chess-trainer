import { useSyncExternalStore } from 'react'
import type { Side } from '../types'
import { type CardState, type Day, addDays, grade } from './schedule'

/** 練習進度放 localStorage，清除瀏覽器資料就會不見，所以可以匯出備份。 */
export const PROGRESS_KEY = 'chess-trainer:practice:v1'
/** 讀不懂的舊紀錄搬到這裡，不直接蓋掉 */
export const BROKEN_KEY = `${PROGRESS_KEY}:broken`

export interface Attempt {
  /** 題目的 id */
  id: string
  day: Day
  correct: boolean
}

/** 今天要做的三件事。當天第一次算好就存起來，重新整理也不會換題。 */
export interface DailyPlan {
  day: Day
  mistakes: string[]
  opening: { side: Side; moves: string[]; ids: string[] } | null
  review: string | null
}

export interface Progress {
  cards: Record<string, CardState>
  /** 每題每天只記第一次作答，由舊到新 */
  log: Attempt[]
  /** 復盤過的對局 → 哪一天看完的 */
  reviewed: Record<string, Day>
  plan: DailyPlan | null
}

export const EMPTY_PROGRESS: Progress = { cards: {}, log: [], reviewed: {}, plan: null }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isDay = (value: unknown): value is Day =>
  typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && addDays(value, 0) === value
const isText = (value: unknown): value is string => typeof value === 'string'
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText)

function isCard(value: unknown): value is CardState {
  return (
    isObject(value) &&
    Number.isInteger(value.streak) &&
    (value.streak as number) >= 0 &&
    isDay(value.due) &&
    isDay(value.last)
  )
}

const isAttempt = (value: unknown): value is Attempt =>
  isObject(value) && isText(value.id) && isDay(value.day) && typeof value.correct === 'boolean'

function isPlan(value: unknown): value is DailyPlan {
  if (!isObject(value) || !isDay(value.day) || !isTexts(value.mistakes)) return false
  const { opening, review } = value
  return (
    (review === null || isText(review)) &&
    (opening === null ||
      (isObject(opening) &&
        (opening.side === 'white' || opening.side === 'black') &&
        isTexts(opening.moves) &&
        isTexts(opening.ids)))
  )
}

/** 整份看不懂回傳 null；只有幾筆壞掉就丟掉那幾筆。 */
export function parseProgress(text: string): Progress | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(raw) || !isObject(raw.cards) || !Array.isArray(raw.log)) return null
  const pick = <T>(rows: unknown, ok: (value: unknown) => value is T): Record<string, T> =>
    isObject(rows)
      ? Object.fromEntries(Object.entries(rows).filter((row): row is [string, T] => ok(row[1])))
      : {}
  return {
    cards: pick(raw.cards, isCard),
    log: raw.log.filter(isAttempt),
    reviewed: pick(raw.reviewed, isDay),
    plan: isPlan(raw.plan) ? raw.plan : null,
  }
}

/** 兩份進度合在一起：每題留比較晚作答的，作答紀錄同一題同一天只留一筆。 */
export function mergeProgress(a: Progress, b: Progress): Progress {
  const cards = { ...a.cards }
  for (const [id, card] of Object.entries(b.cards)) {
    if (!cards[id] || card.last > cards[id].last) cards[id] = card
  }
  const log = new Map([...b.log, ...a.log].map((row) => [`${row.day} ${row.id}`, row]))
  return {
    cards,
    log: [...log.values()].sort((x, y) => x.day.localeCompare(y.day)),
    reviewed: { ...b.reviewed, ...a.reviewed },
    plan: a.plan,
  }
}

/** 同一題可能有好幾個 id（不同盤下到同一個局面），用最後作答的那個。 */
export function findCard(cards: Progress['cards'], ids: string[]): CardState | undefined {
  return ids
    .map((id) => cards[id])
    .filter((card) => card !== undefined)
    .sort((a, b) => b.last.localeCompare(a.last))[0]
}

/**
 * 記一次作答。今天已經答過這題就不動，第一次的結果才算數。ids 的第一個是題目自己的 id。
 * 進度每個 id 都存一份：重新分析後最早那次不見了，題目會換 id，進度才不會跟著不見。
 */
export function recordAnswer(progress: Progress, ids: string[], correct: boolean, today: Day): Progress {
  const card = findCard(progress.cards, ids)
  if (card?.last === today) return progress
  const [id] = ids
  const next = grade(card, correct, today)
  return {
    ...progress,
    cards: { ...progress.cards, ...Object.fromEntries(ids.map((one) => [one, next])) },
    log: [...progress.log, { id, day: today, correct }],
  }
}

/** 以前的進度只存在題目自己的 id 底下，補到同一題的其他 id。沒有要補的就回傳原本那份。 */
export function shareCards(progress: Progress, questions: string[][]): Progress {
  const added: Progress['cards'] = {}
  for (const ids of questions) {
    if (ids.length < 2) continue
    const card = findCard(progress.cards, ids)
    if (card) for (const id of ids) if (progress.cards[id]?.last !== card.last) added[id] = card
  }
  return Object.keys(added).length ? { ...progress, cards: { ...progress.cards, ...added } } : progress
}

export interface ProgressState {
  progress: Progress
  /** 存不進瀏覽器，現在的進度只在這個分頁裡 */
  unsaved: boolean
  /** 開網頁時發現以前的紀錄壞了 */
  broken: boolean
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

export class ProgressStore {
  private state: ProgressState
  private readonly listeners = new Set<() => void>()
  private readonly storage: () => Storage

  /** 有些瀏覽器設定連讀 localStorage 都會丟錯，所以每次用到才拿。 */
  constructor(storage: () => Storage = () => localStorage) {
    this.storage = storage
    this.state = this.read()
  }

  getState = (): ProgressState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  update(change: (progress: Progress) => Progress): void {
    // 別的分頁可能剛寫過，先拿最新的。上次沒存成功的話，手上這份才是最新的
    const base = this.state.unsaved ? this.state : this.read()
    const progress = change(base.progress)
    if (progress === base.progress && !base.unsaved) return this.set(base)
    this.set({ progress, broken: base.broken || this.state.broken, unsaved: !this.write(progress) })
  }

  /** 別的分頁改過時重讀。 */
  reload(): void {
    if (!this.state.unsaved) this.set(this.read())
  }

  private set(state: ProgressState): void {
    this.state = state
    this.listeners.forEach((listener) => listener())
  }

  private read(): ProgressState {
    let text: string | null = null
    try {
      text = this.storage().getItem(PROGRESS_KEY)
    } catch (error) {
      console.warn('讀不到練習紀錄', error)
    }
    const progress = text === null ? EMPTY_PROGRESS : parseProgress(text)
    if (progress) return { progress, unsaved: false, broken: false }
    try {
      this.storage().setItem(BROKEN_KEY, text!)
    } catch {
      // 連備份都存不下就算了
    }
    return { progress: EMPTY_PROGRESS, unsaved: false, broken: true }
  }

  private write(progress: Progress): boolean {
    try {
      this.storage().setItem(PROGRESS_KEY, JSON.stringify(progress))
      return true
    } catch (error) {
      console.warn('練習紀錄存不進瀏覽器', error)
      return false
    }
  }
}

export const progressStore = new ProgressStore()
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === PROGRESS_KEY || event.key === null) progressStore.reload()
  })
}

export const useProgress = (): ProgressState =>
  useSyncExternalStore(progressStore.subscribe, progressStore.getState)
