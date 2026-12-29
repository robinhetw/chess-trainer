import { describe, expect, it } from 'vitest'
import type { GameSummary } from '../types'
import { openingPath, practiceLine, weakLines } from './openings'
import { type Occurrence, buildPool } from './questions'
import { games, occurrence } from './testData'

const LINE = ['e4', 'e5', 'Nf3']
const own = games.filter(
  (g) => g.isStandard && g.side === 'black' && LINE.every((move, i) => g.moves[i] === move),
)
const outside = games.find((g) => g.isStandard && g.side === 'black' && g.moves[1] !== 'e5')!
const at = (game: GameSummary, ply: number, position: string, part: Partial<Occurrence> = {}) =>
  occurrence({ gameUrl: game.url, side: 'black', ply, fen: `${position} b - - 0 1`, ...part })
const poolOf = (list: Occurrence[]) => {
  const byGame = new Map<string, Occurrence[]>()
  for (const one of list) byGame.set(one.gameUrl, [...(byGame.get(one.gameUrl) ?? []), one])
  return buildPool(games, byGame)
}

describe('一條開局裡最常走錯的局面', () => {
  it('走錯的盤數多的在前面，一樣多就看虧多少；別條開局和 12 步以後的不算', () => {
    const pool = poolOf([
      at(own[0], 4, 'often', { severity: null, drop: 60 }),
      at(own[1], 4, 'often', { severity: null, drop: 60 }),
      at(own[0], 8, 'big', { drop: 500 }),
      at(own[1], 10, 'small', { drop: 160 }),
      at(outside, 10, 'small', { drop: 900 }),
      at(outside, 6, 'elsewhere'),
      at(own[2], 26, 'late', { drop: 900 }),
    ])
    const practice = practiceLine(pool, 'black', LINE)
    expect(practice.list.map((row) => [row.question.fen.split(' ')[0], row.games])).toEqual([
      ['often', 2], ['big', 1], ['small', 1],
    ])
    expect(practice).toMatchObject({ total: own.length, analysed: 3 })
  })

  it('同一盤重複走到同一個局面只算一盤', () => {
    const pool = poolOf([at(own[0], 6, 'same'), at(own[0], 10, 'same')])
    expect(practiceLine(pool, 'black', LINE).list[0].games).toBe(1)
  })

  it('沒有證據就是空的，不硬湊', () => {
    expect(practiceLine(poolOf([]), 'black', LINE)).toMatchObject({ total: own.length, analysed: 0, list: [] })
    expect(practiceLine(poolOf([]), 'white', ['h4', 'h5'])).toMatchObject({ total: 0, list: [] })
  })
})

it('黑榜雙方都有，由差到好；網址帶得回原本的著法', () => {
  const lines = weakLines(games)
  expect(lines.length).toBeGreaterThan(3)
  expect(new Set(lines.map((line) => line.side)).size).toBe(2)
  expect(lines.map((l) => l.line.score)).toEqual(lines.map((l) => l.line.score).sort((a, b) => a - b))
  expect(lines.some((l) => l.side === 'black' && l.moves.join(' ') === LINE.join(' '))).toBe(true)
  const search = new URLSearchParams(openingPath('black', LINE).split('?')[1])
  expect(search.get('line')).toBe('e4 e5 Nf3')
})
