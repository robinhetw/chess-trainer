import GameList from '../components/dashboard/GameList'
import ReviewFirst from '../components/dashboard/ReviewFirst'
import { useGames } from '../store/useGames'

export default function ReviewPicker() {
  const { games, imported, importError } = useGames()
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">單盤復盤</h1>
        <p className="mt-1 text-muted">挑一盤棋，看哪一步開始吃虧、對手接著怎麼懲罰。</p>
      </div>
      {importError && (
        <p role="alert" className="text-sm text-loss">
          {importError}重新整理網頁再試一次。
        </p>
      )}
      {games.length > 0 ? (
        <>
          <ReviewFirst games={games} />
          <GameList games={games} />
        </>
      ) : (
        !importError && <p>{imported ? '目前沒有對局。' : '正在載入對局。'}</p>
      )}
    </div>
  )
}
