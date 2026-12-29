import { describe, expect, it } from 'vitest'
import { explain } from '../lib/explain'
import { summarizeAll } from '../lib/games'
import { seedGames } from '../testing'
import type { GameAnalysis } from '../types'
import { compactAnalysis, formatBundle, planBatch } from './batch'
import { FakeEngine } from './fakeEngine'
import { analyseGame, isCurrent, replay } from './gameAnalyzer'
import { describeMark } from './lines'

const games = summarizeAll(seedGames())
const standard = games.filter((game) => game.isStandard)
const id = (url: string) => url.split('/').at(-1)!
const analyse = (index: number) => analyseGame(standard[index], new FakeEngine((fen) => fen.length * 7))

describe('planBatch', () => {
  it('只跑標準棋，指定的先跑，其他由新到舊', () => {
    const first = [id(standard[3].url), 'not-here', id(standard[1].url)]
    const { todo, done } = planBatch(games, [], { first })
    expect(done).toEqual([])
    expect(todo).toHaveLength(88)
    expect(new Set(todo.map((game) => game.url)).size).toBe(88)
    expect(todo.slice(0, 2)).toEqual([standard[3], standard[1]])
    const times = todo.slice(2).map((game) => game.endTime)
    expect(times).toEqual([...times].sort((a, b) => b - a))
  })

  it('跳過還能用的；版本、執棋方或棋譜不同的重跑，存檔裡也不留', async () => {
    const saved = await Promise.all([0, 1, 2, 3].map(analyse))
    saved[1] = { ...saved[1], version: 2 }
    saved[2] = { ...saved[2], side: saved[2].side === 'white' ? 'black' : 'white' }
    saved[3] = { ...saved[3], moves: saved[3].moves.slice(1) }
    const { todo, done } = planBatch(games, saved)
    expect(done).toEqual([saved[0]])
    expect(todo).toHaveLength(87)
    expect(todo).not.toContain(standard[0])
  })

  it('可以指定對局和盤數；找不到或 Chess960 的會說', () => {
    const ids = [id(standard[5].url), id(standard[2].url), id(standard[9].url)]
    expect(planBatch(games, [], { ids, limit: 2 }).todo).toEqual([standard[5], standard[2]])
    const chess960 = id(games.find((game) => !game.isStandard)!.url)
    expect(() => planBatch(games, [], { ids: [chess960, '1'] })).toThrow(`${chess960}、1`)
  })
})

it('存檔縮小之後，說明和可不可以用的判斷都不變，再讀回來也一樣', async () => {
  const game = standard.find((g) => g.moves.length > 20)!
  const analysis = await analyseGame(game, new FakeEngine((fen) => (fen.length % 5) * 200 - 400))
  expect(analysis.marks.length).toBeGreaterThan(0)
  const text = ({ marks }: GameAnalysis) => {
    const { fens, moves } = replay(game)
    return marks.map((mark) => explain(mark, describeMark(mark, fens[mark.ply - 1], moves[mark.ply - 1].uci)))
  }
  const small = compactAnalysis(analysis)
  expect(text(small)).toEqual(text(analysis))
  expect(isCurrent(small, game)).toBe(true)
  const other = { ...small, gameUrl: 'https://a' }
  expect(JSON.parse(formatBundle([small, other]))).toEqual({ analyses: [other, small] })
  expect(JSON.parse(formatBundle([]))).toEqual({ analyses: [] })
})
