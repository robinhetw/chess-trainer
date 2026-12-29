import { SIDE_LABEL } from '../lib/labels'
import { formatMoves } from '../lib/stats'
import type { Side } from '../types'
import { planStatus } from './daily'
import { type OpeningPractice, practiceLine } from './openings'
import type { Pool, Question } from './questions'
import type { Day } from './schedule'
import type { QuestionSet } from './select'
import type { Progress } from './store'

/** 首頁「今天的練習」裡的錯題，只出今天還沒答的。 */
export function pickToday(pool: Pool, progress: Progress, today: Day): QuestionSet {
  const plan = progress.plan?.day === today ? progress.plan : null
  const status = plan && planStatus(plan, pool, progress, today).mistakes
  return {
    title: '今天的錯題',
    questions: status?.left ?? [],
    empty: status ? '今天排的錯題都做完了。' : '今天的練習還沒排好，先回首頁看看。',
  }
}

export function pickTodayOpening(pool: Pool, progress: Progress, today: Day): QuestionSet {
  const plan = progress.plan?.day === today ? progress.plan : null
  const status = plan && planStatus(plan, pool, progress, today).opening
  if (!status) {
    return { title: '今天的開局', questions: [], empty: '今天沒有排開局的題目，先回首頁看看。' }
  }
  const { side, moves, left } = status
  return {
    ...lineSet(practiceLine(pool, side, moves)),
    questions: left,
    empty: '今天排的開局題目都做完了。',
  }
}

/** 「練這條」的題目和說明，從網址的 side 和 line 來。說明不能透露答案。 */
export function pickOpening(
  search: URLSearchParams,
  pool: Pool,
  notToday: (question: Question) => boolean,
): QuestionSet {
  const side: Side = search.get('side') === 'white' ? 'white' : 'black'
  const moves = (search.get('line') ?? '').split(' ').filter(Boolean)
  const practice = practiceLine(pool, side, moves)
  const all = practice.list.map(({ question }) => question)
  const left = all.filter(notToday)
  // 今天都做過了就整組再練一次，Session 會說明不算進紀錄
  return { ...lineSet(practice), questions: left.length ? left : all }
}

function lineSet(practice: OpeningPractice): Omit<QuestionSet, 'questions'> {
  const rows = new Map(practice.list.map((row) => [row.question, row]))
  const [top] = practice.list
  return {
    title: `${SIDE_LABEL[practice.side]} ${formatMoves(practice.moves)}`,
    intro: openingIntro(practice),
    hint: (question) => {
      const row = rows.get(question)
      if (!row) return undefined
      const most = row === top && row.games > 1 ? '，是這條開局裡最常走錯的' : ''
      return `這個局面你有 ${row.games} 盤沒走好${most}。`
    },
    empty: openingEmpty(practice),
  }
}

function openingIntro({ total, analysed }: OpeningPractice): string {
  return analysed < total
    ? `這條開局你下過 ${total} 盤，分析過 ${analysed} 盤。題目只從前 12 步找。`
    : `這條開局你下過 ${total} 盤，題目只從前 12 步找。`
}

function openingEmpty({ total, analysed }: OpeningPractice): string {
  if (!total) return '你的對局裡沒有這條開局。'
  if (!analysed) return `這條開局有 ${total} 盤，但都還沒分析，要先分析才找得到哪裡走錯。`
  return `分析過的 ${analysed} 盤裡，前 12 步沒有找到明顯走錯的地方。輸贏多半在後面，可以從錯題本練。`
}
