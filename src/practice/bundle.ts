import { isCurrent, toMistakeCards } from '../engine/gameAnalyzer'
import { fetchBundled } from '../store/db'
import type { GameAnalysis, GameSummary, MistakeCard } from '../types'
import { COLLECT_VERSION, type Occurrence, collectOccurrences } from './questions'

/**
 * 內建對局的題目和錯題卡，build 的時候就從 analyses.json 算好（vite.config.ts），存成 data/practice.json。
 * 在瀏覽器裡要把 88 盤棋譜各重走兩遍，筆電要十幾秒。
 */
export interface PracticeBundle {
  version: number
  games: Record<string, PracticeRow>
}

interface PracticeRow {
  /** 從哪一次分析算出來的 */
  analysedAt: number
  occurrences: Occurrence[]
  cards: MistakeCard[]
}

export function buildPracticeBundle(games: GameSummary[], analyses: GameAnalysis[]): PracticeBundle {
  const byUrl = new Map(games.map((game) => [game.url, game]))
  const rows = analyses.flatMap((analysis) => {
    const game = byUrl.get(analysis.gameUrl)
    if (!game?.isStandard || !isCurrent(analysis, game)) return []
    const row: PracticeRow = {
      analysedAt: analysis.analysedAt,
      occurrences: collectOccurrences(game, analysis),
      cards: toMistakeCards(game, analysis),
    }
    return [[game.url, row] as const]
  })
  return { version: COLLECT_VERSION, games: Object.fromEntries(rows) }
}

/** 規則版本和分析時間都一樣才能用，不然回傳 undefined，由呼叫的人自己算。 */
export function precomputed(bundle: PracticeBundle | null, analysis: GameAnalysis): PracticeRow | undefined {
  const row = bundle?.version === COLLECT_VERSION ? bundle.games?.[analysis.gameUrl] : undefined
  return row?.analysedAt === analysis.analysedAt ? row : undefined
}

let loading: Promise<PracticeBundle | null> | null = null

/** 整個分頁只讀一次。讀不到（開發伺服器就沒有這個檔案）只是比較慢，不算錯誤。 */
export function loadPracticeBundle(): Promise<PracticeBundle | null> {
  loading ??= fetchBundled('practice.json').then(
    (value) => value as PracticeBundle | null,
    () => null,
  )
  return loading
}
