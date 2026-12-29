// 把 public/data 裡的標準棋全部先分析好，存成 public/data/analyses.json，網站打開就能直接看結果。
// 用的是網站自己的 analyseGame 和同一個引擎檔案，結果和在瀏覽器裡跑一樣。
//
//   npm run analyze                        全部（已經分析過、而且還能用的會跳過）
//   npm run analyze -- 287374736 299280632 只跑這幾盤
//   npm run analyze -- --limit 5           這次最多跑 5 盤
//
// 每跑完一盤就存檔，隨時可以按 Ctrl+C，下次從沒跑完的那盤接著跑。一次只開一個引擎，用一般優先權。
// 每盤開始前先量 CPU，超過 70% 就等它降下來。硬跑的話引擎搶不到時間，會被誤判成當機。
import { spawn } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { constants, cpus, setPriority, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { createServer } from 'vite'
import { FIXTURE_IDS } from './fixture-ids.mjs'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const OUT = 'public/data/analyses.json'
const ENGINE = 'stockfish-19-lite-single'
const { values, positionals: ids } = parseArgs({
  allowPositionals: true,
  options: { limit: { type: 'string' } },
})
const limit = values.limit === undefined ? undefined : Number(values.limit)
if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) {
  console.error('--limit 後面要接正整數')
  process.exit(1)
}

const priority = constants.priority.PRIORITY_NORMAL
setPriority(priority)

/** 檔案壞掉時直接停下來，不要拿空的蓋過去。 */
function readSaved() {
  let text
  try {
    text = readFileSync(OUT, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
  return JSON.parse(text).analyses
}

// 專案是 ESM，Node 會看錯引擎檔案的格式，所以先複製到外面再跑
const dir = mkdtempSync(join(tmpdir(), 'chess-engine-'))
for (const ext of ['js', 'wasm']) {
  copyFileSync(`public/engine/${ENGINE}.${ext}`, join(dir, `${ENGINE}.${ext}`))
}

let child = null
let childClosed = Promise.resolve()
process.on('exit', () => {
  child?.kill()
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch {
    // 暫存資料夾刪不掉就算了，系統會清
  }
})

/** 把命令列的引擎包成 StockfishEngine 要的 Worker。 */
function createWorker() {
  const engine = spawn(process.execPath, [join(dir, `${ENGINE}.js`)], {
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  })
  child = engine
  childClosed = new Promise((resolve) => engine.once('close', resolve).once('error', resolve))
  setPriority(engine.pid, priority)
  const worker = {
    onmessage: null,
    onerror: null,
    postMessage: (command) => engine.stdin.write(`${command}\n`),
    terminate: () => {
      worker.onerror = null
      engine.kill()
    },
  }
  const crashed = (message) => worker.onerror?.({ message, preventDefault() {} })
  engine.on('error', (error) => crashed(error.message))
  engine.on('close', (code) => crashed(`引擎程序結束了（${code}）`))
  // 引擎已經關掉時寫不進去，上面的 close 會處理
  engine.stdin.on('error', () => {})
  let rest = ''
  engine.stdout.on('data', (data) => {
    const lines = (rest + data).split('\n')
    rest = lines.pop()
    if (lines.length) worker.onmessage?.({ data: lines.join('\n') })
  })
  return worker
}

const controller = new AbortController()

const MAX_LOAD = 0.7
const SAMPLE_MS = 5_000
const WAIT_MS = 30_000
const GIVE_UP_MS = 60 * 60_000

/** 這幾秒內全機的 CPU 使用率，0 到 1。 */
async function cpuLoad() {
  const read = () =>
    cpus().reduce(
      (sum, { times }) => ({
        idle: sum.idle + times.idle,
        total: sum.total + times.user + times.nice + times.sys + times.idle + times.irq,
      }),
      { idle: 0, total: 0 },
    )
  const before = read()
  await sleep(SAMPLE_MS, undefined, { signal: controller.signal })
  const after = read()
  return 1 - (after.idle - before.idle) / (after.total - before.total)
}

/** CPU 降到 70% 以下才回傳 true；等了一小時還是太忙就回傳 false，不硬跑。 */
async function waitForCpu() {
  const start = Date.now()
  let waited = false
  for (;;) {
    const load = await cpuLoad()
    if (load <= MAX_LOAD) {
      if (waited) console.log(`CPU 降到 ${Math.round(load * 100)}%，繼續。`)
      return true
    }
    if (Date.now() - start > GIVE_UP_MS) return false
    if (!waited) console.log(`CPU 現在 ${Math.round(load * 100)}%，等降到 70% 以下再跑。`)
    waited = true
    await sleep(WAIT_MS, undefined, { signal: controller.signal })
  }
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) {
  process.once(signal, () => {
    console.log('正在停止，跑完的都已經存好。')
    controller.abort()
  })
}

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: 'custom',
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
})
let failed = 0
try {
  const { StockfishEngine } = await server.ssrLoadModule('/src/engine/stockfishWorker.ts')
  const { analyseGame } = await server.ssrLoadModule('/src/engine/gameAnalyzer.ts')
  const { compactAnalysis, formatBundle, planBatch } = await server.ssrLoadModule('/src/engine/batch.ts')
  const { summarizeAll } = await server.ssrLoadModule('/src/lib/games.ts')

  const { games } = JSON.parse(readFileSync('public/data/robintwno1_all_games.json', 'utf8'))
  const { todo, done } = planBatch(summarizeAll(games), readSaved(), { ids, first: FIXTURE_IDS, limit })
  console.log(`已經有 ${done.length} 盤可以用，這次要跑 ${todo.length} 盤。`)

  const results = new Map(done.map((analysis) => [analysis.gameUrl, analysis]))
  let unsaved = false
  /** 先寫到旁邊再換過去，中途斷掉也不會留下半個檔案。 */
  const save = () => {
    unsaved = true
    writeFileSync(`${OUT}.tmp`, formatBundle([...results.values()]))
    renameSync(`${OUT}.tmp`, OUT)
    unsaved = false
  }

  for (const [i, game] of todo.entries()) {
    if (controller.signal.aborted) break
    if (!(await waitForCpu().catch(() => false))) {
      if (!controller.signal.aborted) console.log('等了一小時 CPU 還是太忙，先停在這裡，之後再跑一次就會接著做。')
      break
    }
    const label = `[${i + 1}/${todo.length}] ${game.url.split('/').at(-1)}，${game.moves.length} 個半回合`
    const engine = new StockfishEngine(createWorker, async () => {})
    const start = performance.now()
    try {
      const analysis = await analyseGame(game, engine, { signal: controller.signal })
      results.set(game.url, compactAnalysis(analysis))
      const own = analysis.marks.filter((mark) => mark.side === game.side).length
      console.log(`${label}，${((performance.now() - start) / 1000).toFixed(1)} 秒，自己的失誤 ${own} 個`)
      save()
    } catch (error) {
      if (controller.signal.aborted) break
      failed++
      console.error(`${label}，失敗：${error.message}`, error.cause ?? '')
    } finally {
      engine.dispose()
      await childClosed
    }
  }
  // 檔案剛好被別的程式占用時可能沒存到，最後再存一次
  if (unsaved) save()
  console.log(`${OUT} 目前有 ${results.size} 盤。${failed ? `這次有 ${failed} 盤出錯，再跑一次就會重試。` : ''}`)
} catch (error) {
  failed++
  console.error(error.name === 'UserError' ? error.message : error)
} finally {
  await server.close()
}
process.exit(failed ? 1 : 0)
