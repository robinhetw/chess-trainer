import { OUTCOME_LABEL, SIDE_LABEL, formatDate, percent } from '../../lib/labels'
import { type Tally, tally, winRate } from '../../lib/stats'
import type { GameSummary } from '../../types'
import Card from '../Card'
import OutcomeBadge from '../OutcomeBadge'

const RECENT = 30

const recordText = (t: Tally) => `${t.win} 勝 ${t.loss} 敗 ${t.draw} 和`

export default function Record({ games }: { games: GameSummary[] }) {
  const standard = games.filter((g) => g.isStandard)
  const recent = standard.slice(-RECENT)
  const recentTally = tally(recent)
  const rows = [
    { label: '標準棋', tally: tally(standard) },
    { label: 'Chess960', tally: tally(games.filter((g) => g.rules === 'chess960')) },
    { label: '全部對局', tally: tally(games) },
  ]

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <Card
        title={`近 ${recent.length} 盤`}
        scope={`只算標準棋${recent[0] ? `，從 ${formatDate(recent[0].endTime)} 起` : ''}，左上最舊、右下最新`}
        className="lg:col-span-3"
      >
        <p className="flex flex-wrap items-baseline gap-x-3">
          <span className="text-2xl font-bold" data-testid="recent-record">
            {recordText(recentTally)}
          </span>
          <span className="text-muted">勝率 {percent(winRate(recentTally))}</span>
        </p>
        <ol className="mt-4 grid w-fit grid-cols-10 gap-1.5 sm:grid-cols-15">
          {recent.map((game) => {
            const title = `${formatDate(game.endTime)} ${SIDE_LABEL[game.side]}對 ${game.opponent}，${OUTCOME_LABEL[game.outcome]}`
            return (
              <li key={game.url}>
                <a href={game.url} target="_blank" rel="noreferrer" title={title} aria-label={title}>
                  <OutcomeBadge outcome={game.outcome} size="size-6 text-xs sm:size-8 sm:text-sm" />
                </a>
              </li>
            )
          })}
        </ol>
      </Card>

      <Card title="整體勝率" scope="從 2020 年第一盤算起，和棋不算贏" className="lg:col-span-2">
        <table className="w-full text-left">
          <thead className="sr-only">
            <tr>
              <th>範圍</th>
              <th>戰績</th>
              <th>勝率</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-t border-line first:border-t-0">
                <th scope="row" className="py-2.5 pr-2 font-medium">
                  {row.label}
                  <span className="block text-sm font-normal text-muted">{row.tally.total} 盤</span>
                </th>
                <td className="py-2.5 pr-2 text-sm">{recordText(row.tally)}</td>
                <td className="py-2.5 text-right text-xl font-bold">
                  {row.tally.total ? percent(winRate(row.tally)) : '無'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  )
}
