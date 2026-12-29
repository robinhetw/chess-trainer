import { Link } from 'react-router-dom'
import { parseMoves } from '../../lib/games'
import { SIDE_LABEL } from '../../lib/labels'
import {
  BAD_SCORE,
  GOOD_SCORE,
  HOTSPOT_SCORE,
  MIN_OPENING_GAMES,
  type OpeningLine,
  type Tally,
  openingLines,
  tally,
} from '../../lib/stats'
import { openingPath } from '../../practice/openings'
import type { GameSummary, Side } from '../../types'
import Card from '../Card'

const pct = (ratio: number) => `${Math.round(ratio * 100)}%`

export default function Openings({ games }: { games: GameSummary[] }) {
  return (
    <section aria-label="開局紅黑榜">
      <h2 className="text-lg font-bold">開局紅黑榜</h2>
      <p className="mt-0.5 max-w-3xl text-sm text-muted">
        只算標準棋，同一條開局至少下過 {MIN_OPENING_GAMES} 盤才列入。得分率是贏算 1
        分、和算半分：{pct(GOOD_SCORE)} 以上進紅榜，{pct(BAD_SCORE)} 以下進黑榜，
        {pct(HOTSPOT_SCORE)} 以下標成失分熱點。後面的變化也會算進前面的開局，所以盤數會重疊。
      </p>
      <div className="mt-3 grid gap-5 lg:grid-cols-2">
        <SideCard games={games} side="white" />
        <SideCard games={games} side="black" />
      </div>
    </section>
  )
}

function SideCard({ games, side }: { games: GameSummary[]; side: Side }) {
  const lines = openingLines(games, side)
  const total = tally(games.filter((g) => g.isStandard && g.side === side)).total
  return (
    <Card title={SIDE_LABEL[side]} scope={`標準棋共 ${total} 盤`}>
      <Group title="黑榜，常丟分" lines={lines.filter((l) => l.group === 'bad')} practice={side} />
      <Group title="紅榜，常拿分" lines={lines.filter((l) => l.group === 'good').reverse()} />
      <Group title="中間，輸贏差不多" lines={lines.filter((l) => l.group === 'even')} hideEmpty />
    </Card>
  )
}

function Group(props: {
  title: string
  lines: OpeningLine[]
  hideEmpty?: boolean
  /** 有給就加上「練這條」 */
  practice?: Side
}) {
  if (props.hideEmpty && props.lines.length === 0) return null
  return (
    <div className="mt-5 first:mt-0">
      <h3 className="border-b border-line pb-1.5 text-sm font-bold">{props.title}</h3>
      {props.lines.length === 0 ? (
        <p className="py-3 text-sm text-muted">目前沒有盤數夠多的開局</p>
      ) : (
        <ul>
          {props.lines.map((line) => (
            <li key={line.name} data-opening={line.name} className="border-b border-line py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-medium">
                  {line.name}
                  {line.isHotspot && (
                    <span className="ml-2 inline-block rounded bg-loss/10 px-1.5 py-0.5 text-xs font-bold text-[#a82324]">
                      ▲ 失分熱點
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-lg font-bold">{pct(line.score)}</span>
              </div>
              <ResultBar tally={line.tally} />
              <div className="mt-1 flex items-center justify-between gap-3">
                <p className="text-sm text-muted">
                  {line.tally.total} 盤：{line.tally.win} 勝 {line.tally.loss} 敗 {line.tally.draw} 和
                </p>
                {props.practice && (
                  <Link
                    to={openingPath(props.practice, parseMoves(line.name))}
                    aria-label={`練這條：${SIDE_LABEL[props.practice]} ${line.name}`}
                    className="shrink-0 rounded-md border border-board px-3 py-1.5 text-sm font-medium text-board hover:bg-board-soft"
                  >
                    練這條
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** 藍勝、灰和、紅敗；數字寫在下方，長條只是輔助。 */
function ResultBar({ tally: t }: { tally: Tally }) {
  const parts = [
    { count: t.win, color: 'bg-win' },
    { count: t.draw, color: 'bg-draw' },
    { count: t.loss, color: 'bg-loss' },
  ]
  return (
    <div aria-hidden className="mt-1.5 flex h-2 gap-0.5 overflow-hidden rounded-sm">
      {parts.map(
        (part) =>
          part.count > 0 && (
            <div key={part.color} className={part.color} style={{ flexGrow: part.count }} />
          ),
      )}
    </div>
  )
}
