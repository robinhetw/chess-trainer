import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { isCurrent } from '../engine/gameAnalyzer'
import { db } from '../store/db'
import type { GameAnalysis, GameSummary } from '../types'
import { loadPracticeBundle, precomputed } from './bundle'
import { toDay } from './schedule'
import { addPositions, progressStore } from './store'
import { COLLECT_VERSION, type Occurrence, type Pool, buildPool, collectOccurrences, isIntact, positionKey } from './questions'

const CACHE_KEY = 'practiceOccurrences'

interface Cache {
  version: number
  /** 對局網址 → 從哪一次分析算出來的，和結果 */
  games: Record<string, { analysedAt: number; occurrences: Occurrence[] }>
}

/** 從棋譜重走一遍才知道局面，很慢，所以算過的存起來，之後只算新的。內建對局的在 build 時就算好了。 */
let cache: Cache | null = null

/** 讓畫面有機會更新，手機上才不會卡住。 */
const breathe = () => new Promise((resolve) => setTimeout(resolve))

export async function loadPool(
  games: GameSummary[],
  analyses: GameAnalysis[],
  signal?: AbortSignal,
): Promise<Pool | null> {
  const stored = cache ?? ((await db.settings.get(CACHE_KEY))?.value as Cache | undefined)
  const known = stored?.version === COLLECT_VERSION ? (stored.games ?? {}) : {}
  const byUrl = new Map(games.map((game) => [game.url, game]))
  const next: Cache = { version: COLLECT_VERSION, games: {} }
  let changed = false
  for (const analysis of analyses) {
    const game = byUrl.get(analysis.gameUrl)
    if (!game?.isStandard || !isCurrent(analysis, game)) continue
    const old = known[game.url]
    // 存下來的那份也要檢查，壞掉的重算之後會自己蓋過去
    if (old?.analysedAt === analysis.analysedAt && isIntact(old.occurrences, game, analysis)) {
      next.games[game.url] = old
      continue
    }
    changed = true
    const ready = precomputed(await loadPracticeBundle(), game, analysis)
    if (signal?.aborted) return null
    if (ready) {
      next.games[game.url] = { analysedAt: ready.analysedAt, occurrences: ready.occurrences }
      continue
    }
    let occurrences: Occurrence[] = []
    try {
      occurrences = collectOccurrences(game, analysis)
    } catch (error) {
      console.warn(`${game.url} 收不了題，已略過`, error)
    }
    next.games[game.url] = { analysedAt: analysis.analysedAt, occurrences }
    await breathe()
    if (signal?.aborted) return null
  }
  cache = next
  if (changed) {
    // 存不進去也沒關係，下次再算
    await db.settings.put({ key: CACHE_KEY, value: next }).catch((error: unknown) => console.warn(error))
  }
  return buildPool(
    games,
    new Map(Object.entries(next.games).map(([url, row]) => [url, row.occurrences])),
  )
}

/** 所有題目。null 是還在準備。預先分析的結果都載入完才開始算。 */
export function usePool(games: GameSummary[], analysesReady: boolean): Pool | null {
  const analyses = useLiveQuery(
    async () => (analysesReady ? db.analyses.toArray() : undefined),
    [analysesReady],
  )
  const [pool, setPool] = useState<Pool | null>(null)
  useEffect(() => {
    if (!analyses || !games.length) return
    const controller = new AbortController()
    loadPool(games, analyses, controller.signal).then(
      (next) => {
        if (!next || controller.signal.aborted) return
        const positions = new Map(
          next.questions.flatMap((q) => q.occurrences.map((one) => [one.id, positionKey(one.fen)] as const)),
        )
        progressStore.update((progress) => addPositions(progress, positions, toDay(new Date())))
        setPool(next)
      },
      (error: unknown) => {
        console.error(error)
        if (!controller.signal.aborted) setPool(buildPool(games, new Map()))
      },
    )
    return () => controller.abort()
  }, [games, analyses])
  return pool
}
