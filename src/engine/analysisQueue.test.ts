import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { summarizeAll } from '../lib/games'
import { db, mergeGames } from '../store/db'
import { seedGames } from '../testing'
import { AnalysisQueue } from './analysisQueue'
import { FakeEngine } from './fakeEngine'

const all = summarizeAll(seedGames())
const short = all.filter((g) => g.isStandard && g.moves.length < 24).map((g) => g.url)
const chess960 = all.find((g) => !g.isStandard)!.url

function setup(prepare: (engine: FakeEngine) => void = () => {}) {
  const engines: FakeEngine[] = []
  const queue = new AnalysisQueue(() => {
    const engine = new FakeEngine((fen) => fen.length * 7)
    prepare(engine)
    engines.push(engine)
    return engine
  })
  return { queue, engines }
}
const stored = async () => (await db.analyses.toArray()).map((a) => a.gameUrl).sort()

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await Promise.all(db.tables.map((table) => table.clear()))
  await mergeGames(seedGames(), 'bundle')
})

describe('AnalysisQueue', () => {
  it('一盤接一盤跑，只開一個引擎，跑完就關掉', async () => {
    const { queue, engines } = setup()
    const seen = new Set<string>()
    queue.subscribe(() => queue.getState().current && seen.add(queue.getState().current!.url))
    queue.add(short.slice(0, 3))
    queue.add([short[0], short[3]])
    await queue.idle()
    expect([...seen]).toEqual(short.slice(0, 4))
    expect(engines).toHaveLength(1)
    expect(engines[0].disposed).toBe(true)
    expect(await stored()).toEqual(short.slice(0, 4).sort())
    expect(queue.getState()).toMatchObject({ current: null, added: 4, done: 4, failures: [] })
    queue.dismiss()
    expect(queue.getState().done).toBe(0)
  })

  it('跳過 Chess960 和分析過的；指定重新分析時才重跑，錯題卡不會變多', async () => {
    const { queue, engines } = setup()
    queue.add([short[0]])
    await queue.idle()
    const cards = await db.mistakes.toArray()
    queue.add([short[0], chess960, short[1]])
    await queue.idle()
    expect(queue.getState()).toMatchObject({ done: 1, skipped: 2, failures: [] })
    expect(engines[1].calls.length).toBeGreaterThan(0)
    queue.add([short[0]], { force: true })
    await queue.idle()
    expect(queue.getState()).toMatchObject({ done: 1, skipped: 0 })
    expect(await db.mistakes.where('gameUrl').equals(short[0]).toArray()).toEqual(cards)
  })

  it('一盤失敗不影響後面的，原始錯誤不會出現在畫面上', async () => {
    const { queue } = setup((engine) => {
      const analyse = engine.analyse.bind(engine)
      let count = 0
      engine.analyse = (fen, options) =>
        ++count === 3 ? Promise.reject(new TypeError('boom')) : analyse(fen, options)
    })
    queue.add([short[0], 'https://x/none', short[1]])
    await queue.idle()
    expect(queue.getState()).toMatchObject({
      done: 1,
      failures: [
        { url: short[0], message: '分析到一半出錯。' },
        { url: 'https://x/none', message: '找不到這盤對局。' },
      ],
    })
    expect(await stored()).toEqual([short[1]])
  })

  it('全部取消：做到一半的不存，之後可以再開始', async () => {
    const { queue, engines } = setup((engine) => {
      const analyse = engine.analyse.bind(engine)
      engine.analyse = (fen, options) => {
        engine.hang = engine.calls.length === 5
        return analyse(fen, options)
      }
    })
    queue.add(short.slice(0, 2))
    await vi.waitFor(() => expect(engines[0].hang).toBe(true))
    queue.cancel()
    expect(queue.getState()).toMatchObject({ pending: [], current: { stopping: true } })
    // 還在停的時候就再按開始，會接在後面跑
    engines[0].calls = Array.from({ length: 9 }) as never
    queue.add([short[0]])
    await queue.idle()
    expect(engines[0].cancels).toBe(1)
    expect(await stored()).toEqual([short[0]])
    expect(queue.getState()).toMatchObject({ done: 1, failures: [], cancelled: true })
  })

  it('只取消其中一盤，其他的繼續', async () => {
    const { queue } = setup()
    queue.add(short.slice(0, 3))
    queue.cancel(short[0])
    queue.cancel(short[1])
    await queue.idle()
    expect(await stored()).toEqual([short[2]])
  })
})
