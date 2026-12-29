import { Chess, type Square } from 'chess.js'
import { useMemo, useState } from 'react'
import { type Arrow, Chessboard } from 'react-chessboard'
import { moveStyles, slideMs } from '../../lib/motion'
import { play } from '../../lib/sound'
import type { Side } from '../../types'

interface Props {
  fen: string
  side: Side
  /** 可不可以走子。false 時只是看 */
  active: boolean
  /** 走了合法的一步，UCI */
  onMove: (move: string) => void
  /** 答案揭曉前一定是空的 */
  arrows: Arrow[]
  /** 剛走的那步，標出起點和終點。step 是第幾步 */
  last: { uci: string; captured: boolean; step: number } | null
  description: string
}

const PROMOTIONS = [
  { piece: 'q', label: '皇后' },
  { piece: 'r', label: '城堡' },
  { piece: 'b', label: '象' },
  { piece: 'n', label: '馬' },
]
/** 橘色，和「剛走過」的黃色分得開。-- 開頭的交給 index.css，讓棋子浮起來 */
const PICKED = {
  backgroundColor: '#f59b23',
  boxShadow: 'inset 0 0 0 4px #a84300',
  '--piece-scale': '1.12',
  '--piece-shadow': 'drop-shadow(0 5px 4px rgb(0 0 0 / 0.45))',
} as React.CSSProperties
const TARGET = { backgroundImage: 'radial-gradient(circle, rgba(27, 33, 30, 0.6) 25%, transparent 27%)' }
const CAPTURE = { boxShadow: 'inset 0 0 0 5px #d32f30' }
/** 滑鼠移上去會變亮，見 index.css */
const CAN_PICK = { '--hover-light': 'inset 0 0 0 99px rgb(255 255 255 / 0.3)' } as React.CSSProperties

/** 可以走子的棋盤。拖曳，或先點棋子再點格子都可以。換題時要換 key。 */
export default function AskBoard({ fen, side, active, onMove, arrows, last, description }: Props) {
  const [picked, setPicked] = useState<string | null>(null)
  const [promoting, setPromoting] = useState<string | null>(null)

  const legal = (from: string) => new Chess(fen).moves({ square: from as Square, verbose: true })

  const movable = useMemo(
    () => (active ? [...new Set(new Chess(fen).moves({ verbose: true }).map((move) => move.from as string))] : []),
    [active, fen],
  )

  /** 合法就送出（升變先問要變什麼），不合法回傳 false。 */
  function tryMove(from: string, to: string): boolean {
    const move = legal(from).find((one) => one.to === to)
    if (!active || !move) return false
    setPicked(null)
    if (move.promotion) setPromoting(from + to)
    else onMove(from + to)
    return true
  }

  /** 有路可走的棋子才選得起來。 */
  function pick(square: string) {
    if (!movable.includes(square)) return setPicked(null)
    if (picked !== square) play('pick')
    setPicked(square)
  }

  function click(square: string) {
    if (!active || promoting) return
    if (picked && picked !== square && tryMove(picked, square)) return
    if (picked === square) setPicked(null)
    else pick(square)
  }

  const styles = moveStyles(last?.uci ?? null, last?.captured, last?.step)
  if (!promoting) for (const square of movable) styles[square] = CAN_PICK
  if (active && picked) {
    styles[picked] = PICKED
    for (const move of legal(picked)) styles[move.to] = move.captured ? CAPTURE : TARGET
  }

  return (
    <div className="relative" data-testid="board" data-fen={fen}>
      <p className="sr-only">{description}</p>
      <Chessboard
        options={{
          id: 'practice',
          position: fen,
          boardOrientation: side,
          arrows,
          allowDragging: active && !promoting,
          allowDrawingArrows: false,
          animationDurationInMs: slideMs(),
          darkSquareStyle: { backgroundColor: '#7f9f8c' },
          lightSquareStyle: { backgroundColor: '#eef1ea' },
          darkSquareNotationStyle: { color: '#1b211e' },
          lightSquareNotationStyle: { color: '#1b211e' },
          squareStyles: styles,
          canDragPiece: ({ piece }) => piece.pieceType[0] === side[0],
          onPieceDrag: ({ square }) => square && pick(square),
          onPieceDragCancel: () => setPicked(null),
          onPieceDrop: ({ sourceSquare, targetSquare }) => {
            // 點的時候手滑一下也會變成拖曳。放回原格就當成選了它
            if (targetSquare === sourceSquare) return false
            if (targetSquare !== null && tryMove(sourceSquare, targetSquare)) return true
            setPicked(null)
            return false
          },
          onSquareClick: ({ square }) => click(square),
        }}
      />
      {promoting && (
        <div
          role="group"
          aria-label="升變成什麼"
          className="absolute inset-x-4 top-1/2 z-10 -translate-y-1/2 rounded-lg border border-line bg-card p-3 text-center shadow-lg"
        >
          <p className="font-bold">兵要升變成什麼？</p>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {PROMOTIONS.map(({ piece, label }) => (
              <button
                key={piece}
                type="button"
                onClick={() => {
                  setPromoting(null)
                  onMove(promoting + piece)
                }}
                className="rounded-md border border-line py-2.5 font-medium hover:border-board"
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setPromoting(null)}
            className="mt-2 px-3 py-1.5 text-sm underline"
          >
            不走這步
          </button>
        </div>
      )}
    </div>
  )
}
