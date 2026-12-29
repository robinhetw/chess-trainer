import { useEffect, useRef } from 'react'
import { type Replay } from '../../engine/gameAnalyzer'
import { SEVERITY_LABEL, SEVERITY_SIGN } from '../../lib/explain'
import type { MoveMark } from '../../types'
import { SEVERITY_TEXT } from './severity'

interface Props {
  replay: Replay
  marks: MoveMark[]
  ply: number
  onSelect: (ply: number) => void
}

export default function MoveList({ replay: { fens, moves }, marks, ply, onSelect }: Props) {
  const list = useRef<HTMLOListElement>(null)
  const byPly = new Map(marks.map((mark) => [mark.ply, mark]))

  // 只捲清單自己，不要動到整頁
  useEffect(() => {
    const box = list.current!
    const active = box.querySelector<HTMLElement>('[aria-current]')
    if (!active) {
      box.scrollTop = 0
      return
    }
    const top = active.offsetTop
    if (top < box.scrollTop || top + active.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = top - box.clientHeight / 2
    }
  }, [ply])

  // 讓子開局也可能從黑方先走，所以步數從局面取，不用 ply 推
  const rows = new Map<number, { white?: number; black?: number }>()
  moves.forEach((move, i) => {
    const number = Number(fens[i].split(' ')[5])
    rows.set(number, { ...rows.get(number), [move.side]: i + 1 })
  })

  const cell = (target: number | undefined) => {
    if (!target) return <span />
    const mark = byPly.get(target)
    return (
      <button
        type="button"
        onClick={() => onSelect(target)}
        aria-current={target === ply ? 'step' : undefined}
        className={`rounded px-2 py-1 text-left ${
          target === ply ? 'bg-board text-white' : 'hover:bg-board-soft'
        } ${mark ? `font-bold ${target === ply ? '' : SEVERITY_TEXT[mark.severity]}` : ''}`}
      >
        {moves[target - 1].san}
        {mark && (
          <>
            <span aria-hidden="true"> {SEVERITY_SIGN[mark.severity]}</span>
            <span className="sr-only">，{SEVERITY_LABEL[mark.severity]}</span>
          </>
        )}
      </button>
    )
  }

  return (
    // relative：offsetTop 才會從清單算起，sr-only 的文字也不會把頁面撐高
    <ol ref={list} aria-label="著法" className="relative max-h-80 overflow-y-auto text-sm">
      {[...rows].map(([number, { white, black }]) => (
        <li key={number} className="grid grid-cols-[2.5rem_1fr_1fr] items-center gap-1 py-0.5">
          <span className="text-muted">{number}.</span>
          {cell(white)}
          {cell(black)}
        </li>
      ))}
    </ol>
  )
}
