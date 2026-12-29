import { formatDate } from '../../lib/labels'
import type { ProfileStats } from '../../types'

export default function Ratings({ stats }: { stats: ProfileStats | null }) {
  const daily = stats?.chess_daily
  const rapid = stats?.chess_rapid
  const tactics = stats?.tactics?.highest
  const tiles = [
    {
      label: 'Daily',
      rating: daily?.last?.rating,
      note: daily?.best && `最高 ${daily.best.rating}`,
      date: daily?.last?.date,
    },
    {
      label: 'Rapid',
      rating: rapid?.last?.rating,
      note: rapid?.best && `最高 ${rapid.best.rating}`,
      date: rapid?.last?.date,
    },
    {
      label: 'Tactics 最高分',
      rating: tactics?.rating,
      note: '目前分數沒公開',
      date: tactics?.date,
    },
  ]
  return (
    <section aria-label="積分" className="grid grid-cols-3 rounded-lg border border-line bg-card">
      {tiles.map((tile) => (
        <div key={tile.label} className="border-l border-line p-3 first:border-l-0 sm:p-5">
          <h2 className="text-sm text-muted">{tile.label}</h2>
          <p className="mt-1 text-3xl font-bold sm:text-4xl">{tile.rating ?? '無'}</p>
          <p className="mt-1 text-xs text-muted sm:text-sm">
            {tile.note}
            {tile.date && <span className="block">{formatDate(tile.date)}</span>}
          </p>
        </div>
      ))}
    </section>
  )
}
