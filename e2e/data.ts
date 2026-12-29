import { seedGames, seedStats } from '../src/testing'

/** 代替 public/data/ 的假資料：seed 的 119 盤，沒有預先分析過的結果。 */
export function bundledData(url: string): unknown {
  if (url.includes('profile_stats')) return seedStats()
  if (url.includes('analyses')) return { analyses: [] }
  return { games: seedGames() }
}
