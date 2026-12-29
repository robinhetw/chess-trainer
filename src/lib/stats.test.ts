import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { seedGames } from '../testing'
import { summarize, summarizeAll } from './games'
import { accuracyTrend, openingLines, openingTally, reviewFirst, tally } from './stats'

const raw = seedGames()
const games = summarizeAll(raw)
const standard = games.filter((g) => g.isStandard)
const chess960 = games.filter((g) => g.rules === 'chess960')

describe('戰績', () => {
  it('標準棋與 Chess960 的勝敗和', () => {
    expect(tally(standard)).toEqual({ total: 88, win: 36, loss: 46, draw: 6 })
    expect(tally(chess960)).toEqual({ total: 31, win: 18, loss: 13, draw: 0 })
  })

  it('近 30 盤', () => {
    expect(tally(standard.slice(-30))).toEqual({ total: 30, win: 12, loss: 17, draw: 1 })
  })

  it('不是使用者的對局會略過', () => {
    const other = { ...raw[0], white: { ...raw[0].white, username: 'someone' } }
    expect(summarize(other)).toBeNull()
  })
})

describe('精準度', () => {
  it('盤數', () => {
    const count = (list: typeof games) => list.filter((g) => g.accuracy !== null).length
    expect([count(games), count(standard), count(chess960)]).toEqual([94, 68, 26])
  })

  it('取使用者自己那一方', () => {
    // 第一盤執白：自己 15.94，對手 53.2
    expect(games[0]).toMatchObject({ side: 'white', accuracy: 15.94 })
    const swapped = { ...raw[0], white: raw[0].black, black: raw[0].white }
    expect(summarize(swapped)).toMatchObject({ side: 'black', accuracy: 53.2 })
  })

  it('走勢只含標準棋，滿 10 盤才有平均', () => {
    const points = accuracyTrend(games)
    expect(points).toHaveLength(68)
    expect(points[8].rolling).toBeNull()
    const firstTen = points.slice(0, 10).reduce((sum, p) => sum + p.accuracy, 0) / 10
    expect(points[9].rolling).toBeCloseTo(firstTen)
  })

  it('建議復盤由低到高，不含 Chess960', () => {
    const list = reviewFirst(games, 5)
    expect(list.map((g) => g.accuracy)).toEqual([6.2, 7.25, 13.76, 15.94, 17.21])
    expect(list.every((g) => g.isStandard)).toBe(true)
  })
})

describe('開局', () => {
  it('已知的三條開局戰績', () => {
    expect(openingTally(games, 'white', ['d4', 'd5', 'e3'])).toEqual({
      total: 10, win: 2, loss: 7, draw: 1,
    })
    expect(openingTally(games, 'black', ['e4', 'e5', 'Nf3'])).toEqual({
      total: 20, win: 4, loss: 15, draw: 1,
    })
    expect(openingTally(games, 'black', ['e4', 'e5', 'Nf3', 'd6'])).toEqual({
      total: 7, win: 1, loss: 5, draw: 1,
    })
  })

  it('這三條都標成失分熱點', () => {
    const hotspots = (['white', 'black'] as const).flatMap((side) =>
      openingLines(games, side).filter((l) => l.isHotspot).map((l) => `${side} ${l.name}`),
    )
    expect(hotspots).toContain('white 1. d4 d5 2. e3')
    expect(hotspots).toContain('black 1. e4 e5 2. Nf3')
    expect(hotspots).toContain('black 1. e4 e5 2. Nf3 d6')
  })

  it('盤數不夠的不上榜', () => {
    const lines = [...openingLines(games, 'white'), ...openingLines(games, 'black')]
    expect(lines.every((l) => l.tally.total >= 5)).toBe(true)
  })
})

describe('著法解析', () => {
  it('標準棋的著法和 chess.js 讀出來的一致', { timeout: 30_000 }, () => {
    for (const game of raw.filter((g) => g.rules === 'chess')) {
      const chess = new Chess()
      chess.loadPgn(game.pgn!)
      expect(summarize(game)!.moves).toEqual(chess.history())
    }
  })

  it('Chess960 不解析著法，也不丟錯', () => {
    expect(chess960.every((g) => g.moves.length === 0)).toBe(true)
  })
})
