import { type Arrow, Chessboard } from 'react-chessboard'
import { moveStyles, slideMs } from '../../lib/motion'
import type { PositionEval, Side } from '../../types'
import EvalBar from './EvalBar'

interface Props {
  fen: string
  side: Side
  value: PositionEval | null
  /** 剛走的那步，UCI，用來標底色 */
  lastMove: string | null
  /** 那步有吃子，目標格會閃一下 */
  captured: boolean
  /** 第幾步 */
  step: number
  arrows: Arrow[]
  /** 給螢幕報讀器的說明 */
  description: string
}

export default function ReviewBoard({ fen, side, value, lastMove, captured, step, arrows, description }: Props) {
  return (
    <div className="flex gap-2">
      <EvalBar value={value} side={side} />
      <p className="sr-only">{description}</p>
      {/* 棋盤只用來看。inert 讓手機能從棋盤上捲動頁面，鍵盤也不用逐顆棋子跳過 */}
      <div inert className="min-w-0 flex-1" data-testid="board" data-fen={fen}>
        <Chessboard
          options={{
            id: 'review',
            position: fen,
            boardOrientation: side,
            arrows,
            allowDragging: false,
            allowDrawingArrows: false,
            animationDurationInMs: slideMs(),
            darkSquareStyle: { backgroundColor: '#7f9f8c' },
            lightSquareStyle: { backgroundColor: '#eef1ea' },
            darkSquareNotationStyle: { color: '#1b211e' },
            lightSquareNotationStyle: { color: '#1b211e' },
            squareStyles: moveStyles(lastMove, captured, step),
          }}
        />
      </div>
    </div>
  )
}
