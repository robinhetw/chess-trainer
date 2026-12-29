/** Chess.com Public API 的對局格式（只列出會用到的欄位）。 */
export interface ApiPlayer {
  username: string
  rating: number
  /** 'win'、'resigned'、'checkmated'、'agreed' 等 */
  result: string
  uuid?: string
  '@id'?: string
}

export interface ApiGame {
  url: string
  pgn?: string
  time_control: string
  /** Unix 秒 */
  end_time: number
  start_time?: number
  rated: boolean
  accuracies?: { white: number; black: number }
  tcn?: string
  uuid?: string
  initial_setup?: string
  fen: string
  time_class: string
  rules: string
  white: ApiPlayer
  black: ApiPlayer
  eco?: string
}

export interface RatingStats {
  last?: { rating: number; date: number; rd?: number }
  best?: { rating: number; date: number; game?: string }
  record?: { win: number; loss: number; draw: number }
}

export interface ProfileStats {
  chess_daily?: RatingStats
  chess960_daily?: RatingStats
  chess_rapid?: RatingStats
  tactics?: {
    highest?: { rating: number; date: number }
    lowest?: { rating: number; date: number }
  }
}

export type Side = 'white' | 'black'
export type Outcome = 'win' | 'loss' | 'draw'

/** 從使用者角度整理過的一盤棋，畫面和統計都用這個。 */
export interface GameSummary {
  url: string
  endTime: number
  side: Side
  outcome: Outcome
  /** 沒贏的那一方的結果代碼；和棋時兩邊相同 */
  reason: string
  opponent: string
  opponentRating: number
  /** 使用者自己那一方的精準度 */
  accuracy: number | null
  timeClass: string
  rules: string
  /** 只有標準棋能交給 chess.js 和開局統計，Chess960 不行 */
  isStandard: boolean
  /** SAN；非標準棋一律是空陣列 */
  moves: string[]
}

export type Severity = 'inaccuracy' | 'mistake' | 'blunder'
export type SpecialTag = 'ALLOWED_MATE' | 'MISSED_MATE' | 'STALEMATE_THROW'

/** 一律以白方角度表示：正數代表白方好，負數代表黑方好。 */
export type Score = { type: 'cp'; value: number } | { type: 'mate'; value: number }

export interface PvLine {
  /** MultiPV 名次，從 1 開始 */
  rank: number
  depth: number
  score: Score
  /** UCI 著法，例如 e2e4 */
  moves: string[]
}

export interface MistakeCard {
  /** 固定為 `${gameUrl}#${ply}`，重複匯入時靠它去重 */
  id: string
  gameUrl: string
  /** 失誤是第幾個半回合，從 1 開始 */
  ply: number
  /** 失誤前的局面 */
  fenBefore: string
  side: Side
  /** SAN */
  playedMove: string
  /** SAN */
  bestMove: string
  /** 使用者視角的分數落差，單位 centipawn */
  drop: number
  severity: Severity
  tags: SpecialTag[]
  topLines: PvLine[]
  /** 走錯之後對手的懲罰線，UCI 著法 */
  punishingLine: string[]
  createdAt: number
}

export interface SrsState {
  cardId: string
  /** 對應 1、3、7、14、30 天，從 0 開始 */
  step: number
  /** Unix 毫秒 */
  dueAt: number
  lastReviewedAt: number | null
  correct: number
  wrong: number
}

/** 第二期：開局互動課 */
export interface OpeningLesson {
  id: string
  title: string
  side: Side
  /** 起手著法，SAN */
  moves: string[]
}

/** 第二期：收官特訓 */
export interface EndgameDrill {
  id: string
  title: string
  fen: string
  side: Side
  goal: 'checkmate'
}
