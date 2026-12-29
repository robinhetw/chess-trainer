import {
  type Accuracy,
  type CategoryChange,
  type CategoryTrend,
  MIN_EARLIER_GAMES,
  accuracySince,
  categoryTrend,
  mastery,
} from '../../practice/effect'
import type { Pool } from '../../practice/questions'
import { CATEGORY_LABEL } from '../../practice/reasons'
import type { Day } from '../../practice/schedule'
import { useProgress } from '../../practice/store'
import type { GameSummary } from '../../types'
import Card from '../Card'

interface Props {
  games: GameSummary[]
  pool: Pool
  today: Day
}

/** 練習有沒有用：答題的成績，和實戰裡各類失誤變多還是變少。 */
export default function PracticeEffect({ games, pool, today }: Props) {
  const { progress } = useProgress()
  const { mastered, practised, total } = mastery(pool, progress)
  return (
    <Card title="練習成效" scope="答題每題每天只算第一次；失誤次數看的是實戰">
      <div className="grid gap-6 lg:grid-cols-5">
        <dl className="grid grid-cols-3 gap-3 self-start lg:col-span-2">
          <Figure label="近 7 天答對率" {...accuracyText(accuracySince(progress, today, 7))} />
          <Figure label="近 30 天答對率" {...accuracyText(accuracySince(progress, today, 30))} />
          <Figure
            label="已掌握"
            value={`${mastered} 題`}
            note={`到期複習時連續答對 3 次才算。${total} 題裡做過 ${practised} 題`}
          />
        </dl>
        <div className="lg:col-span-3">
          <Trend trend={categoryTrend(pool, games)} />
        </div>
      </div>
    </Card>
  )
}

function accuracyText({ answered, correct }: Accuracy) {
  if (!answered) return { value: '還沒有', note: '這段時間沒做過題' }
  return {
    value: `${Math.round((correct / answered) * 100)}%`,
    note: `答了 ${answered} 題，對 ${correct} 題`,
  }
}

function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd>
        <span className="text-xl font-bold sm:text-2xl">{value}</span>
        <span className="mt-0.5 block text-sm text-muted">{note}</span>
      </dd>
    </div>
  )
}

function Trend({ trend: { recentGames, earlierGames, rows } }: { trend: CategoryTrend }) {
  const title = <h3 className="font-bold">實戰裡各類失誤的變化</h3>
  if (earlierGames < MIN_EARLIER_GAMES) {
    return (
      <>
        {title}
        <p className="mt-1 text-sm text-muted">
          分析過的棋只有 {recentGames + earlierGames} 盤，還比不出變化。至少要有{' '}
          {recentGames + MIN_EARLIER_GAMES} 盤才會顯示。
        </p>
      </>
    )
  }
  if (!rows.length) {
    return (
      <>
        {title}
        <p className="mt-1 text-sm text-muted">分析過的棋裡沒有找到失誤。</p>
      </>
    )
  }
  return (
    <>
      {title}
      <p className="mt-0.5 text-sm text-muted">
        平均每 10 盤出現幾次。最近 {recentGames} 盤和更早的 {earlierGames} 盤比，越少越好。
      </p>
      <table className="mt-2 w-full text-left">
        <thead>
          <tr className="text-sm text-muted">
            <th className="py-1.5 pr-2 font-normal">類型</th>
            <th className="py-1.5 pr-2 text-right font-normal">更早</th>
            <th className="py-1.5 pr-2 text-right font-normal">最近</th>
            <th className="py-1.5 text-right font-normal">變化</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.category} className="border-t border-line">
              <th scope="row" className="py-2 pr-2 font-medium">
                {CATEGORY_LABEL[row.category]}
              </th>
              <Rate rate={row.earlierRate} count={row.earlier} />
              <Rate rate={row.recentRate} count={row.recent} />
              <td className="py-2 text-right whitespace-nowrap">{changeText(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-sm text-muted">
        括號裡是實際次數。次數少的時候，差一點多半只是碰巧。
      </p>
    </>
  )
}

function Rate({ rate, count }: { rate: number; count: number }) {
  return (
    <td className="py-2 pr-2 text-right whitespace-nowrap">
      {rate.toFixed(1)} <span className="text-sm text-muted">（{count}）</span>
    </td>
  )
}

function changeText({ recentRate, earlierRate }: CategoryChange): string {
  // 用畫面上看得到的數字相減，才不會出現「3.2 變 3.2，多 0.1」
  const change = Number(recentRate.toFixed(1)) - Number(earlierRate.toFixed(1))
  const size = Math.abs(change).toFixed(1)
  if (size === '0.0') return '一樣'
  return change < 0 ? `少 ${size}` : `多 ${size}`
}
