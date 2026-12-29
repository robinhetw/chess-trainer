import { useSyncExternalStore } from 'react'
import type { Side } from '../types'
import { type CardState, type Day, addDays, grade, toDay } from './schedule'

/** 練習進度放 localStorage，清除瀏覽器資料就會不見，所以可以匯出備份。 */
export const PROGRESS_KEY = 'chess-trainer:practice:v1'
/** 讀不懂的舊紀錄搬到這裡，不直接蓋掉 */
export const BROKEN_KEY = `${PROGRESS_KEY}:broken`
/** 換成新格式之前的那份，原封不動留著 */
export const OLD_KEY = `${PROGRESS_KEY}:before-v2`
/** 存檔格式或複習規則有改就加一。複習進度是重算的，改規則會連舊題的日期一起變。 */
export const PROGRESS_VERSION = 2

export interface Attempt {
  /** 題目的 id */
  id: string
  day: Day
  correct: boolean
  /** 題目的局面，見 positionKey。id 不同但局面一樣就是同一題。舊紀錄沒有，載入題目時補上 */
  position?: string
}

/** 今天要做的三件事。當天第一次算好就存起來，重新整理也不會換題。 */
export interface DailyPlan {
  day: Day
  mistakes: string[]
  opening: { side: Side; moves: string[]; ids: string[] } | null
  review: string | null
}

export interface Progress {
  /** 從 log 算出來的，不要直接改。用局面當鍵，不知道局面的用 id */
  cards: Record<string, CardState>
  /** 唯一的依據。每題每天只記第一次作答，由舊到新 */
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

const isAttempt = (value: unknown): value is Attempt =>
  isObject(value) &&
  isText(value.id) &&
  isDay(value.day) &&
  typeof value.correct === 'boolean' &&
  (value.position === undefined || isText(value.position))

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

/** 同一題同一天的作答收成一筆，有一次答錯就算答錯。由舊到新。 */
export function dailyAnswers(log: Attempt[]): { key: string; day: Day; correct: boolean }[] {
  const positions = new Map(log.flatMap(({ id, position }) => (position ? [[id, position] as const] : [])))
  const rows = new Map<string, { key: string; day: Day; correct: boolean }>()
  for (const { id, day, correct, position } of log) {
    const key = position ?? positions.get(id) ?? id
    const row = rows.get(`${day} ${key}`)
    rows.set(`${day} ${key}`, { key, day, correct: correct && (row?.correct ?? true) })
  }
  return [...rows.values()].sort((a, b) => a.day.localeCompare(b.day))
}

/** 照作答紀錄從頭算一次複習進度。日期比今天晚的先不算，等到那天才算。 */
function withCards(progress: Progress, today: Day): Progress {
  const cards = new Map<string, CardState>()
  for (const { key, day, correct } of dailyAnswers(progress.log)) {
    if (day <= today) cards.set(key, grade(cards.get(key), correct, day))
  }
  return { ...progress, cards: Object.fromEntries(cards) }
}

/** 存檔和匯出用的文字。 */
export const formatProgress = (progress: Progress) =>
  JSON.stringify({ version: PROGRESS_VERSION, ...progress })

/** 整份看不懂回傳 null；只有幾筆壞掉就丟掉那幾筆。檔案裡的 cards 不採用，一律重算。 */
export function parseProgress(text: string, today: Day): Progress | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(raw) || !isObject(raw.cards) || !Array.isArray(raw.log)) return null
  if (raw.version !== undefined && raw.version !== PROGRESS_VERSION) return null
  const reviewed = isObject(raw.reviewed) ? Object.entries(raw.reviewed) : []
  return withCards(
    {
      cards: {},
      log: raw.log.filter(isAttempt),
      reviewed: Object.fromEntries(reviewed.filter((row): row is [string, Day] => isDay(row[1]))),
      plan: isPlan(raw.plan) ? raw.plan : null,
    },
    today,
  )
}

export const planSize = ({ mistakes, opening, review }: DailyPlan): number =>
  mistakes.length + (opening?.ids.length ?? 0) + (review ? 1 : 0)

/**
 * 兩台排得不一樣時留哪一份：比較新的那天，再來是做得比較多的、排得比較多的。都一樣就照文字排，兩台才會選到同一份。
 * 日期比今天晚的，是另一台的日期跑掉了，不拿來蓋掉今天的。
 */
function pickPlan(
  a: DailyPlan | null,
  b: DailyPlan | null,
  { log, reviewed }: Pick<Progress, 'log' | 'reviewed'>,
  today: Day,
): DailyPlan | null {
  if (!a || !b) return a ?? b
  const done = (plan: DailyPlan) => {
    const ids = new Set([...plan.mistakes, ...(plan.opening?.ids ?? [])])
    const answered = log.filter((row) => row.day === plan.day && ids.has(row.id)).length
    return answered + (plan.review && reviewed[plan.review] === plan.day ? 1 : 0)
  }
  const [textA, textB] = [JSON.stringify(a), JSON.stringify(b)]
  const order =
    Number(a.day <= today) - Number(b.day <= today) ||
    a.day.localeCompare(b.day) ||
    done(a) - done(b) ||
    planSize(a) - planSize(b) ||
    (textA < textB ? 1 : -1)
  return order > 0 ? a : b
}

/**
 * 兩份進度合在一起，誰先誰後結果都一樣，重複合併也不會變。
 * 作答紀錄全部留著，同一天的結果不同就算答錯；復盤留比較早的日期；今天的安排見 pickPlan。
 */
export function mergeProgress(a: Progress, b: Progress, today: Day): Progress {
  const log = new Map<string, Attempt>()
  for (const row of [...a.log, ...b.log]) {
    const key = `${row.day} ${row.id}`
    const same = log.get(key)
    const position = [row.position, same?.position].filter((one) => one !== undefined).sort()[0]
    log.set(key, {
      id: row.id,
      day: row.day,
      correct: row.correct && (same?.correct ?? true),
      ...(position !== undefined && { position }),
    })
  }
  const reviewed = { ...a.reviewed }
  for (const [url, day] of Object.entries(b.reviewed)) {
    if (!reviewed[url] || day < reviewed[url]) reviewed[url] = day
  }
  return withCards(
    {
      cards: {},
      log: [...log.values()].sort((x, y) => x.day.localeCompare(y.day) || (x.id < y.id ? -1 : 1)),
      reviewed,
      plan: pickPlan(a.plan, b.plan, { log: [...log.values()], reviewed }, today),
    },
    today,
  )
}

/** 還沒補上局面的舊紀錄用 id 找。同一題可能有好幾個 id，用最後作答的那個。 */
export function findCard(cards: Progress['cards'], keys: string[]): CardState | undefined {
  return keys
    .map((key) => cards[key])
    .filter((card) => card !== undefined)
    .sort((a, b) => b.last.localeCompare(a.last))[0]
}

/**
 * 記一次作答。今天已經答過這題就不動，第一次的結果才算數。
 * ids 是這題所有的 id，第一個是題目自己的。沒給 position 就只認 id。
 */
export function recordAnswer(
  progress: Progress,
  ids: string[],
  correct: boolean,
  today: Day,
  position?: string,
): Progress {
  const isSame = (row: Attempt) =>
    ids.includes(row.id) || (position !== undefined && row.position === position)
  if (progress.log.some((row) => row.day === today && isSame(row))) return progress
  const row: Attempt = { id: ids[0], day: today, correct, ...(position !== undefined && { position }) }
  return withCards({ ...progress, log: [...progress.log, row] }, today)
}

/** 替舊紀錄補上局面。positions 是 id → 局面。沒有要補的就回傳原本那份，找不到的原樣留著。 */
export function addPositions(progress: Progress, positions: Map<string, string>, today: Day): Progress {
  const missing = (row: Attempt) => row.position === undefined && positions.has(row.id)
  if (!progress.log.some(missing)) return progress
  const log = progress.log.map((row) =>
    missing(row) ? { ...row, position: positions.get(row.id)! } : row,
  )
  return withCards({ ...progress, log }, today)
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
  private readonly today: () => Day

  /** 有些瀏覽器設定連讀 localStorage 都會丟錯，所以每次用到才拿。 */
  constructor(storage: () => Storage = () => localStorage, today = () => toDay(new Date())) {
    this.storage = storage
    this.today = today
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
    const progress = text === null ? EMPTY_PROGRESS : parseProgress(text, this.today())
    if (progress) return { progress, unsaved: false, broken: false }
    this.keep(BROKEN_KEY, text!)
    return { progress: EMPTY_PROGRESS, unsaved: false, broken: true }
  }

  private keep(key: string, text: string): void {
    try {
      this.storage().setItem(key, text)
    } catch {
      // 連備份都存不下就算了
    }
  }

  private write(progress: Progress): boolean {
    try {
      const old = this.storage().getItem(PROGRESS_KEY)
      // 新格式一定是 version 開頭。只備份第一次換格式前的那份
      if (old && !old.startsWith('{"version":') && !this.storage().getItem(OLD_KEY)) this.keep(OLD_KEY, old)
      this.storage().setItem(PROGRESS_KEY, formatProgress(progress))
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
