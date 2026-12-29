import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import AnalysisBar from './components/AnalysisBar'
import ErrorBoundary from './components/ErrorBoundary'
import { play, setSound, useSoundOn } from './lib/sound'
import Dashboard from './pages/Dashboard'
import GameReview from './pages/GameReview'
import Lab from './pages/Lab'
import LabSession from './pages/LabSession'
import NotBuiltYet from './pages/NotBuiltYet'
import ReviewPicker from './pages/ReviewPicker'

const NAV = [
  { to: '/', label: '總覽' },
  { to: '/review', label: '單盤復盤' },
  { to: '/lab', label: '錯題本' },
]

function SoundButton() {
  const on = useSoundOn()
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => {
        setSound(!on)
        // 打開時響一聲，馬上知道音量
        play('move')
      }}
      className="absolute top-2 right-4 rounded-md border border-white/40 px-2.5 py-1.5 text-sm hover:border-white focus-visible:outline-white sm:static"
    >
      聲音：{on ? '開' : '關'}
    </button>
  )
}

export default function App() {
  const { pathname } = useLocation()
  return (
    <div className="flex min-h-screen flex-col">
      <header className="bg-board text-white">
        <div className="relative mx-auto flex max-w-6xl flex-col gap-x-8 px-4 sm:flex-row sm:items-center sm:justify-between">
          <span className="pt-3 text-lg font-bold sm:py-3">Robin 的復盤室</span>
          <nav aria-label="主選單" className="-mx-2 flex">
            {NAV.map(({ to, label }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                className={({ isActive }) =>
                  `border-b-3 px-2.5 py-3 text-sm whitespace-nowrap focus-visible:outline-white sm:px-4 sm:text-base ${
                    isActive
                      ? 'border-white font-bold'
                      : 'border-transparent text-white/80 hover:text-white'
                  }`
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>
          <SoundButton />
        </div>
      </header>

      <AnalysisBar />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">
        {/* 用路徑當 key，某一頁壞掉時還能換到別頁 */}
        <ErrorBoundary key={pathname}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/review" element={<ReviewPicker />} />
            <Route path="/review/:gameId" element={<GameReview />} />
            <Route path="/lab" element={<Lab />} />
            <Route path="/lab/:set" element={<LabSession />} />
            <Route
              path="/inspector"
              element={
                <NotBuiltYet title="局面快診">
                  之後可以貼上 FEN 或 PGN，看引擎推薦哪三步，再跟你想走的那步比。
                </NotBuiltYet>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ErrorBoundary>
      </main>

      <footer className="border-t border-line py-6 text-sm text-muted">
        <div className="mx-auto max-w-6xl space-y-1 px-4">
          <p>對局與積分來自 Chess.com 公開資料。本站是個人練習用，和 Chess.com 沒有關係。</p>
          <p>
            分析引擎是 Stockfish 19，以{' '}
            <a className="underline" href={`${import.meta.env.BASE_URL}engine/Copying.txt`}>
              GPL-3.0
            </a>{' '}
            授權使用，
            <a className="underline" href="https://github.com/nmrugg/stockfish.js">
              引擎原始碼
            </a>
            。
          </p>
        </div>
      </footer>
    </div>
  )
}
