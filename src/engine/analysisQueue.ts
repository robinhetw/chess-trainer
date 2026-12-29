import { useSyncExternalStore } from 'react'
import { UserError, describeError } from '../lib/errors'
import { summarize } from '../lib/games'
import { cleanGame } from '../lib/validate'
import { db, saveAnalysis } from '../store/db'
import {
  type AnalysisEngine,
  type Progress,
  analyseGame,
  isCurrent,
  toMistakeCards,
} from './gameAnalyzer'
import { EngineCancelledError, StockfishEngine } from './stockfishWorker'

export interface QueueState {
  /** 正在分析的那盤 */
  current: { url: string; opponent: string; progress: Progress | null; stopping: boolean } | null
  pending: string[]
  /** 這一輪總共排過幾盤。閒置後再加新的對局會重新算起，下面幾項也是 */
  added: number
  done: number
  skipped: number
  failures: { url: string; opponent: string; message: string }[]
  /** 這一輪有沒有按過取消 */
  cancelled: boolean
}

const EMPTY: QueueState = {
  current: null,
  pending: [],
  added: 0,
  done: 0,
  skipped: 0,
  failures: [],
  cancelled: false,
}

interface Item {
  url: string
  /** 已經分析過也重跑 */
  force: boolean
}

interface QueueEngine extends AnalysisEngine {
  dispose(): void
}

/**
 * 單盤分析和多盤分析共用的佇列：只有一個引擎，一次一盤。
 * 放在模組層級，換頁不會中斷。沒跑完的對局不會存。
 */
export class AnalysisQueue {
  private state = EMPTY
  private items: Item[] = []
  private controller: AbortController | null = null
  private running: Promise<void> | null = null
  private readonly listeners = new Set<() => void>()
  private readonly createEngine: () => QueueEngine

  constructor(createEngine: () => QueueEngine = () => new StockfishEngine()) {
    this.createEngine = createEngine
  }

  getState = (): QueueState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** 排進佇列。已經在排隊或正在跑的不會重複加。`first` 會插到最前面。 */
  add(urls: string[], { force = false, first = false } = {}): void {
    const { current } = this.state
    const busy = new Set(this.items.map((item) => item.url))
    if (current && !current.stopping) busy.add(current.url)
    const items = [...new Set(urls)].filter((url) => !busy.has(url)).map((url) => ({ url, force }))
    if (!items.length) return
    this.items = first ? [...items, ...this.items] : [...this.items, ...items]
    if (this.running) this.update({ added: this.state.added + items.length })
    else {
      this.state = { ...EMPTY, added: items.length }
      this.running = this.run()
    }
  }

  /** 不給網址就全部取消；給網址只取消那一盤，其他的繼續。 */
  cancel(url?: string): void {
    const { current } = this.state
    this.items = url ? this.items.filter((item) => item.url !== url) : []
    const stopCurrent = current && (!url || current.url === url)
    this.update({
      cancelled: true,
      ...(stopCurrent && { current: { ...current, stopping: true } }),
    })
    if (stopCurrent) this.controller?.abort()
  }

  /** 收起上一輪的結果。還在跑的時候沒有作用。 */
  dismiss(): void {
    if (this.running) return
    this.state = EMPTY
    this.update({})
  }

  /** 等目前排的都跑完，測試用。 */
  async idle(): Promise<void> {
    await this.running
  }

  private update(part: Partial<QueueState>): void {
    this.state = { ...this.state, ...part, pending: this.items.map((item) => item.url) }
    this.listeners.forEach((listener) => listener())
  }

  private async run(): Promise<void> {
    const engine = this.createEngine()
    for (let item = this.items.shift(); item; item = this.items.shift()) {
      await this.runOne(item, engine)
    }
    engine.dispose()
    this.running = null
    this.controller = null
    this.update({ current: null })
  }

  private async runOne({ url, force }: Item, engine: AnalysisEngine): Promise<void> {
    const controller = new AbortController()
    this.controller = controller
    this.update({ current: { url, opponent: '', progress: null, stopping: false } })
    try {
      const raw = cleanGame(await db.games.get(url))
      const game = raw && summarize(raw)
      if (!game) throw new UserError('找不到這盤對局。')
      if (this.state.current) {
        this.update({ current: { ...this.state.current, opponent: game.opponent } })
      }
      // Chess960 和已經分析過的不算失敗，直接跳過
      if (!game.isStandard || (!force && isCurrent(await db.analyses.get(url), game))) {
        this.update({ skipped: this.state.skipped + 1 })
        return
      }
      const analysis = await analyseGame(game, engine, {
        signal: controller.signal,
        onProgress: (progress) => {
          if (this.state.current) this.update({ current: { ...this.state.current, progress } })
        },
      })
      if (controller.signal.aborted) return
      await saveAnalysis(analysis, toMistakeCards(game, analysis))
      this.update({ done: this.state.done + 1 })
    } catch (error) {
      if (controller.signal.aborted || error instanceof EngineCancelledError) return
      const opponent = this.state.current?.opponent ?? ''
      const message = describeError(error, '分析到一半出錯。')
      this.update({ failures: [...this.state.failures, { url, opponent, message }] })
    }
  }
}

export const analysisQueue = new AnalysisQueue()

export const useAnalysisQueue = (): QueueState =>
  useSyncExternalStore(analysisQueue.subscribe, analysisQueue.getState)

/** 一盤的進度，0 到 1。第一輪很快，大部分時間花在第二輪。 */
export function progressRatio(progress: Progress | null): number {
  if (!progress) return 0
  const part = progress.total ? progress.done / progress.total : 1
  return progress.phase === 'scan' ? part * 0.1 : 0.1 + part * 0.9
}
