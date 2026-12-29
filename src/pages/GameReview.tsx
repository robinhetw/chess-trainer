import { useLiveQuery } from 'dexie-react-hooks'
import type { ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import OutcomeBadge from '../components/OutcomeBadge'
import Review from '../components/review/Review'
import TodayReview from '../components/review/TodayReview'
import { isCurrent } from '../engine/gameAnalyzer'
import { gameUrl } from '../lib/gameId'
import { SIDE_LABEL, formatDate, reasonLabel, rulesLabel, timeClassLabel } from '../lib/labels'
import { db } from '../store/db'
import { useGames } from '../store/useGames'

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="max-w-xl">
      <h2 className="text-lg font-bold">{title}</h2>
      <p className="mt-2">{children}</p>
    </section>
  )
}

export default function GameReview() {
  const url = gameUrl(useParams().gameId ?? '')
  /** 從錯題本連過來時，直接停在那一步 */
  const ply = Number(useSearchParams()[0].get('ply')) || null
  const { games, imported, importError, analysesReady } = useGames()
  const game = games.find((g) => g.url === url)
  // undefined 是還在讀，null 是沒有分析過
  const stored = useLiveQuery(async () => (url ? ((await db.analyses.get(url)) ?? null) : null), [url])

  const analysis = game && stored && isCurrent(stored, game) ? stored : null

  if (!game) {
    const loading = !imported && !importError
    return (
      <div className="space-y-4 py-6">
        <h1 className="text-2xl font-bold">單盤復盤</h1>
        {loading ? (
          <p>正在載入對局。</p>
        ) : (
          <p role="alert">{importError ?? '找不到這盤棋。網址可能不完整，或這盤還沒同步到這個瀏覽器。'}</p>
        )}
        <Link to="/review" className="inline-block font-medium text-board underline">
          選別盤
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <OutcomeBadge outcome={game.outcome} size="size-8 text-base" />
        <div className="min-w-0">
          <h1 className="text-xl font-bold break-words sm:text-2xl">
            {SIDE_LABEL[game.side]}對 {game.opponent}（{game.opponentRating}）
          </h1>
          <p className="mt-0.5 text-sm text-muted">
            {formatDate(game.endTime)}，{timeClassLabel(game.timeClass)}，{reasonLabel(game.reason)}
            {game.accuracy !== null && `，精準度 ${game.accuracy.toFixed(1)}`}
          </p>
          <p className="mt-1 flex gap-4 text-sm">
            <Link to="/review" className="text-board underline">
              選別盤
            </Link>
            <a href={game.url} target="_blank" rel="noreferrer" className="text-board underline">
              在 Chess.com 看這盤
            </a>
          </p>
        </div>
      </div>

      <TodayReview url={game.url} />

      {!game.isStandard ? (
        <Notice title={`${rulesLabel(game.rules)} 不做引擎分析`}>
          這種棋的起始擺法或規則和標準棋不同，這裡的分析工具還讀不懂，硬算出來的分數不能信。想復盤的話，請到
          Chess.com 看這盤。
        </Notice>
      ) : !game.moves.length ? (
        <Notice title="這盤沒有走子">可能一開始就超時或棄局，沒有東西可以復盤。</Notice>
      ) : stored === undefined || (!analysis && !analysesReady) ? (
        <p>正在載入分析結果。</p>
      ) : (
        <Review
          key={`${game.url}#${ply}`}
          startPly={ply}
          game={game}
          analysis={analysis}
          outdated={!!stored && !analysis}
        />
      )}
    </div>
  )
}
