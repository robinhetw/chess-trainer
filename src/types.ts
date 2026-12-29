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
  /** 起始局面。標準棋裡也有讓子開局的對局，不能假設是標準擺法 */
  startFen: string
}

export type Severity = 'inaccuracy' | 'mistake' | 'blunder'
export type SpecialTag = 'ALLOWED_MATE' | 'MISSED_MATE' | 'STALEMATE_THROW'

/** 一律以白方角度表示：正數代表白方好，負數代表黑方好。 */
export type Score = { type: 'cp'; value: number } | { type: 'mate'; value: number }

export interface PvLine {
  /** MultiPV 名次，從 1 開始 */
  rank: number
  /** 實際算完的深度。局面太複雜、碰到節點上限時，會比預定的 16 淺 */
  depth: number
  score: Score
  /** UCI 著法，例如 e2e4 */
  moves: string[]
}

/** 整盤下完的原因寫在棋盤上的那幾種。認輸、超時不算，棋盤上還沒分出結果。 */
export type BoardEnd = 'checkmate' | 'stalemate' | 'draw'

/** 某個局面的評分，白方角度。 */
export interface PositionEval {
  /** 已經將殺時是 mate 1（白方贏）或 mate -1（黑方贏），只看正負號；顯示時先看 end */
  score: Score
  end?: BoardEnd
}

/** 一條線走完的吃子結果，從某一方的角度看。值是 chess.js 的棋子代號。 */
export interface MaterialSwing {
  gained: string[]
  lost: string[]
  /** 對手升變出來、線走完還在場上的子。gained 和 lost 不含它 */
  promoted: string[]
}

/** 一步有標記的壞棋。 */
export interface MoveMark {
  /** 第幾個半回合，從 1 開始 */
  ply: number
  side: Side
  severity: Severity
  tags: SpecialTag[]
  /** 走子方角度的分數落差（centipawn），殺棋的算法見 engine/scoring.ts */
  drop: number
  /** 走子方少掉的勝算，0 到 1 */
  winLoss: number
  /** 走最佳手的評分 */
  before: Score
  /** 實際走完之後的評分 */
  after: PositionEval
  /** UCI 著法 */
  bestMove: string
  /** 都是同一個深度，before、after 和 drop 也是用這個深度比的 */
  topLines: PvLine[]
  /** 走錯之後引擎的分析線，UCI，第一步是對手走。比畫面顯示的長，顯示範圍和說明見 engine/lines.ts */
  punishPv: string[]
  /** 改走最佳手的分析線，UCI，第一步就是最佳手 */
  bestPv: string[]
}

/** 一盤棋完整分析完的結果。沒跑完的不會存。 */
export interface GameAnalysis {
  gameUrl: string
  /** 分析規則的版本，改規則時加一，舊結果就會當成沒分析過 */
  version: number
  /** 使用者執哪一方 */
  side: Side
  /** SAN，用來確認棋譜沒有變 */
  moves: string[]
  /** 每個局面的評分，比 moves 多一個：第 0 個是起始局面 */
  evals: PositionEval[]
  /**
   * 每一步的最佳手（UCI），和 moves 一一對應。
   * 只有第一輪覺得可疑、第二輪細看過的著法是深的結果。其他的（也就是大部分沒有標記的著法）
   * 是第一輪淺層算的，只能當參考，不能拿來說「引擎認為一定要走這步」。
   */
  bestMoves: string[]
  /** 每一步比最佳手差多少（centipawn，走子方角度，算法見 engine/scoring.ts），來源和 bestMoves 一樣 */
  drops: number[]
  /** 依 ply 排序，雙方都有 */
  marks: MoveMark[]
  /** 使用者最大的 2 到 3 個轉折點（ply），由大到小 */
  turningPoints: number[]
  /** Unix 毫秒 */
  analysedAt: number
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
  /** 哪一版分析規則做的（ANALYSIS_VERSION）。0 代表做的時候還沒記版本 */
  analysisVersion: number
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
