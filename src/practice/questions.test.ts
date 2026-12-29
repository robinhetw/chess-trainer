import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { replay } from '../engine/gameAnalyzer'
import { buildPool, collectOccurrences, questionIndex } from './questions'
import { analysisOf, byUrl, fixtureAnalyses, gameOf, games, occurrence } from './testData'

const white = gameOf('287374736')

describe('從分析結果收題', () => {
  it('17 盤真實分析：自己的失誤和嚴重失誤全收，一個不多、一個不少', () => {
    for (const analysis of fixtureAnalyses()) {
      const game = byUrl.get(analysis.gameUrl)!
      const { fens, moves } = replay(game)
      const found = collectOccurrences(game, analysis).filter((one) => one.severity)
      const expected = analysis.marks.filter((m) => m.side === game.side && m.severity !== 'inaccuracy')
      expect(found.map((one) => one.ply)).toEqual(expected.map((mark) => mark.ply))
      for (const one of found) {
        expect(one.id).toBe(`${game.url}#${one.ply}`)
        expect(one.fen).toBe(fens[one.ply - 1])
        expect(one.played).toBe(moves[one.ply - 1].uci)
        expect(one.drop).toBeGreaterThanOrEqual(150)
      }
    }
  })

  it('對手的失誤、還大幅領先而降成小失誤的，都不收', () => {
    const analysis = analysisOf(white, [
      { ply: 5, best: 'g1f3', drop: 200, mark: { severity: 'inaccuracy' } },
      { ply: 6, best: 'g8f6', drop: 400, mark: { side: 'black' } },
      // 降級降到沒有標記的
      { ply: 7, best: 'g1f3', drop: 90 },
    ])
    expect(collectOccurrences(white, analysis)).toEqual([])
  })

  it('開局裡差超過 50 分的另外收，不算失誤；50 分整和 12 步以後的不收', () => {
    const long = games.find((g) => g.isStandard && g.side === 'white' && g.moves.length > 60)!
    const { fens } = replay(long)
    const other = (ply: number) => {
      const [first, second] = legalMoves(fens[ply - 1])
      return first === replay(long).moves[ply - 1].uci ? second : first
    }
    const analysis = analysisOf(long, [
      { ply: 3, best: other(3), drop: 60 },
      { ply: 5, best: other(5), drop: 50 },
      { ply: 7, best: other(7), drop: 100, mark: { severity: 'inaccuracy' } },
      { ply: 25, best: other(25), drop: 60 },
    ])
    const found = collectOccurrences(long, analysis)
    expect(found.map((one) => [one.ply, one.severity])).toEqual([[3, null], [7, null]])
    expect(found[0].reason.category).toBe('opening')
  })
})

describe('合併同一個局面', () => {
  const [oldGame, midGame, newGame] = games.filter((game) => game.isStandard).slice(-3)
  const at = (gameUrl: string, part = {}) => occurrence({ gameUrl, ...part })

  it('不同盤下到同一個局面合成一題，回合數不同也算；id 用最早那次', () => {
    const later = at(newGame.url, { ply: 7, fen: occurrence().fen.replace('0 2', '3 4') })
    const { questions } = buildPool(games, new Map([
      [newGame.url, [later]],
      [oldGame.url, [at(oldGame.url)]],
      [midGame.url, [at(midGame.url, { fen: occurrence().fen.replace(' w ', ' b ') })]],
    ]))
    expect(questions).toHaveLength(2)
    const merged = questions.find((q) => q.occurrences.length === 2)!
    expect(merged.id).toBe(`${oldGame.url}#5`)
    expect(merged.main).toBe(later)
    expect(questionIndex(questions).get(later.id)).toBe(merged)
  })

  it('最近一次只是小偏離時，拿最近的失誤來出題', () => {
    const { questions, analysed } = buildPool(games, new Map([
      [oldGame.url, [at(oldGame.url)]],
      [newGame.url, [at(newGame.url, { severity: null })]],
      [midGame.url, []],
    ]))
    expect(questions[0].main.gameUrl).toBe(oldGame.url)
    expect(questions[0].isMistake).toBe(true)
    expect(analysed.size).toBe(3)
  })
})

function legalMoves(fen: string): string[] {
  return new Chess(fen).moves({ verbose: true }).map((move) => move.lan)
}
