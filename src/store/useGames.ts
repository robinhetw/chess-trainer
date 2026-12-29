import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { describeError } from '../lib/errors'
import { summarizeAll } from '../lib/games'
import type { GameSummary } from '../types'
import { importBundledAnalyses } from './bundledAnalyses'
import { type ImportResult, db, importBundledData } from './db'

/** 整個分頁只匯入一次，切換頁面或 StrictMode 重掛都不會重跑。 */
let importing: Promise<ImportResult> | null = null
/** 對局併完才輪到預先分析的結果，一樣只跑一次。不會失敗。 */
let importingAnalyses: Promise<unknown> | null = null

export interface GamesState {
  /** 由舊到新 */
  games: GameSummary[]
  /** 匯入完成後才有 */
  imported: ImportResult | null
  importError: string | null
  /** 預先分析的結果已經處理完（讀不到也算）。在這之前，沒有分析結果不代表這盤沒分析過 */
  analysesReady: boolean
}

/** 本機的對局。第一次用到時會把網站內建的資料併進來，從哪一頁進站都一樣。 */
export function useGames(): GamesState {
  const [importError, setImportError] = useState<string | null>(null)
  const [imported, setImported] = useState<ImportResult | null>(null)
  const [analysesReady, setAnalysesReady] = useState(false)
  const rawGames = useLiveQuery(() => db.games.toArray())
  const games = useMemo(() => summarizeAll(rawGames ?? []), [rawGames])

  useEffect(() => {
    importing ??= importBundledData()
    importingAnalyses ??= importing.catch(() => {}).then(importBundledAnalyses)
    importing.then(
      (result) => setImported(result),
      (error: unknown) => {
        importing = null
        importingAnalyses = null
        setImportError(describeError(error, '對局資料存不進這個瀏覽器。'))
      },
    )
    importingAnalyses.then(() => setAnalysesReady(true))
  }, [])

  return { games, imported, importError, analysesReady }
}
