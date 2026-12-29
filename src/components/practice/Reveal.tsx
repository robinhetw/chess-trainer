import { Link } from 'react-router-dom'
import { playLine } from '../../engine/lines'
import { SEVERITY_LABEL } from '../../lib/explain'
import { reviewPath } from '../../lib/gameId'
import { formatDate } from '../../lib/labels'
import { type Judgement, describeAnswer, describeLoss } from '../../practice/judge'
import type { Occurrence, Pool, Question } from '../../practice/questions'
import { CATEGORY_LABEL, moveNumber } from '../../practice/reasons'

interface Props {
  question: Question
  games: Pool['games']
  /** 這次走的，UCI。直接看答案時是 null */
  move: string | null
  /** null 是引擎沒算出來，還沒自己判斷 */
  judgement: Judgement | null
  /** 有最佳手的後續可以一步步看 */
  canBrowse: boolean
}

/** 揭曉答案。作答之前不能放進畫面。 */
export default function Reveal({ question, games, move, judgement, canBrowse }: Props) {
  const { main, occurrences, fen, side } = question
  const san = move && playLine(fen, [move])[0]?.san
  const others = occurrences.filter((one) => one !== main)
  return (
    <div className="space-y-4">
      <dl className="space-y-3">
        {san && judgement && judgement.how !== 'game' && (
          <Row label="你這次走" value={san}>
            {describeAnswer(judgement, side)}
          </Row>
        )}
        <Row label="你當時走" value={main.playedSan}>
          {describeLoss(main)}。{judgement?.how === 'game' && describeAnswer(judgement, side)}
        </Row>
        <Row label="引擎最佳" value={main.bestSan} />
        <div>
          <dt className="text-sm text-muted">為什麼</dt>
          <dd className="mt-0.5">
            <span className="mr-2 inline-block rounded bg-board-soft px-1.5 py-0.5 text-sm font-bold text-board">
              {CATEGORY_LABEL[main.reason.category]}
            </span>
            <span data-testid="reason">{main.reason.text}</span>
            {canBrowse && (
              <span className="mt-1 block text-sm text-muted">
                按棋盤下面的「看 {main.bestSan} 好在哪」，一步一步看原因。
              </span>
            )}
          </dd>
        </div>
      </dl>
      <div className="border-t border-line pt-3 text-sm">
        <GameLink one={main} games={games} />
        {others.length > 0 && (
          <details className="mt-2">
            <summary className="cursor-pointer">
              這個局面你一共走錯 {occurrences.length} 次，看其他 {others.length} 次
            </summary>
            <ul className="mt-2 space-y-2">
              {others.map((one) => (
                <li key={one.id}>
                  走 {one.playedSan}，{describeLoss(one)}。
                  <GameLink one={one} games={games} />
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </div>
  )
}

function Row(props: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted">{props.label}</dt>
      <dd>
        <span className="text-lg font-bold">{props.value}</span>
        {props.children && <span className="block">{props.children}</span>}
      </dd>
    </div>
  )
}

/** 另開分頁，做到一半的練習才不會中斷。 */
function GameLink({ one, games }: { one: Occurrence; games: Pool['games'] }) {
  const game = games.get(one.gameUrl)
  if (!game) return null
  return (
    <Link
      to={`${reviewPath(one.gameUrl)}?ply=${one.ply}`}
      target="_blank"
      className="block py-1 text-board underline"
    >
      看原本那盤：{formatDate(game.endTime)} 對 {game.opponent}，第 {moveNumber(one.ply)} 步
      {one.severity && `（${SEVERITY_LABEL[one.severity]}）`}
    </Link>
  )
}
