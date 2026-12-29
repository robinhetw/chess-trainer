import { useState } from 'react'
import { SIDE_LABEL, formatDate, timeClassLabel } from '../../lib/labels'
import { formatMoves, reviewFirst } from '../../lib/stats'
import type { GameSummary } from '../../types'
import Card from '../Card'
import OutcomeBadge from '../OutcomeBadge'
import ToggleGroup from '../ToggleGroup'

const COUNT = 6
const YEAR_SECONDS = 365 * 24 * 60 * 60

export default function ReviewFirst(props: { games: GameSummary[]; className?: string }) {
  const [range, setRange] = useState<'year' | 'all'>('year')
  // 從最新一盤往回推，而不是從今天，久沒同步時清單才不會變空
  const newest = props.games.at(-1)?.endTime ?? 0
  const list = reviewFirst(props.games, COUNT, range === 'year' ? newest - YEAR_SECONDS : 0)
  return (
    <Card
      title="建議先復盤"
      scope={`標準棋裡你精準度最低的 ${list.length} 盤`}
      className={props.className}
    >
      <ToggleGroup
        label="範圍"
        value={range}
        onChange={setRange}
        options={[
          { value: 'year', label: '最近一年' },
          { value: 'all', label: '全部' },
        ]}
      />
      <ol className="mt-2">
        {list.map((game) => (
          <li key={game.url} className="border-t border-line first:border-t-0">
            <a
              href={game.url}
              target="_blank"
              rel="noreferrer"
              className="group flex items-center gap-3 py-2.5"
            >
              <OutcomeBadge outcome={game.outcome} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium group-hover:underline">
                  {SIDE_LABEL[game.side]}對 {game.opponent}
                </span>
                <span className="block text-sm text-muted">
                  {formatDate(game.endTime)}，{timeClassLabel(game.timeClass)}，
                  <span className="inline-block">{formatMoves(game.moves.slice(0, 4))}</span>
                </span>
              </span>
              <span className="text-lg font-bold">{game.accuracy!.toFixed(1)}</span>
            </a>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-sm text-muted">點一盤會開 Chess.com 的對局頁。</p>
    </Card>
  )
}
