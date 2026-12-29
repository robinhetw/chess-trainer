import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import AccuracyTrend from '../components/dashboard/AccuracyTrend'
import EngineCheck from '../components/dashboard/EngineCheck'
import GameList from '../components/dashboard/GameList'
import Openings from '../components/dashboard/Openings'
import Ratings from '../components/dashboard/Ratings'
import Record from '../components/dashboard/Record'
import ReviewFirst from '../components/dashboard/ReviewFirst'
import SyncButton from '../components/dashboard/SyncButton'
import { summarizeAll } from '../lib/games'
import { describeError } from '../lib/errors'
import { formatDate } from '../lib/labels'
import { type ImportResult, db, getStats, importBundledData } from '../store/db'

/** 整個分頁只匯入一次，切換頁面或 StrictMode 重掛都不會重跑。 */
let importing: Promise<ImportResult> | null = null

export default function Dashboard() {
  const [importError, setImportError] = useState<string | null>(null)
  const [imported, setImported] = useState<ImportResult | null>(null)
  const rawGames = useLiveQuery(() => db.games.toArray())
  const stats = useLiveQuery(getStats)
  const games = useMemo(() => summarizeAll(rawGames ?? []), [rawGames])

  useEffect(() => {
    importing ??= importBundledData()
    importing.then(
      (result) => setImported(result),
      (error: unknown) => {
        importing = null
        setImportError(describeError(error, '對局資料存不進這個瀏覽器。'))
      },
    )
  }, [])

  const newest = games.at(-1)
  if (!newest) {
    return (
      <div className="py-10">
        {importError ? (
          <p role="alert">{importError}重新整理網頁再試一次。</p>
        ) : (
          <p>{imported ? '目前沒有對局。' : '正在載入對局。'}</p>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">對局總覽</h1>
          <p className="mt-1 text-muted">
            共 {games.length} 盤，最新一盤是 {formatDate(newest.endTime)}
          </p>
        </div>
        <SyncButton />
      </div>
      {importError && (
        <p role="alert" className="text-sm text-loss">
          {importError}先顯示這個瀏覽器裡已經存好的對局。
        </p>
      )}

      {imported && !imported.statsLoaded && (
        <p role="alert" className="text-sm text-loss">
          網站的積分檔案這次讀不到，對局不受影響。
        </p>
      )}

      <Ratings stats={stats ?? null} />
      <Record games={games} />
      <Openings games={games} />
      <div className="grid gap-5 lg:grid-cols-5">
        <AccuracyTrend games={games} className="lg:col-span-3" />
        <ReviewFirst games={games} className="lg:col-span-2" />
      </div>
      <GameList games={games} />
      <EngineCheck />
    </div>
  )
}
