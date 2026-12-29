import { useEffect, useRef, useState } from 'react'
import { EngineCancelledError, StockfishEngine } from '../../engine/stockfishWorker'
import { describeError, UserError } from '../../lib/errors'
import type { Score } from '../../types'
import Card from '../Card'

/** 1. d4 d5 之後，輪白走 */
const TEST_FEN = 'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 0 2'
const TEST_DEPTH = 10

type State =
  | { kind: 'idle' }
  | { kind: 'running' }
  | { kind: 'ok'; bestMove: string; score: string }
  | { kind: 'error'; message: string }

function formatScore(score: Score): string {
  if (score.type === 'mate') return `${score.value > 0 ? '白' : '黑'}方 ${Math.abs(score.value)} 步殺`
  return `${score.value > 0 ? '+' : ''}${(score.value / 100).toFixed(2)}`
}

export default function EngineCheck() {
  const [state, setState] = useState<State>({ kind: 'idle' })
  const engine = useRef<StockfishEngine | null>(null)

  useEffect(() => () => engine.current?.dispose(), [])

  async function run() {
    setState({ kind: 'running' })
    const current = new StockfishEngine()
    engine.current = current
    try {
      const { bestMove, lines } = await current.analyse(TEST_FEN, { depth: TEST_DEPTH })
      if (!bestMove || !lines[0]) throw new UserError('引擎有回應，但沒有算出著法。')
      setState({ kind: 'ok', bestMove, score: formatScore(lines[0].score) })
    } catch (error) {
      // 離開這一頁時會 dispose，不算錯誤
      if (error instanceof EngineCancelledError) return
      setState({ kind: 'error', message: describeError(error, '引擎測試失敗，重新整理網頁再試。') })
    } finally {
      current.dispose()
    }
  }

  return (
    <Card title="引擎狀態" scope="Stockfish 19 在你的瀏覽器裡跑，按下去才會載入（約 1.8 MB）">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={run}
          disabled={state.kind === 'running'}
          className="rounded-md border border-board px-4 py-2 font-medium text-board hover:bg-board-soft disabled:opacity-60"
        >
          {state.kind === 'running' ? '測試中' : '測試引擎'}
        </button>
        <p role="status" className={state.kind === 'error' ? 'text-loss' : ''}>
          {state.kind === 'idle' && <span className="text-muted">還沒測試</span>}
          {state.kind === 'running' && '正在載入引擎，算一個局面試試'}
          {state.kind === 'ok' &&
            `引擎正常。1. d4 d5 之後它推薦 ${state.bestMove}，評分 ${state.score}（正數是白方好）`}
          {state.kind === 'error' && state.message}
        </p>
      </div>
    </Card>
  )
}
