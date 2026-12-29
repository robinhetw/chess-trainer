import { UserError } from '../lib/errors'
import { USERNAME } from '../lib/games'
import { mergeGames, newestGameTime, saveStats, setLastSync } from '../store/db'
import { isValidStats, splitGames } from '../lib/validate'

const API = `https://api.chess.com/pub/player/${USERNAME.toLowerCase()}`
const MAX_ATTEMPTS = 4
const BASE_DELAY_MS = 1000
/** Chess.com 要求等更久的話就不硬等，直接請使用者晚點再按。 */
const MAX_WAIT_MS = 60_000
const REQUEST_GAP_MS = 300
const REQUEST_TIMEOUT_MS = 20_000

export class ChessComError extends UserError {
  override name = 'ChessComError'
  readonly status: number | null

  constructor(message: string, status: number | null = null, options?: ErrorOptions) {
    super(message, options)
    this.status = status
  }
}

export interface SyncDeps {
  fetch: typeof fetch
  sleep: (ms: number) => Promise<void>
  now: () => number
}

const defaultDeps: SyncDeps = {
  fetch: (...args) => fetch(...args),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
}

/** Retry-After 可能是秒數，也可能是日期。讀不到就回傳 null。 */
export function parseRetryAfter(header: string | null, now: number): number | null {
  if (!header) return null
  const seconds = Number(header)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const date = Date.parse(header)
  return Number.isNaN(date) ? null : Math.max(0, date - now)
}

/** 從最新一盤所在的月份到這個月，以 UTC 計算，頭尾都包含。 */
export function monthsToFetch(newestSeconds: number, nowMs: number): string[] {
  const start = new Date(newestSeconds * 1000)
  const end = new Date(nowMs)
  const first = start.getUTCFullYear() * 12 + start.getUTCMonth()
  const last = Math.max(first, end.getUTCFullYear() * 12 + end.getUTCMonth())
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const month = first + i
    return `${Math.floor(month / 12)}/${String((month % 12) + 1).padStart(2, '0')}`
  })
}

async function getJson(
  url: string,
  deps: SyncDeps,
  onStatus: (message: string) => void,
): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    let error: ChessComError
    let wait = BASE_DELAY_MS * 2 ** (attempt - 1)
    try {
      const response = await deps.fetch(url, {
        cache: 'no-cache',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      if (response.ok) {
        try {
          return await response.json()
        } catch (cause) {
          throw new ChessComError('Chess.com 傳回的資料讀不懂，晚點再試一次。', null, { cause })
        }
      }
      if (response.status === 429) {
        // 瀏覽器不一定讀得到跨網域的 Retry-After，讀不到就用遞增的等待時間
        wait = Math.max(wait, parseRetryAfter(response.headers.get('Retry-After'), deps.now()) ?? 0)
        if (wait > MAX_WAIT_MS) {
          throw new ChessComError(
            `Chess.com 要求等 ${Math.ceil(wait / 60_000)} 分鐘才能再抓，到時候再按一次。`,
            429,
          )
        }
        error = new ChessComError('Chess.com 說請求太頻繁，等幾分鐘再按一次。', 429)
      } else if (response.status >= 500) {
        error = new ChessComError(
          `Chess.com 的伺服器出狀況（HTTP ${response.status}），晚點再試。`,
          response.status,
        )
      } else {
        throw new ChessComError(
          `Chess.com 不接受這次請求（HTTP ${response.status}）。`,
          response.status,
        )
      }
    } catch (cause) {
      if (cause instanceof ChessComError) throw cause
      error = new ChessComError(
        '連不上 Chess.com。先確認網路有通；網路正常的話，可能是對方暫時擋住請求，晚點再試。',
        null,
        { cause },
      )
    }
    if (attempt === MAX_ATTEMPTS) throw error
    onStatus(
      `${error.status === 429 ? '請求太頻繁' : '沒抓到資料'}，${Math.ceil(wait / 1000)} 秒後重試（${attempt}/${MAX_ATTEMPTS - 1}）`,
    )
    await deps.sleep(wait)
  }
}

export interface SyncResult {
  added: number
  updated: number
  /** 欄位不完整、沒有存進來的筆數 */
  skipped: number
  /** 抓到哪個月失敗。前面的月份已經存好，後面的月份和積分沒有抓 */
  failure: { month: string; message: string } | null
  /** 對局都抓到了，只有積分失敗時才有 */
  statsError: string | null
}

/**
 * 補抓新對局和積分。請求一個接一個送，不並行。
 * 每抓完一個月就存檔，中途失敗時前面的月份不會白抓。
 */
export async function syncGames(
  onStatus: (message: string) => void = () => {},
  deps: SyncDeps = defaultDeps,
): Promise<SyncResult> {
  const newest = await newestGameTime(deps.now())
  if (newest === null) throw new ChessComError('本機還沒有對局資料，請先重新整理網頁。')

  const result: SyncResult = { added: 0, updated: 0, skipped: 0, failure: null, statsError: null }
  for (const month of monthsToFetch(newest, deps.now())) {
    onStatus(`正在抓 ${month} 的對局`)
    let games: unknown[]
    try {
      games = await getMonth(month, deps, onStatus)
    } catch (error) {
      if (!(error instanceof ChessComError)) throw error
      console.error(error)
      result.failure = { month, message: error.message }
      return result
    }
    const { valid, skipped } = splitGames(games, deps.now())
    if (skipped) console.warn(`${month} 有 ${skipped} 筆對局不完整，已略過`)
    const merged = await mergeGames(valid, 'api')
    result.added += merged.added
    result.updated += merged.updated
    result.skipped += skipped
    await deps.sleep(REQUEST_GAP_MS)
  }

  onStatus('正在更新積分')
  try {
    const stats = await getJson(`${API}/stats`, deps, onStatus)
    if (!isValidStats(stats)) throw new ChessComError('Chess.com 傳回的積分格式不對，晚點再試。')
    await saveStats(stats)
  } catch (error) {
    if (!(error instanceof ChessComError)) throw error
    console.error(error)
    result.statsError = error.message
  }
  await setLastSync(deps.now())
  return result
}

async function getMonth(
  month: string,
  deps: SyncDeps,
  onStatus: (message: string) => void,
): Promise<unknown[]> {
  let body: unknown
  try {
    body = await getJson(`${API}/games/${month}`, deps, onStatus)
  } catch (error) {
    // 這個月還沒有存檔時會回 404，當成沒有新對局
    if (error instanceof ChessComError && error.status === 404) return []
    throw error
  }
  const games = (body as { games?: unknown } | null)?.games
  if (!Array.isArray(games)) throw new ChessComError('Chess.com 傳回的對局格式不對，晚點再試。')
  return games
}
