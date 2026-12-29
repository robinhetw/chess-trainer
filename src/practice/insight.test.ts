import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { playLine } from '../engine/lines'
import { buildLine, describeGap, describeResult, describeStep } from './insight'
import { buildPool, collectOccurrences } from './questions'
import { byUrl, fixtureAnalyses, games } from './testData'

const say = (fen: string, ...moves: string[]) => {
  const steps = playLine(fen, moves)
  return describeStep(steps.at(-2)?.fen ?? fen, steps.at(-1)!, steps.at(-2))
}

/** 使用者問的那題：先吃象，再閃擊皇后，最後拿到城堡 */
const FORK = 'r3k1nr/3p4/b4qN1/p1pPbp1p/1nB1p1p1/1PN1P3/1BP1QPPP/1R3RK1 w kq - 2 19'
const BEST = 'g6e5 f6e5 c3b5 e5b8 b2h8 d7d6 b5c3 e8e7 c4a6 g8f6 h8f6 e7f6'.split(' ')
const PLAYED = 'g6h8 e5c3 b2c3 f6c3 h8g6 a5a4 b1a1 a6c4 e2c4 c3c4 b3c4 a4a3 f1c1'.split(' ')

describe('一步棋的說明', () => {
  it('使用者問的 Nxe5：吃、吃回來、閃擊，後面還有城堡', () => {
    const { steps, notes } = buildLine(FORK, BEST)
    expect(steps.map((step) => step.san)).toEqual(['Nxe5', 'Qxe5', 'Nb5', 'Qb8', 'Bxh8'])
    expect(notes[0].text).toContain('用馬吃掉象')
    expect(notes[1].text).toContain('用皇后吃回來')
    expect(notes[2].text).toBe('馬一讓開，後面的象就攻擊皇后，皇后後面還有城堡（閃擊）。')
    expect(notes[2].arrows).toEqual([{ from: 'b2', to: 'e5' }, { from: 'e5', to: 'h8' }])
    expect(notes[3].text).toBe('皇后被攻擊，先移開。')
    expect(notes[4].text).toContain('用象吃掉城堡')
  })

  it('一次攻擊兩個子、牽制、將殺', () => {
    expect(say('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7').text).toBe('馬同時攻擊城堡和王（一次攻擊兩個子）。')
    expect(say('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'f1b5').text).toContain('牽制馬，它後面是王')
    expect(say('6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1', 'a1a8').text).toBe('將殺。')
  })

  it('同時攻擊兩個一樣的子，寫成兩個，不重複念', () => {
    expect(say('r3r1k1/8/8/3N4/8/8/8/6K1 w - - 0 1', 'd5c7').text).toBe('馬同時攻擊兩個城堡（一次攻擊兩個子）。')
  })

  it('有保護的不說攻擊；走過去會被白吃的也不說；看不出來就不說', () => {
    // d5 的馬有兵保護，城堡去攻擊不划算
    expect(say('4k3/8/4p3/3n4/8/8/8/R3K3 w - - 0 1', 'a1d1').text).toBe('')
    // 馬走到 c7 同時看到兩個城堡，但會被 d8 的皇后白吃
    expect(say('r2qr1k1/8/8/3N4/8/8/8/6K1 w - - 0 1', 'd5c7').text).toBe('')
    expect(say('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', 'e2e3')).toEqual({ text: '', arrows: [] })
  })
})

it('比較兩種走法：講得出各吃到什麼、差多少', () => {
  const [best, played] = [buildLine(FORK, BEST), buildLine(FORK, PLAYED)]
  expect(describeResult(best)).toBe('吃到一個城堡和一隻象，被吃掉一隻馬，子力分多 5（走到 Bxh8）。')
  const cp = (value: number) => ({ type: 'cp' as const, value })
  expect(describeGap(best, best, { best: cp(100), other: cp(-50) }, 'white')).toContain('差在局面')
  expect(describeResult(played)).toMatch(/子力分多 2|算不準/)
})

it('真實對局的每一步：箭頭指的都是真的吃得到的子，說明不會壞掉', () => {
  const analyses = [...fixtureAnalyses(), ...fixtureAnalyses('public/data/analyses.json')].filter((row) => byUrl.has(row.gameUrl))
  const pool = buildPool(games, new Map(analyses.map((row) => [row.gameUrl, collectOccurrences(byUrl.get(row.gameUrl)!, row)])))
  const marks = new Map(analyses.flatMap((row) => row.marks.map((mark) => [`${row.gameUrl}#${mark.ply}` as string, mark] as const)))
  let checked = 0
  for (const { id, fen, main } of pool.questions) {
    const mark = marks.get(id)
    if (!mark) continue
    for (const moves of [mark.bestPv, [main.played, ...mark.punishPv]]) {
      const { steps, notes } = buildLine(fen, moves)
      expect(notes).toHaveLength(steps.length)
      notes.forEach((note, i) => {
        expect(note.text).not.toMatch(/undefined|，，|，。/)
        const board = new Chess(steps[i].fen)
        const color = steps[i].side === 'white' ? 'w' : 'b'
        for (const { from, to } of note.arrows) {
          const [a, b] = [board.get(from as 'a1'), board.get(to as 'a1')]
          expect(b && b.color !== color).toBe(true)
          // 自己的子出發的箭頭，要真的攻擊得到；對手的子出發的是「後面還有」
          if (a!.color === color) {
            expect(board.attackers(to as 'a1', color)).toContain(from)
            checked++
          }
        }
      })
    }
  }
  expect(checked).toBeGreaterThan(300)
})
