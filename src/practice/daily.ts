import { reviewFirst } from '../lib/stats'
import type { GameSummary, Side } from '../types'
import { practiceLine, weakLines } from './openings'
import { type Pool, type Question, positionKey, questionIndex } from './questions'
import type { Day } from './schedule'
import { cardOf, dueQuestions, idsOf, newQuestions, pickNew } from './select'
import { type DailyPlan, type Progress, planSize } from './store'

/** 每天的錯題湊到這麼多；到期的比較多時，最多排到 DUE_LIMIT，其他的留到明天 */
export const DAILY_QUESTIONS = 5
export const DUE_LIMIT = 7
const DAILY_OPENING = 2
/** 先從最近這麼多盤有精準度的棋裡挑來復盤 */
const RECENT_GAMES = 10

const MINUTES_PER_QUESTION = 1
const MINUTES_PER_REVIEW = 5

function pickReview(games: GameSummary[], { analysed }: Pool, progress: Progress) {
  const ready = games.filter(
    (game) =>
      game.isStandard && game.accuracy !== null && analysed.has(game.url) && !progress.reviewed[game.url],
  )
  return reviewFirst(ready.slice(-RECENT_GAMES), 1)[0]?.url ?? null
}

/** 排今天要做的事。順序：到期的錯題、開局弱點、再用新題補滿。games 由舊到新。 */
export function makePlan(
  pool: Pool,
  games: GameSummary[],
  progress: Progress,
  today: Day,
): DailyPlan {
  const due = dueQuestions(pool, progress, today).slice(0, DUE_LIMIT)
  const taken = new Set(due)

  let opening: DailyPlan['opening'] = null
  for (const { side, moves } of weakLines(games)) {
    const { list } = practiceLine(pool, side, moves)
    const picked = list
      .map(({ question }) => question)
      .filter((question) => !taken.has(question) && !cardOf(progress, question))
      .slice(0, DAILY_OPENING)
    if (!picked.length) continue
    opening = { side, moves, ids: picked.map((question) => question.id) }
    picked.forEach((question) => taken.add(question))
    break
  }

  const fresh = pickNew(
    newQuestions(pool, progress).filter((question) => !taken.has(question)),
    pool,
    Math.max(0, DAILY_QUESTIONS - due.length),
  )
  return {
    day: today,
    mistakes: [...due, ...fresh].map((question) => question.id),
    opening,
    review: pickReview(games, pool, progress),
  }
}

/**
 * 同一天沿用排好的，不會越做越多，也不會重新整理就換題。
 * 只有當初題目不夠、又還沒開始做時才重排，例如排的時候分析結果還沒載入完。
 */
export function keepPlan(progress: Progress, today: Day): boolean {
  const { plan } = progress
  if (plan?.day !== today) return false
  const started = progress.log.some((row) => row.day === today) || Object.values(progress.reviewed).includes(today)
  return started || plan.mistakes.length >= DAILY_QUESTIONS
}

/** 今天該用的安排。同一天只有排得出更多題才換，兩台裝置才不會輪流蓋掉對方的。 */
export function nextPlan(pool: Pool, games: GameSummary[], progress: Progress, today: Day): DailyPlan | null {
  const { plan } = progress
  if (keepPlan(progress, today)) return plan
  const next = makePlan(pool, games, progress, today)
  return plan?.day === today && planSize(next) <= planSize(plan) ? plan : next
}

export interface TaskStatus {
  /** 還找得到的題目，照排好的順序 */
  questions: Question[]
  /** 今天還沒答的 */
  left: Question[]
}

export interface PlanStatus {
  mistakes: TaskStatus & { due: number; fresh: number }
  /** focus：第一題就是這條開局最常走錯的那個局面，repeats 是走錯了幾盤 */
  opening: (TaskStatus & { side: Side; moves: string[]; focus: boolean; repeats: number }) | null
  review: { game: GameSummary; done: boolean } | null
  /** 還沒做的大概要幾分鐘 */
  minutes: number
  done: boolean
}

export function planStatus(
  plan: DailyPlan,
  pool: Pool,
  progress: Progress,
  today: Day,
): PlanStatus {
  const index = questionIndex(pool.questions)
  const status = (ids: string[]): TaskStatus => {
    // 重新分析後，有些題目可能已經不算失誤
    const questions = [...new Set(ids.map((id) => index.get(id)).filter((q) => q !== undefined))]
    return { questions, left: questions.filter((q) => cardOf(progress, q)?.last !== today) }
  }
  const mistakes = status(plan.mistakes)
  /** 今天以前就做過的是複習，其他是新題 */
  const seen = new Set(progress.log.filter((row) => row.day < today).flatMap((row) => [row.id, row.position]))
  const due = mistakes.questions.filter((q) => [positionKey(q.fen), ...idsOf(q)].some((key) => seen.has(key))).length

  let opening: PlanStatus['opening'] = null
  if (plan.opening) {
    const { side, moves, ids } = plan.opening
    const task = status(ids)
    const top = practiceLine(pool, side, moves).list[0]
    if (task.questions.length) {
      const focus = top?.question === task.questions[0]
      opening = { ...task, side, moves, focus, repeats: focus ? top.games : 0 }
    }
  }

  const game = plan.review ? pool.games.get(plan.review) : undefined
  const review = game ? { game, done: progress.reviewed[game.url] !== undefined } : null
  const questionsLeft = mistakes.left.length + (opening?.left.length ?? 0)
  const minutes =
    questionsLeft * MINUTES_PER_QUESTION + (review && !review.done ? MINUTES_PER_REVIEW : 0)
  return {
    mistakes: { ...mistakes, due, fresh: mistakes.questions.length - due },
    opening,
    review,
    minutes,
    done: minutes === 0,
  }
}
