import 'fake-indexeddb/auto'
import { Chess } from 'chess.js'
import { expect, it } from 'vitest'
import { moveSound } from '../lib/sound'
import { demoSteps, storedReply } from './demo'
import { buildPool, collectOccurrences } from './questions'
import { byUrl, fixtureAnalyses, games } from './testData'

const analyses = fixtureAnalyses()
const pool = buildPool(games, new Map(analyses.map((row) => [row.gameUrl, collectOccurrences(byUrl.get(row.gameUrl)!, row)])))
const mistakes = pool.questions.filter((q) => q.isMistake)

it('每一題當時走錯的那步，都演得出對手怎麼應對', () => {
  for (const question of mistakes) {
    const { played } = question.main
    const steps = demoSteps(question.fen, played, storedReply(question, analyses, played))
    expect(steps[0].uci).toBe(played)
    expect(steps.length).toBeLessThanOrEqual(7)
    // 走完就將死或和棋的沒有後續
    if (!steps[0].over) expect(steps[1].side).not.toBe(question.side)
  }
})

it('引擎看過的別步也有後續；沒看過的只演那一步', () => {
  // 測試資料沒有存前三名的分析線，自己放一條
  const question = mistakes[0]
  const { gameUrl, ply, fen, played, best } = question.main
  const move = new Chess(fen).moves({ verbose: true }).map((one) => one.lan).find((uci) => uci !== played && uci !== best)!
  const row = structuredClone(analyses.find((one) => one.gameUrl === gameUrl)!)
  const line = { rank: 2, depth: 16, moves: [move, 'a7a6'], score: { type: 'cp' as const, value: 0 } }
  row.marks.find((mark) => mark.ply === ply)!.topLines = [line]
  expect(storedReply(question, [row], move)).toEqual(['a7a6'])
  expect(storedReply(question, analyses, 'a1a1')).toEqual([])
  expect(demoSteps(fen, move, [])).toHaveLength(1)
})

it('聲音：將軍優先，再來是吃子', () => {
  expect(['Nf3', 'exd5', 'Qxf7+', 'Qh5#', 'O-O'].map(moveSound)).toEqual(['move', 'capture', 'check', 'check', 'move'])
})
