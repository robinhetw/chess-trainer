import { describe, expect, it } from 'vitest'
import { FakeEngine } from '../engine/fakeEngine'
import { describeAnswer, describeLoss, judgeStored, judgeWithEngine } from './judge'
import type { Occurrence, Question } from './questions'
import { occurrence } from './testData'

const ask = (part: Partial<Occurrence> = {}, more: Occurrence[] = []): Question => {
  const main = occurrence(part)
  return {
    id: main.id, fen: main.fen, side: main.side, main, occurrences: [main, ...more], isMistake: true,
  }
}

describe('不用引擎就能判斷的', () => {
  it('最佳手對，和最佳手差 50 分整也對，差 51 分錯', () => {
    expect(judgeStored(ask(), 'g1f3')).toEqual({ correct: true, how: 'best' })
    expect(judgeStored(ask(), 'b1c3')).toMatchObject({ correct: true, how: 'near' })
    expect(judgeStored(ask(), 'f1c4')).toMatchObject({ correct: false, how: 'worse' })
  })

  it('以前走過的都算錯，別盤走的也算，就算它在前三名裡', () => {
    expect(judgeStored(ask(), 'd1h5')).toEqual({ correct: false, how: 'game' })
    const question = ask({}, [occurrence({ played: 'b1c3' })])
    expect(judgeStored(question, 'b1c3')).toEqual({ correct: false, how: 'game' })
  })

  it('直接將殺一定對', () => {
    const fen = '6k1/5ppp/8/8/8/8/8/RR4K1 w - - 0 1'
    const question = ask({ fen, best: 'a1a8', played: 'g1f1', lines: [] })
    expect(judgeStored(question, 'b1b8')).toEqual({ correct: true, how: 'best' })
  })

  it('執黑時分數反過來看', () => {
    const fen = occurrence().fen.replace(' w ', ' b ')
    const question = ask({
      fen, side: 'black', best: 'g8f6', played: 'd8h4',
      before: { type: 'cp', value: -40 },
      lines: [
        { move: 'b8c6', score: { type: 'cp', value: 0 } },
        { move: 'a7a6', score: { type: 'cp', value: 60 } },
      ],
    })
    expect(judgeStored(question, 'b8c6')?.correct).toBe(true)
    expect(judgeStored(question, 'a7a6')?.correct).toBe(false)
  })

  it('沒算過的回傳 null，交給引擎', () => {
    expect(judgeStored(ask(), 'a2a3')).toBeNull()
  })
})

describe('用引擎比', () => {
  const fen = occurrence().fen
  it('最佳手和這步用同一個深度，先清掉記憶', async () => {
    const engine = new FakeEngine((at) => (at === fen ? 60 : 20), { [fen]: ['g1f3'] })
    expect(await judgeWithEngine(engine, ask(), 'a2a3')).toMatchObject({ correct: true, how: 'near' })
    expect(engine.calls.map(({ options }) => options)).toEqual([
      { depth: 16, multiPv: 1, fresh: true },
      { depth: 16, searchMoves: ['a2a3'] },
    ])
  })
  it('差太多就錯；引擎這次覺得它最好就對', async () => {
    const engine = new FakeEngine((at) => (at === fen ? 60 : -200), { [fen]: ['g1f3'] })
    expect(await judgeWithEngine(engine, ask(), 'a2a3')).toMatchObject({ correct: false, how: 'worse' })
    expect(await judgeWithEngine(engine, ask(), 'g1f3')).toEqual({ correct: true, how: 'tied' })
  })
  it('引擎出錯就丟錯，不會當成答錯', async () => {
    const engine = { analyse: () => Promise.reject(new Error('dead')) }
    await expect(judgeWithEngine(engine, ask(), 'a2a3')).rejects.toThrow('dead')
    const silent = { analyse: async () => ({ fen, bestMove: null, terminal: null, lines: [] }) }
    await expect(judgeWithEngine(silent, ask(), 'a2a3')).rejects.toThrow('引擎沒有算出結果')
  })
})

describe('文字', () => {
  it('當時那步虧多少', () => {
    expect(describeLoss(occurrence())).toBe('少了 2.0 分，引擎評分從 +0.4 掉到 -1.6')
    const mated = occurrence({ after: { score: { type: 'mate', value: -2 } } })
    expect(describeLoss(mated)).toBe('引擎評分從 +0.4 掉到被 2 步殺')
  })
  it('這次的答案和最佳手比', () => {
    const say = (move: string, part = {}) => describeAnswer(judgeStored(ask(part), move)!, 'white')
    expect(say('b1c3')).toBe('和最佳手只差 0.5 分，也算對。引擎評分：你這步 -0.1，最佳手 +0.4。')
    expect(say('f1c4')).toBe('比最佳手差 0.5 分。引擎評分：你這步 -0.1，最佳手 +0.4。')
    const lines = [{ move: 'b1c3', score: { type: 'cp', value: 1700 } }]
    expect(say('b1c3', { before: { type: 'cp', value: 2500 }, lines })).toContain('兩步都是一面倒的局面，算對。')
    expect(say('b1c3', { before: { type: 'mate', value: 3 }, lines })).toBe(
      '引擎評分：你這步 +17.0，最佳手 3 步殺。',
    )
  })
})
