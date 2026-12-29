import { describe, expect, it } from 'vitest'
import { DAILY_QUESTIONS, DUE_LIMIT, keepPlan, makePlan, nextPlan, planStatus } from './daily'
import { practiceLine } from './openings'
import { buildPool, collectOccurrences } from './questions'
import { newQuestions } from './select'
import { EMPTY_PROGRESS, type Progress, recordAnswer } from './store'
import { byUrl, fixtureAnalyses, games } from './testData'

const TODAY = '2026-12-29'
const TOMORROW = '2026-12-30'
const pool = buildPool(
  games,
  new Map(fixtureAnalyses().map((row) => [row.gameUrl, collectOccurrences(byUrl.get(row.gameUrl)!, row)])),
)
const fresh = newQuestions(pool, EMPTY_PROGRESS).map((q) => q.id)
const wrong = (ids: string[], day: string, from: Progress = EMPTY_PROGRESS) =>
  ids.reduce((progress, id) => recordAnswer(progress, [id], false, day), from)
const status = (progress: Progress, day = TODAY) => planStatus(progress.plan!, pool, progress, day)
const withPlan = (progress: Progress, day = TODAY): Progress => ({
  ...progress, plan: makePlan(pool, games, progress, day),
})

describe('排今天要做的事', () => {
  it('第一天：5 題新的、一條黑榜開局、一盤復盤，題目不重複，10 到 15 分鐘', () => {
    const progress = withPlan(EMPTY_PROGRESS)
    const plan = progress.plan!
    expect(plan.mistakes).toHaveLength(DAILY_QUESTIONS)
    expect(plan.opening!.ids.some((id) => plan.mistakes.includes(id))).toBe(false)
    expect(pool.analysed.has(plan.review!)).toBe(true)
    const now = status(progress)
    expect(now.mistakes).toMatchObject({ due: 0, fresh: 5 })
    expect(now.minutes).toBeGreaterThanOrEqual(10)
    expect(now.minutes).toBeLessThanOrEqual(15)
    const top = practiceLine(pool, plan.opening!.side, plan.opening!.moves).list[0]
    expect(now.opening).toMatchObject({ focus: true, repeats: top.games })
    expect(new Set(now.mistakes.questions.map((q) => q.main.reason.category)).size).toBeGreaterThan(1)
  })

  it('到期的先排，不夠 5 題才用新題補；太多時最多 7 題', () => {
    const three = withPlan(wrong(fresh.slice(0, 3), '2026-12-28'))
    expect(three.plan!.mistakes.slice(0, 3).sort()).toEqual(fresh.slice(0, 3).sort())
    expect(status(three).mistakes).toMatchObject({ due: 3, fresh: 2 })
    const many = withPlan(wrong(fresh.slice(0, 12), '2026-12-28'))
    expect(status(many).mistakes).toMatchObject({ due: DUE_LIMIT, fresh: 0 })
  })

  it('同一天重排結果一樣；換一天才會變', () => {
    expect(makePlan(pool, games, EMPTY_PROGRESS, TODAY)).toEqual(makePlan(pool, games, EMPTY_PROGRESS, TODAY))
    const progress = withPlan(EMPTY_PROGRESS)
    expect(keepPlan(progress, TODAY)).toBe(true)
    expect(keepPlan(progress, TOMORROW)).toBe(false)
  })

  it('題目不夠又還沒開始做時可以重排，開始做了就不換', () => {
    const thin = { ...EMPTY_PROGRESS, plan: { day: TODAY, mistakes: fresh.slice(0, 1), opening: null, review: null } }
    expect(keepPlan(thin, TODAY)).toBe(false)
    expect(keepPlan(wrong(fresh.slice(0, 1), TODAY, thin), TODAY)).toBe(true)
    expect(nextPlan(pool, games, thin, TODAY)!.mistakes).toHaveLength(5)
    // 這台排不出更多題就留著原本的，兩台才不會輪流蓋掉對方的
    expect(nextPlan(buildPool(games, new Map()), games, thin, TODAY)).toBe(thin.plan)
    expect(nextPlan(pool, games, thin, TOMORROW)!.day).toBe(TOMORROW)
  })

  it('做一題少一題，全部做完就是做完；今天答錯的不會又排回今天', () => {
    let progress = withPlan(EMPTY_PROGRESS)
    const { mistakes, opening, review } = progress.plan!
    progress = wrong(mistakes.slice(0, 2), TODAY, progress)
    expect(status(progress).mistakes.left).toHaveLength(3)
    progress = wrong([...mistakes, ...opening!.ids], TODAY, progress)
    expect(status(progress)).toMatchObject({ done: false, minutes: 5 })
    progress = { ...progress, reviewed: { [review!]: TODAY } }
    expect(status(progress)).toMatchObject({ done: true, minutes: 0 })
    // 隔天：答錯的回來了，復盤換一盤，開局換沒做過的
    const next = withPlan(progress, TOMORROW)
    expect(status(next, TOMORROW).mistakes.due).toBe(7)
    expect(next.plan!.review).not.toBe(review)
    expect(next.plan!.opening?.ids.some((id) => opening!.ids.includes(id)) ?? false).toBe(false)
  })

  it('重新分析後不見的題目直接略過；什麼都沒有時也不會壞', () => {
    const progress = withPlan(EMPTY_PROGRESS)
    const gone = { ...progress, plan: { ...progress.plan!, mistakes: ['gone#1', ...progress.plan!.mistakes] } }
    expect(status(gone).mistakes.questions).toHaveLength(5)
    const empty = buildPool(games, new Map())
    const plan = makePlan(empty, games, EMPTY_PROGRESS, TODAY)
    expect(plan).toEqual({ day: TODAY, mistakes: [], opening: null, review: null })
    expect(planStatus(plan, empty, EMPTY_PROGRESS, TODAY)).toMatchObject({ done: true, opening: null, review: null })
  })
})
