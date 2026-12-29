import { useEffect, useState } from 'react'
import { type LineStep, describeLine } from '../engine/lines'
import { db } from '../store/db'
import type { GameAnalysis } from '../types'
import type { Question } from './questions'

/** 自己那步加上後面最多幾步 */
const MAX_STEPS = 7
const SHOWN = { min: 3, max: 5 }

/** 走了某一步之後，引擎算的後續（UCI，第一步是對手）。以前分析時沒看過那步就是空的。 */
export function storedReply(question: Question, analyses: GameAnalysis[], move: string): string[] {
  const marks = question.occurrences.flatMap((one) => {
    const mark = analyses.find((row) => row.gameUrl === one.gameUrl)?.marks.find((row) => row.ply === one.ply)
    return mark ? [{ one, mark }] : []
  })
  const same = marks.find(({ one }) => one.played === move)
  if (same) return same.mark.punishPv
  const lines = marks.flatMap(({ mark }) => mark.topLines)
  return lines.find((line) => line.moves[0] === move)?.moves.slice(1) ?? []
}

/** 要在棋盤上演的步驟，停在看得出結果的地方。第一步是 move 自己。 */
export function demoSteps(fen: string, move: string, reply: string[]): LineStep[] {
  const { shown, rest } = describeLine(fen, [move, ...reply], SHOWN)
  return [...shown, ...rest].slice(0, MAX_STEPS)
}

/** 這題相關的分析結果。null 是還在讀；讀不到就是空的，只是不能演後續。 */
export function useAnalyses(question: Question): GameAnalysis[] | null {
  const [analyses, setAnalyses] = useState<GameAnalysis[] | null>(null)
  useEffect(() => {
    let current = true
    db.analyses
      .bulkGet([...new Set(question.occurrences.map((one) => one.gameUrl))])
      .then((rows) => current && setAnalyses(rows.filter((row) => row !== undefined)))
      .catch((error: unknown) => {
        console.warn('讀不到後續的著法', error)
        if (current) setAnalyses([])
      })
    return () => {
      current = false
    }
  }, [question])
  return analyses
}
