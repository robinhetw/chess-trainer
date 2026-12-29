import { useLiveQuery } from 'dexie-react-hooks'
import AccuracyTrend from '../components/dashboard/AccuracyTrend'
import EngineCheck from '../components/dashboard/EngineCheck'
import GameList from '../components/dashboard/GameList'
import Openings from '../components/dashboard/Openings'
import PracticeEffect from '../components/dashboard/PracticeEffect'
import Ratings from '../components/dashboard/Ratings'
import Record from '../components/dashboard/Record'
import ReviewFirst from '../components/dashboard/ReviewFirst'
import SyncButton from '../components/dashboard/SyncButton'
import Today from '../components/dashboard/Today'
import { formatDate } from '../lib/labels'
import { usePool } from '../practice/usePool'
import { useToday } from '../practice/useToday'
import { getStats } from '../store/db'
import { useGames } from '../store/useGames'

export default function Dashboard() {
  const { games, imported, importError, analysesReady } = useGames()
  const pool = usePool(games, analysesReady)
  const today = useToday()
  const stats = useLiveQuery(getStats)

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
      <Today games={games} pool={pool} today={today} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:pt-4">
        <div>
          <h2 className="text-2xl font-bold">對局總覽</h2>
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

      {pool && pool.analysed.size > 0 && <PracticeEffect games={games} pool={pool} today={today} />}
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
