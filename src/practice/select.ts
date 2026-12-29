import { type Pool, type Question, positionKey } from './questions'
import type { Category } from './reasons'
import { type Day, isDue } from './schedule'
import { type Progress, findCard } from './store'

/** 新題一次出這麼多 */
export const NEW_AT_ONCE = 5

/** 失誤的重要程度每過半年打對折 */
const HALF_LIFE_SECONDS = 182 * 24 * 60 * 60

export const idsOf = (question: Question): string[] => [
  question.id,
  ...question.occurrences.map((one) => one.id).filter((id) => id !== question.id),
]
export const cardOf = (progress: Progress, question: Question) =>
  progress.cards[positionKey(question.fen)] ?? findCard(progress.cards, idsOf(question))

/** 到期的題目，拖最久的在前面。練開局時答過的小失誤也會回來。 */
export function dueQuestions({ questions }: Pool, progress: Progress, today: Day): Question[] {
  return questions
    .map((question) => ({ question, card: cardOf(progress, question) }))
    .filter(({ card }) => card && isDue(card, today))
    .sort((a, b) => a.card!.due.localeCompare(b.card!.due) || a.question.id.localeCompare(b.question.id))
    .map(({ question }) => question)
}

/** 沒做過的錯題。 */
export const newQuestions = ({ questions }: Pool, progress: Progress): Question[] =>
  questions.filter((question) => question.isMistake && !cardOf(progress, question))

/**
 * 挑新題：少掉的勝算多、下得近的先出。
 * 同一類或同一盤已經挑過的往後排，免得整組都是同一種錯。
 */
export function pickNew(candidates: Question[], { games }: Pool, count: number): Question[] {
  const newest = Math.max(0, ...[...games.values()].map((game) => game.endTime))
  const rows = candidates.map((question) => {
    const age = newest - games.get(question.main.gameUrl)!.endTime
    return { question, weight: question.main.winLoss * 0.5 ** (age / HALF_LIFE_SECONDS) }
  })
  const picked: Question[] = []
  const categories = new Map<Category, number>()
  const urls = new Map<string, number>()
  while (picked.length < count && rows.length) {
    const value = ({ question: { main }, weight }: (typeof rows)[number]) =>
      weight * 0.5 ** ((categories.get(main.reason.category) ?? 0) + (urls.get(main.gameUrl) ?? 0))
    rows.sort((a, b) => value(b) - value(a) || a.question.id.localeCompare(b.question.id))
    const { question } = rows.shift()!
    const { category } = question.main.reason
    picked.push(question)
    categories.set(category, (categories.get(category) ?? 0) + 1)
    urls.set(question.main.gameUrl, (urls.get(question.main.gameUrl) ?? 0) + 1)
  }
  return picked
}

/** 一次要做的一組題目。 */
export interface QuestionSet {
  title: string
  /** 這兩個在作答前就看得到，不能透露答案 */
  intro?: string
  hint?: (question: Question) => string | undefined
  questions: Question[]
  /** 沒有題目時怎麼說 */
  empty: string
}
