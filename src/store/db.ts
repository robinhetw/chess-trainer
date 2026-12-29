import Dexie, { type Table } from 'dexie'
import { UserError } from '../lib/errors'
import { isValidGame, isValidStats, splitGames } from '../lib/validate'
import type { ApiGame, MistakeCard, ProfileStats, SrsState } from '../types'

interface Setting {
  key: string
  value: unknown
}

class ChessDb extends Dexie {
  games!: Table<ApiGame, string>
  mistakes!: Table<MistakeCard, string>
  srs!: Table<SrsState, string>
  settings!: Table<Setting, string>

  constructor() {
    super('chess-trainer')
    this.version(1).stores({
      games: 'url, end_time',
      mistakes: 'id, gameUrl',
      srs: 'cardId, dueAt',
      settings: 'key',
    })
  }
}

export const db = new ChessDb()

export interface MergeResult {
  added: number
  updated: number
}

/**
 * 依 url 合併對局，重複執行結果不變，也不會動到錯題、複習進度和設定。
 * - 'api'：剛抓到的資料比較新，蓋過舊欄位。
 * - 'bundle'：網站內建資料可能比本機舊，只補本機缺的欄位。
 * 本機那筆如果是壞的，兩種來源都會直接換掉它。
 */
export async function mergeGames(
  incoming: ApiGame[],
  source: 'api' | 'bundle',
): Promise<MergeResult> {
  return db.transaction('rw', db.games, async () => {
    const byUrl = new Map(incoming.map((game) => [game.url, game]))
    const games = [...byUrl.values()]
    const existing = await db.games.bulkGet(games.map((g) => g.url))
    const writes: ApiGame[] = []
    let added = 0
    games.forEach((game, i) => {
      const old = existing[i]
      if (!old) {
        added++
        writes.push(game)
        return
      }
      const merged = !isValidGame(old)
        ? game
        : source === 'api'
          ? { ...old, ...game }
          : { ...game, ...old }
      if (!sameContent(old, merged)) writes.push(merged)
    })
    await db.games.bulkPut(writes)
    return { added, updated: writes.length - added }
  })
}

function sameContent(a: ApiGame, b: ApiGame): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof ApiGame>
  return [...keys].every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]))
}

export async function newestGameTime(): Promise<number | null> {
  const newest = await db.games.orderBy('end_time').reverse().filter(isValidGame).first()
  return newest?.end_time ?? null
}

const STATS_KEY = 'profileStats'
const LAST_SYNC_KEY = 'lastSyncAt'

export async function getStats(): Promise<ProfileStats | null> {
  const value = (await db.settings.get(STATS_KEY))?.value
  return isValidStats(value) ? value : null
}

/** 積分資料沒有版本號，用裡面最晚的日期判斷新舊，舊的不會蓋掉新的。 */
export async function saveStats(stats: ProfileStats): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const current = await getStats()
    if (current && latestDate(current) > latestDate(stats)) return
    await db.settings.put({ key: STATS_KEY, value: stats })
  })
}

function latestDate(stats: ProfileStats): number {
  return Math.max(
    0,
    ...[stats.chess_daily, stats.chess960_daily, stats.chess_rapid].map((s) => s?.last?.date ?? 0),
    stats.tactics?.highest?.date ?? 0,
    stats.tactics?.lowest?.date ?? 0,
  )
}

export async function getLastSync(): Promise<number | null> {
  return ((await db.settings.get(LAST_SYNC_KEY))?.value as number | undefined) ?? null
}

export async function setLastSync(time: number): Promise<void> {
  await db.settings.put({ key: LAST_SYNC_KEY, value: time })
}

async function fetchBundled(name: string): Promise<unknown> {
  // no-cache：每次都問伺服器有沒有新版，沒變就只回 304
  const response = await fetch(`${import.meta.env.BASE_URL}data/${name}`, { cache: 'no-cache' })
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`)
  return response.json()
}

export interface ImportResult extends MergeResult {
  statsLoaded: boolean
}

/**
 * 每次開網頁都把內建資料併進來，週更後的新對局才會出現。
 * 積分讀不到不影響對局；對局讀不到才算失敗。
 */
export async function importBundledData(): Promise<ImportResult> {
  const [result, statsLoaded] = await Promise.all([importGames(), importStats()])
  return { ...result, statsLoaded }
}

async function importGames(): Promise<MergeResult> {
  let games: unknown
  try {
    games = ((await fetchBundled('robintwno1_all_games.json')) as { games?: unknown } | null)?.games
  } catch (cause) {
    throw new UserError('網站的對局檔案讀不到，可能是網路不穩。', { cause })
  }
  if (!Array.isArray(games)) throw new UserError('網站的對局檔案格式不對。')
  const { valid, skipped } = splitGames(games)
  if (skipped) console.warn(`內建資料有 ${skipped} 筆對局不完整，已略過`)
  return mergeGames(valid, 'bundle')
}

async function importStats(): Promise<boolean> {
  try {
    const stats = await fetchBundled('profile_stats.json')
    if (!isValidStats(stats)) throw new Error('profile_stats.json: invalid format')
    await saveStats(stats)
    return true
  } catch (error) {
    console.error(error)
    return false
  }
}
