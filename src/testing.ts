import { readFileSync } from 'node:fs'
import type { ApiGame, ProfileStats } from './types'

// 測試一律讀 seed/。public/data/ 會跟著每週同步變動，盤數不固定。
const read = <T>(name: string): T => JSON.parse(readFileSync(`seed/${name}`, 'utf8')) as T

export const seedGames = (): ApiGame[] =>
  read<{ games: ApiGame[] }>('robintwno1_all_games.json').games
export const seedStats = (): ProfileStats => read('profile_stats.json')
