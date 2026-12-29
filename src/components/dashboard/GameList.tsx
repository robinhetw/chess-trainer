import { useState } from 'react'
import { Link } from 'react-router-dom'
import { analysisQueue } from '../../engine/analysisQueue'
import { reviewPath } from '../../lib/gameId'
import {
  OUTCOME_LABEL,
  SIDE_LABEL,
  formatDate,
  reasonLabel,
  rulesLabel,
  timeClassLabel,
} from '../../lib/labels'
import { formatMoves } from '../../lib/stats'
import { useAnalysedUrls } from '../../store/useAnalysedUrls'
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
  /** null 代表不在選取模式 */
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const analysed = useAnalysedUrls()

  const filtered = games
    .filter(
      (g) =>
        (timeClass === 'all' || g.timeClass === timeClass) &&
        (rules === 'all' || g.rules === rules) &&
        (outcome === 'all' || g.outcome === outcome),
    )
    .reverse()
  const visible = filtered.slice(0, limit)
  const canSelect = (game: GameSummary) =>
    game.isStandard && game.moves.length > 0 && !analysed.has(game.url)
  const selectable = visible.filter(canSelect)
  const chosen = games.filter((game) => selected?.has(game.url) && canSelect(game))

  function toggle(url: string) {
    const next = new Set(selected)
    if (!next.delete(url)) next.add(url)
    setSelected(next)
  }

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
    <Card title="所有對局" scope="包含 Chess960。Chess960 只列在這裡，不進開局統計，也不做引擎分析">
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
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-sm text-muted" data-testid="game-count">
          符合條件的有 {filtered.length} 盤
        </p>
        {!selected && (
          <button
            type="button"
            onClick={() => setSelected(new Set())}
            className="rounded-md border border-board px-3 py-1.5 text-sm font-medium text-board hover:bg-board-soft"
          >
            選多盤一起分析
          </button>
        )}
      </div>
      {selected && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-board-soft p-3 text-sm">
          <p className="w-full">
            勾選要分析的對局。分析過的和 Chess960 不能勾。一盤大約半分鐘到一分鐘多，分析時可以換頁，但不要關掉網頁。
          </p>
          <button
            type="button"
            disabled={!chosen.length}
            onClick={() => {
              // 從最近的開始
              analysisQueue.add(chosen.map((game) => game.url).reverse())
              setSelected(null)
            }}
            className="rounded-md bg-board px-3 py-1.5 font-medium text-white hover:bg-board/90 disabled:opacity-50"
          >
            分析這 {chosen.length} 盤
          </button>
          <button
            type="button"
            disabled={!selectable.length}
            onClick={() => setSelected(new Set([...selected, ...selectable.map((g) => g.url)]))}
            className="rounded-md border border-line bg-card px-3 py-1.5 hover:border-board disabled:opacity-50"
          >
            勾選目前列出的 {selectable.length} 盤
          </button>
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="rounded-md px-3 py-1.5 underline"
          >
            不選了
          </button>
        </div>
      )}
      <ul className="mt-2" aria-label="對局清單">
        {visible.map((game) => (
          <li key={game.url} className="flex items-center border-t border-line">
            {selected && (
              <label className="-ml-2 flex size-11 shrink-0 items-center justify-center">
                <input
                  type="checkbox"
                  aria-label={`選取對 ${game.opponent}，${formatDate(game.endTime)}`}
                  className="size-5 accent-board disabled:opacity-30"
                  disabled={!canSelect(game)}
                  checked={selected.has(game.url) && canSelect(game)}
                  onChange={() => toggle(game.url)}
                />
              </label>
            )}
            <Link
              to={reviewPath(game.url)}
              className="group flex min-h-15 min-w-0 flex-1 items-center gap-3 py-2"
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
                  {analysed.has(game.url) && <span className="text-board">，已分析</span>}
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
            </Link>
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
