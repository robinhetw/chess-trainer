import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { type LineStep, playLine } from '../../engine/lines'
import { EngineCancelledError, StockfishEngine } from '../../engine/stockfishWorker'
import { describeError } from '../../lib/errors'
import { SIDE_LABEL } from '../../lib/labels'
import { prefersStill } from '../../lib/motion'
import { play, playMove } from '../../lib/sound'
import { demoSteps, storedReply, useAnalyses } from '../../practice/demo'
import { type Note, bestMoves, buildLine, notesOf } from '../../practice/insight'
import { cardOf, idsOf } from '../../practice/select'
import { type Judgement, judgeStored, judgeWithEngine } from '../../practice/judge'
import { type Pool, type Question, positionKey } from '../../practice/questions'
import { formatDay, isEarly, toDay } from '../../practice/schedule'
import { progressStore, recordAnswer } from '../../practice/store'
import AskBoard from './AskBoard'
import Compare from './Compare'
import Reveal from './Reveal'

const GREEN = '#1f8f4e'
const RED = '#d32f30'
const BLUE = '#257de0'
const ORANGE = '#e07a00'

/** 自動演後續時每一步停多久，有說明的要留時間看 */
const STEP_MS = 1000
const READ_MS = 2000

const primary = 'w-full rounded-md bg-board px-4 py-3 font-medium text-white hover:bg-board/90'
const small =
  'rounded-md border border-board px-3 py-2 text-sm font-medium text-board hover:bg-board-soft disabled:border-line disabled:text-muted'
const secondary =
  'w-full rounded-md border border-line bg-card px-4 py-2.5 font-medium hover:border-board'

/** 在棋盤上演的後續。at 是走到第幾步，0 是題目的局面。auto 會自己往下走，演完就收起來 */
interface Demo {
  steps: LineStep[]
  notes: Note[]
  at: number
  auto: boolean
}

type Phase =
  | { kind: 'ask' }
  | { kind: 'checking'; move: string }
  | { kind: 'failed'; move: string; message: string }
  /** judgement 是 null 時要他自己判斷 */
  | { kind: 'shown'; move: string | null; judgement: Judgement | null; note: string }

interface Props {
  title: string
  /** 出題前就能看的說明，不能透露答案 */
  intro?: string
  questions: Question[]
  games: Pool['games']
  /** 每題再補一句，一樣不能透露答案 */
  hint?: (question: Question) => string | undefined
}

/** 一組題目，從頭做到尾。questions 開始後就不要換。 */
export default function Session({ title, intro, questions, games, hint }: Props) {
  const [index, setIndex] = useState(0)
  const [results, setResults] = useState<boolean[]>([])
  const question = questions[index]

  if (!question) {
    const correct = results.filter(Boolean).length
    return (
      <section aria-label="這組的結果" className="max-w-xl space-y-4 py-4">
        <h1 className="text-2xl font-bold">這組做完了</h1>
        <p>
          {results.length} 題答對 {correct} 題。
          {correct < results.length && '答錯的明天會再出一次。'}
        </p>
        <Link to="/" className={`block text-center sm:w-auto sm:max-w-60 ${primary}`}>
          回首頁看下一件事
        </Link>
        <Link to="/lab" className="inline-block text-board underline">
          到錯題本再做幾題
        </Link>
      </section>
    )
  }
  return (
    <QuestionView
      key={question.id}
      question={question}
      games={games}
      title={title}
      position={`第 ${index + 1} 題，共 ${questions.length} 題`}
      intro={intro}
      hint={hint?.(question)}
      isLast={index === questions.length - 1}
      onNext={(correct) => {
        setResults([...results, correct])
        setIndex(index + 1)
        window.scrollTo(0, 0)
      }}
    />
  )
}

function QuestionView(props: {
  question: Question
  games: Pool['games']
  title: string
  position: string
  intro?: string
  hint?: string
  isLast: boolean
  onNext: (correct: boolean) => void
}) {
  const { question, games, title, position, intro, hint, isLast, onNext } = props
  const { fen, side, main } = question
  const [phase, setPhase] = useState<Phase>({ kind: 'ask' })
  const [demo, setDemo] = useState<Demo | null>(null)
  const board = useRef<HTMLDivElement>(null)
  const analyses = useAnalyses(question)
  const engine = useRef<StockfishEngine | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  /** 關掉引擎，還在算的會以 EngineCancelledError 結束。 */
  function stopEngine() {
    engine.current?.dispose()
    engine.current = null
  }
  useEffect(() => stopEngine, [])
  useEffect(() => {
    // 棋盤要演後續，不要因為移動焦點就捲走
    if (phase.kind === 'shown') heading.current?.focus({ preventScroll: true })
  }, [phase.kind])
  useEffect(() => {
    if (!demo?.auto) return
    const next = demo.steps[demo.at]
    const timer = setTimeout(
      () => {
        if (next) playMove(next.san)
        setDemo(next ? { ...demo, at: demo.at + 1 } : null)
      },
      !next || demo.notes[demo.at - 1]?.text ? READ_MS : STEP_MS,
    )
    return () => clearTimeout(timer)
  }, [demo])

  /** 記下這次的結果，回傳什麼時候再考的說明。 */
  function record(judgement: Judgement): string {
    const today = toDay(new Date())
    const before = cardOf(progressStore.getState().progress, question)
    progressStore.update((progress) =>
      recordAnswer(progress, idsOf(question), judgement.correct, today, positionKey(question.fen)),
    )
    const due = formatDay(cardOf(progressStore.getState().progress, question)!.due)
    if (before?.last === today) return `這題今天答過了，這次不算進紀錄。下次 ${due} 再考你。`
    if (judgement.correct && isEarly(before, today)) {
      return `還沒到複習的日子，這次只算進答對率。一樣 ${due} 再考你。`
    }
    return `下次 ${due} 再考你。`
  }

  /** 走 uci 之後會怎樣。沒有資料時只有那一步。 */
  const stepsAfter = (uci: string, reply?: string[]) =>
    demoSteps(fen, uci, reply ?? storedReply(question, analyses ?? [], uci))

  function show(move: string | null, judgement: Judgement) {
    play(judgement.correct ? 'correct' : 'wrong', move ? 0.25 : 0)
    if (move && judgement.how !== 'self' && !prefersStill()) {
      // 答對只看自己那步走完，答錯就演對手怎麼應對
      const steps = judgement.correct ? playLine(fen, [move]) : stepsAfter(move, judgement.reply)
      setDemo({ steps, notes: notesOf(fen, steps), at: 1, auto: true })
    }
    setPhase({ kind: 'shown', move, judgement, note: record(judgement) })
  }

  async function answer(move: string) {
    const known = judgeStored(question, move)
    if (known) return show(move, known)
    setPhase({ kind: 'checking', move })
    try {
      engine.current ??= new StockfishEngine()
      show(move, await judgeWithEngine(engine.current, question, move))
    } catch (error) {
      if (error instanceof EngineCancelledError) return
      stopEngine()
      setPhase({ kind: 'failed', move, message: describeError(error, '引擎沒有算出結果。') })
    }
  }

  function judgeMyself(move: string) {
    stopEngine()
    setPhase({ kind: 'shown', move, judgement: null, note: '' })
  }

  const shown = phase.kind === 'shown' ? phase : null
  const move = phase.kind === 'ask' ? null : phase.move
  const step = demo ? (demo.steps[demo.at - 1] ?? null) : !shown && move ? playLine(fen, [move])[0] : null
  const boardFen = step?.fen ?? fen
  /** 揭曉後可以再看一次的：這次走錯的那步，不然就是當時走的 */
  const replayMove = shown?.move && shown.judgement?.correct === false ? shown.move : main.played
  const isReplayOwn = replayMove === shown?.move
  const ownReply = isReplayOwn ? shown?.judgement?.reply : undefined
  const lines = useMemo(() => {
    if (!analyses) return null
    const reply = ownReply ?? storedReply(question, analyses, replayMove)
    return {
      best: buildLine(fen, bestMoves(question, analyses)),
      other: buildLine(fen, [replayMove, ...reply]),
    }
  }, [analyses, question, fen, replayMove, ownReply])
  const canCompare = lines !== null && lines.best.steps.length > 0
  /** 走錯的那步和它比較的最佳手，分數要是同一次算的 */
  const ownScores = isReplayOwn ? shown?.judgement?.scores : undefined
  const played = question.occurrences.find((one) => one.played === replayMove) ?? main

  /** 一步一步自己看。 */
  function browse({ steps, notes }: Pick<Demo, 'steps' | 'notes'>, at: number) {
    if (at > (demo?.steps === steps ? demo.at : 0)) playMove(steps[at - 1].san)
    else play('move')
    setDemo({ steps, notes, at, auto: false })
    board.current?.scrollIntoView({ block: 'nearest' })
  }
  const arrow = (uci: string, color: string) => ({
    startSquare: uci.slice(0, 2),
    endSquare: uci.slice(2, 4),
    color,
  })
  const isOwnMove = move !== null && move !== main.best && move !== main.played
  const note = demo?.notes[demo.at - 1]
  const arrows = demo
    ? (note?.arrows ?? []).map(({ from, to }) => arrow(from + to, ORANGE))
    : shown
    ? [
        arrow(main.best, GREEN),
        arrow(main.played, RED),
        ...(isOwnMove ? [arrow(move, BLUE)] : []),
      ]
    : []

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h1 className="text-lg font-bold sm:text-xl">{title}</h1>
        <p className="text-sm text-muted">{position}</p>
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_25rem]">
        <div ref={board} className="mx-auto w-full min-w-0 lg:max-w-[calc(100vh-13rem)] lg:min-w-96">
          <AskBoard
            fen={boardFen}
            side={side}
            active={phase.kind === 'ask'}
            onMove={(uci) => {
              playMove(playLine(fen, [uci])[0].san)
              void answer(uci)
            }}
            arrows={arrows}
            last={step && { uci: step.uci, captured: step.captured !== null, step: demo?.at ?? 1 }}
            description={
              shown
                ? `答案：最佳手 ${main.bestSan}，你當時走 ${main.playedSan}`
                : `題目的局面，${SIDE_LABEL[side]}，輪到你走`
            }
          />
          {shown && !demo && (
            <p className="mt-2 text-sm text-muted">
              綠箭頭是最佳手，紅箭頭是你當時走的{isOwnMove && '，藍箭頭是你這次走的'}。
            </p>
          )}
          {shown && !demo && lines && (
            <div className="mt-2 flex flex-wrap gap-2">
              {lines.best.steps.length > 1 && (
                <button type="button" onClick={() => browse(lines.best, 1)} className={small}>
                  看 {main.bestSan} 好在哪
                </button>
              )}
              {lines.other.steps.length > 1 && (
                <button type="button" onClick={() => browse(lines.other, 1)} className={small}>
                  看走 {lines.other.steps[0].san} 之後會怎樣
                </button>
              )}
              {!canCompare && (
                <p className="text-sm text-muted">這題當時沒有存最佳手的後續，所以沒辦法演。</p>
              )}
            </div>
          )}
          {demo && (
            <div className="mt-2 space-y-2">
              <p data-testid="demo" aria-live="polite" className="min-h-12">
                <b>{step ? `${step.side === side ? '你' : '對手'}走 ${step.san}` : '從這裡開始'}</b>
                {note?.text && `：${note.text}`}
              </p>
              {demo.steps.length > 1 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" disabled={demo.at === 0} onClick={() => browse(demo, demo.at - 1)} className={small}>
                    上一步
                  </button>
                  <button
                    type="button"
                    disabled={demo.at === demo.steps.length}
                    onClick={() => browse(demo, demo.at + 1)}
                    className={small}
                  >
                    下一步
                  </button>
                  <button type="button" onClick={() => setDemo(null)} className={small}>
                    回到題目
                  </button>
                  <span className="text-sm text-muted">
                    引擎算的後續，{demo.at}／{demo.steps.length} 步
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <section aria-label={shown ? '答案' : '題目'} className="min-w-0 space-y-4">
          {phase.kind === 'ask' && (
            <>
              <h2 className="text-xl font-bold">這裡你會走哪一步？</h2>
              <p>你{SIDE_LABEL[side]}，輪到你走。拖曳棋子，或先點棋子再點要去的格子。</p>
              {(intro || hint) && (
                <div className="space-y-1 text-sm text-muted">
                  {intro && <p>{intro}</p>}
                  {hint && <p>{hint}</p>}
                </div>
              )}
              <button
                type="button"
                onClick={() => show(null, { correct: false, how: 'gaveUp' })}
                className="text-sm text-muted underline hover:text-ink"
              >
                想不出來，直接看答案（算答錯）
              </button>
            </>
          )}

          {phase.kind === 'checking' && (
            <>
              <p role="status" className="text-lg font-bold">
                正在看你這步
              </p>
              <p className="text-sm text-muted">
                這步以前沒算過，引擎要和最佳手比一下，通常幾秒鐘，手機會久一點。
              </p>
              <button type="button" onClick={() => judgeMyself(phase.move)} className={secondary}>
                不等了，看答案自己判斷
              </button>
            </>
          )}

          {phase.kind === 'failed' && (
            <>
              <p role="alert">
                引擎看不了你這步，所以還不知道對不對，也沒有記成答錯。{phase.message}
              </p>
              <button type="button" onClick={() => void answer(phase.move)} className={primary}>
                再算一次
              </button>
              <button type="button" onClick={() => judgeMyself(phase.move)} className={secondary}>
                看答案，自己判斷
              </button>
            </>
          )}

          {shown && (
            <>
              <h2 ref={heading} tabIndex={-1} className="text-xl font-bold outline-none">
                {!shown.judgement
                  ? '答案在這裡，你這步算對嗎？'
                  : shown.judgement.correct
                    ? '答對了'
                    : shown.judgement.how === 'gaveUp'
                      ? '先看答案'
                      : '這步不對'}
              </h2>
              <Reveal question={question} games={games} move={move} judgement={shown.judgement} canBrowse={canCompare && lines.best.steps.length > 1} />
              {canCompare && (
                <Compare
                  side={side}
                  best={{ line: lines.best, score: ownScores?.best ?? played.before }}
                  other={{ line: lines.other, score: ownScores ? { score: ownScores.answer } : played.after }}
                />
              )}
              {shown.judgement ? (
                <>
                  <p className="text-sm text-muted" data-testid="next-due">
                    {shown.note}
                  </p>
                  <button
                    type="button"
                    onClick={() => onNext(shown.judgement!.correct)}
                    className={primary}
                  >
                    {isLast ? '看結果' : '下一題'}
                  </button>
                </>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {[true, false].map((correct) => (
                    <button
                      key={String(correct)}
                      type="button"
                      onClick={() => show(move, { correct, how: 'self' })}
                      className={secondary}
                    >
                      {correct ? '算我答對' : '算我答錯'}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}
