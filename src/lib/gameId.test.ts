import { expect, it } from 'vitest'
import { seedGames } from '../testing'
import { gameId, gameUrl } from './gameId'

it('每盤都能轉過去再轉回來，而且不用另外跳脫字元', () => {
  const urls = [...seedGames().map((g) => g.url), 'https://x/棋?a=1#b', 'https://www.chess.com/game/9']
  for (const url of urls) {
    expect(gameId(url)).toMatch(/^[\w-]+$/)
    expect(gameUrl(gameId(url))).toBe(url)
  }
  expect(gameId('https://www.chess.com/game/daily/123')).toBe('daily-123')
})

it('看不懂的代號回傳 null', () => {
  for (const id of ['', 'abc', 'daily-', 'url_%%%']) expect(gameUrl(id)).toBeNull()
})
