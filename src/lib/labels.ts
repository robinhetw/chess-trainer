import type { Outcome, Side } from '../types'

export const OUTCOME_LABEL: Record<Outcome, string> = { win: '勝', loss: '敗', draw: '和' }
export const SIDE_LABEL: Record<Side, string> = { white: '執白', black: '執黑' }

const TIME_CLASS: Record<string, string> = {
  daily: 'Daily',
  rapid: 'Rapid',
  blitz: 'Blitz',
  bullet: 'Bullet',
}
export const timeClassLabel = (value: string) => TIME_CLASS[value] ?? value

const RULES: Record<string, string> = { chess: '標準棋', chess960: 'Chess960' }
export const rulesLabel = (value: string) => RULES[value] ?? value

const REASON: Record<string, string> = {
  checkmated: '將殺',
  resigned: '認輸',
  timeout: '超時',
  abandoned: '棄局',
  agreed: '協議和棋',
  stalemate: '逼和',
  repetition: '重複局面',
  insufficient: '子力不足',
  '50move': '五十步和棋',
  timevsinsufficient: '超時，對方子力不足',
}
export const reasonLabel = (value: string) => REASON[value] ?? value

const dateFormat = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
/** Unix 秒轉成台灣日期。 */
export const formatDate = (seconds: number) => dateFormat.format(seconds * 1000)

export const percent = (ratio: number) => `${(ratio * 100).toFixed(1)}%`
