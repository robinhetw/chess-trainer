import { useState } from 'react'
import {
  OUTCOME_LABEL,
  SIDE_LABEL,
  formatDate,
  reasonLabel,
  rulesLabel,
  timeClassLabel,
} from '../../lib/labels'
import { formatMoves } from '../../lib/stats'
import type { GameSummary, Outcome } from '../../types'
import Card from '../Card'
import OutcomeBadge from '../OutcomeBadge'
import ToggleGroup from '../ToggleGroup'

const PAGE = 20
const ALL = { value: 'all', label: '全部' }

export default function GameList({ games }: { games: GameSummary[] }) {
  const [timeClass, setTimeClass] = useState('all')
  const [rules, setRules] = useState('all')
  const [outcome, setOutcome] = useState<Outcome | 'all'>('all')
  const [limit, setLimit] = useState(PAGE)

  const filtered = games
    .filter(
      (g) =>
        (timeClass === 'all' || g.timeClass === timeClass) &&
        (rules === 'all' || g.rules === rules) &&
        (outcome === 'all' || g.outcome === outcome),
    )
    .reverse()

  /** 換篩選條件時，清單回到第一頁。 */
  const reset =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value)
      setLimit(PAGE)
    }
  const options = (values: string[], label: (value: string) => string) => [
    ALL,
    ...[...new Set(values)].map((value) => ({ value, label: label(value) })),
  ]

  return (
    <Card title="所有對局" scope="包含 Chess960。Chess960 只列在這裡，不進開局統計，之後也不做引擎分析">
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <ToggleGroup
          label="時限"
          value={timeClass}
          onChange={reset(setTimeClass)}
          options={options(
            games.map((g) => g.timeClass),
            timeClassLabel,
          )}
        />
        <ToggleGroup
          label="規則"
          value={rules}
          onChange={reset(setRules)}
          options={options(
            games.map((g) => g.rules),
            rulesLabel,
          )}
        />
        <ToggleGroup<Outcome | 'all'>
          label="結果"
          value={outcome}
          onChange={reset(setOutcome)}
          options={[
            { value: 'all', label: '全部' },
            { value: 'win', label: OUTCOME_LABEL.win },
            { value: 'loss', label: OUTCOME_LABEL.loss },
            { value: 'draw', label: OUTCOME_LABEL.draw },
          ]}
        />
      </div>
      <p className="mt-4 text-sm text-muted" data-testid="game-count">
        符合條件的有 {filtered.length} 盤
      </p>
      <ul className="mt-2" aria-label="對局清單">
        {filtered.slice(0, limit).map((game) => (
          <li key={game.url} className="border-t border-line">
            <a
              href={game.url}
              target="_blank"
              rel="noreferrer"
              className="group flex min-h-15 items-center gap-3 py-2"
            >
              <OutcomeBadge outcome={game.outcome} />
              <span className="min-w-0 flex-1 md:flex md:items-center md:gap-4">
                <span className="flex font-medium group-hover:underline md:w-64">
                  <span className="truncate">
                    {SIDE_LABEL[game.side]}對 {game.opponent}
                  </span>
                  <span className="shrink-0 font-normal text-muted">（{game.opponentRating}）</span>
                </span>
                <span className="block text-sm text-muted md:w-64">
                  {formatDate(game.endTime)}，{timeClassLabel(game.timeClass)}，
                  {reasonLabel(game.reason)}
                </span>
                <span className="block truncate text-sm md:flex-1">
                  {game.isStandard ? (
                    formatMoves(game.moves.slice(0, 4)) || '沒有走子'
                  ) : (
                    <span className="rounded bg-board-soft px-1.5 py-0.5 text-board">
                      {rulesLabel(game.rules)}
                    </span>
                  )}
                </span>
              </span>
              <span className="w-16 shrink-0 text-right">
                {game.accuracy === null ? (
                  <span className="text-sm text-muted">無精準度</span>
                ) : (
                  <>
                    <span className="font-bold">{game.accuracy.toFixed(1)}</span>
                    <span className="block text-xs text-muted">精準度</span>
                  </>
                )}
              </span>
            </a>
          </li>
        ))}
      </ul>
      {filtered.length > limit && (
        <button
          type="button"
          onClick={() => setLimit(limit + PAGE)}
          className="mt-3 w-full rounded-md border border-line py-2.5 font-medium hover:border-board"
        >
          再看 {Math.min(PAGE, filtered.length - limit)} 盤
        </button>
      )}
    </Card>
  )
}
