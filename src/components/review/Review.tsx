import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { analysisQueue } from '../../engine/analysisQueue'
import { type Replay, replay } from '../../engine/gameAnalyzer'
import { describeMark } from '../../engine/lines'
import { describeError } from '../../lib/errors'
import { SEVERITY_LABEL, SEVERITY_SIGN } from '../../lib/explain'
import { play, playMove } from '../../lib/sound'
import type { GameAnalysis, GameSummary, PositionEval } from '../../types'
import AnalysisStatus from './AnalysisStatus'
import EvalGraph from './EvalGraph'
import MistakePanel, { type LineKind } from './MistakePanel'
import MoveList from './MoveList'
import ReviewBoard from './ReviewBoard'
import { SEVERITY_TEXT } from './severity'

const GREEN = '#1f8f4e'
const RED = '#d32f30'

interface Props {
  game: GameSummary
  analysis: GameAnalysis | null
  /** 以前分析過，但結果是舊規則算的，不能用了 */
  outdated: boolean
  /** 一打開就停在第幾個半回合。null 是停在最大的轉折點 */
  startPly: number | null
}

export default function Review(props: Props) {
  const { game } = props
  const result = useMemo((): { replay: Replay } | { error: string } => {
    try {
      return { replay: replay(game) }
    } catch (error) {
      return { error: describeError(error, '這盤的棋譜讀不懂，沒辦法顯示。') }
    }
  }, [game])
  if ('error' in result) return <p role="alert">{result.error}</p>
  return <Loaded {...props} replay={result.replay} />
}

/** 這步棋的叫法，例如「11. Nf4」「11... Nc6」。 */
function moveName({ fens, moves }: Replay, ply: number): string {
  const number = fens[ply - 1].split(' ')[5]
  const { side, san } = moves[ply - 1]
  return `${number}${side === 'white' ? '.' : '...'} ${san}`
}

function Loaded({ game, analysis, outdated, startPly, replay: played }: Props & { replay: Replay }) {
  const { fens, moves } = played
  /** null 代表還沒自己選過，有分析結果就先停在最大的轉折點 */
  const [selected, setSelected] = useState(() =>
    startPly && Number.isInteger(startPly) && startPly > 0 && startPly <= moves.length ? startPly : null,
  )
  const [line, setLine] = useState<{ kind: LineKind; step: number } | null>(null)
  const ply = selected ?? analysis?.turningPoints[0] ?? 0

  const marks = analysis?.marks ?? []
  const own = marks.filter((mark) => mark.side === game.side)
  const mark = marks.find((m) => m.ply === ply)
  const previous = own.findLast((m) => m.ply < ply)
  const next = own.find((m) => m.ply > ply)

  const facts = useMemo(
    () => mark && describeMark(mark, fens[mark.ply - 1], moves[mark.ply - 1].uci),
    [mark, fens, moves],
  )
  // 懲罰線的第一步是實際走的那步，棋盤上已經走完了
  const lines = facts && {
    punish: [...facts.punish.shown.slice(1), ...facts.punish.rest],
    best: [...facts.best.shown, ...facts.best.rest],
  }
  // 重新分析後標記可能不見了，這時就回到對局本身
  const active = line && lines ? { ...line, steps: lines[line.kind] } : null

  function goTo(target: number) {
    const to = Math.min(moves.length, Math.max(0, target))
    // 往前走才照那步的聲音，往回退只是把棋子放回去。一次跳很多步也只響一聲
    if (active || to < ply) play('move')
    else if (to > ply) playMove(moves[to - 1].san)
    setLine(null)
    setSelected(to)
  }

  function showLine(next: { kind: LineKind; step: number } | null) {
    const from = active?.kind === next?.kind ? (active?.step ?? 0) : 0
    const to = next && lines ? lines[next.kind][next.step - 1] : undefined
    if (to && next!.step > from) playMove(to.san)
    else play('move')
    setLine(next)
  }

  /** 在變化線裡就走變化線，退到底再按一次回到對局。 */
  function move(delta: 1 | -1) {
    if (!active) return goTo(ply + delta)
    const step = active.step + delta
    if (step < 0) setLine(null)
    else if (step <= active.steps.length) showLine({ kind: active.kind, step })
  }

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    const target = event.target as HTMLElement
    if (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
    if (event.key === 'ArrowLeft') move(-1)
    else if (event.key === 'ArrowRight') move(1)
    else if (event.key === 'Escape' && active) setLine(null)
    else return
    event.preventDefault()
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  let fen = fens[ply]
  let lastMove = ply ? moves[ply - 1].uci : null
  let captured = ply > 0 && moves[ply - 1].san.includes('x')
  let value: PositionEval | null = analysis?.evals[ply] ?? null
  let description = ply ? `${moveName(played, ply)} 之後的局面` : '起始局面'
  if (active && mark) {
    const current = active.steps[active.step - 1]
    fen = current?.fen ?? (active.kind === 'punish' ? fens[ply] : fens[ply - 1])
    lastMove = current?.uci ?? (active.kind === 'punish' ? lastMove : null)
    captured = current?.captured != null
    value = active.kind === 'punish' ? mark.after : { score: mark.before }
    description = current ? `變化線，走到 ${current.san}` : '變化線的起點'
  }
  const showArrows = !active && mark
  const arrows = showArrows
    ? [
        { uci: mark.bestMove, color: GREEN },
        { uci: moves[ply - 1].uci, color: RED },
      ].map(({ uci, color }) => ({
        startSquare: uci.slice(0, 2),
        endSquare: uci.slice(2, 4),
        color,
      }))
    : []

  const step = 'flex-1 rounded-md border border-line bg-card py-2.5 hover:border-board disabled:opacity-40'
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_25rem]">
      <div className="mx-auto w-full min-w-0 space-y-3 lg:max-w-[calc(100vh-13rem)] lg:min-w-96">
        <ReviewBoard
          fen={fen}
          side={game.side}
          value={value}
          lastMove={lastMove}
          captured={captured}
          step={ply + (active?.step ?? 0)}
          arrows={arrows}
          description={description}
        />
        <div className="flex gap-2 text-sm font-medium">
          <button
            type="button"
            onClick={() => previous && goTo(previous.ply)}
            disabled={!previous}
            className={step}
          >
            上個失誤
          </button>
          <button
            type="button"
            onClick={() => move(-1)}
            disabled={!active && ply === 0}
            className={step}
          >
            上一步
          </button>
          <button
            type="button"
            onClick={() => move(1)}
            disabled={active ? active.step === active.steps.length : ply === moves.length}
            className={step}
          >
            下一步
          </button>
          <button
            type="button"
            onClick={() => next && goTo(next.ply)}
            disabled={!next}
            className={step}
          >
            下個失誤
          </button>
        </div>
        <p className="min-h-5 text-sm text-muted">
          {showArrows
            ? '綠箭頭是最佳手，紅箭頭是實際走的。'
            : active
              ? '正在看變化線，不是實際對局。'
              : '也可以用鍵盤的左右鍵。'}
        </p>
      </div>

      <div className="min-w-0 space-y-4">
        <AnalysisStatus game={game} analysis={analysis} outdated={outdated} />

        {analysis && (
          <>
            {mark && facts && lines ? (
              <MistakePanel
                mark={mark}
                side={game.side}
                name={moveName(played, ply)}
                facts={facts}
                lines={lines}
                active={line}
                onLine={showLine}
              />
            ) : (
              <p className="rounded-lg border border-line bg-card p-4 text-sm text-muted">
                {ply === 0
                  ? '起始局面。'
                  : `${moveName(played, ply)}：${moves[ply - 1].side === game.side ? '你' : '對手'}這步沒有明顯問題。`}
              </p>
            )}

            {analysis.turningPoints.length > 0 && (
              <section aria-label="轉折點">
                <h2 className="font-bold">這盤的轉折點</h2>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {[...analysis.turningPoints]
                    .sort((a, b) => a - b)
                    .map((target) => {
                      const { severity } = marks.find((m) => m.ply === target)!
                      return (
                        <li key={target}>
                          <button
                            type="button"
                            onClick={() => goTo(target)}
                            aria-pressed={target === ply}
                            className={`rounded-md border bg-card px-2.5 py-1.5 text-sm font-bold hover:border-board ${
                              target === ply ? 'border-board' : 'border-line'
                            } ${SEVERITY_TEXT[severity]}`}
                          >
                            {moveName(played, target)} {SEVERITY_SIGN[severity]}
                            <span className="sr-only">，{SEVERITY_LABEL[severity]}</span>
                          </button>
                        </li>
                      )
                    })}
                </ul>
              </section>
            )}

            <EvalGraph analysis={analysis} ply={ply} onSelect={goTo} />
          </>
        )}

        <section aria-label="棋譜" className="rounded-lg border border-line bg-card p-3">
          <MoveList replay={played} marks={marks} ply={ply} onSelect={goTo} />
        </section>

        {analysis && (
          <button
            type="button"
            onClick={() => analysisQueue.add([game.url], { force: true, first: true })}
            className="text-sm text-muted underline hover:text-ink"
          >
            重新分析這盤
          </button>
        )}
      </div>
    </div>
  )
}
