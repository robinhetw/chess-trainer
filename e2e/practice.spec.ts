import { type Page, expect, test } from '@playwright/test'
import { buildPracticeBundle } from '../src/practice/bundle'
import { openingPath, practiceLine, weakLines } from '../src/practice/openings'
import { type Pool, type Question, buildPool, collectOccurrences, positionKey } from '../src/practice/questions'
import { byUrl, fixtureAnalyses, games } from '../src/practice/testData'
import type { GameAnalysis } from '../src/types'
import { bundledData } from './data'

/** 固定的 17 盤真實分析 */
const analyses = fixtureAnalyses()
const pool = poolOf(analyses)
const KEY = 'chess-trainer:practice:v1'

function poolOf(list: GameAnalysis[]): Pool {
  return buildPool(
    games,
    new Map(list.map((row) => [row.gameUrl, collectOccurrences(byUrl.get(row.gameUrl)!, row)])),
  )
}

let problems: string[]
test.beforeEach(async ({ page }) => {
  problems = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(String(error)))
  await page.route('https://api.chess.com/**', (route) => route.abort())
  await serve(page, analyses)
  await setDay(page, '2026-12-29')
})

async function serve(page: Page, list: GameAnalysis[]) {
  await page.route('**/data/*.json', (route) => {
    const url = route.request().url()
    return route.fulfill({ json: url.includes('analyses') ? { analyses: list } : bundledData(url) })
  })
}
/** 只改日期，計時器照常跑。 */
const setDay = (page: Page, day: string) => page.clock.setFixedTime(new Date(`${day}T10:00:00`))

const board = (page: Page) => page.getByTestId('board')
async function current(page: Page): Promise<Question> {
  await expect(page.getByRole('heading', { name: '這裡你會走哪一步？' })).toBeVisible()
  const fen = await board(page).getAttribute('data-fen')
  return pool.questions.find((q) => q.fen === fen)!
}
async function play(page: Page, uci: string) {
  await page.locator(`[data-square="${uci.slice(0, 2)}"]`).click()
  await page.locator(`[data-square="${uci.slice(2, 4)}"]`).click()
  const names: Record<string, string> = { q: '皇后', r: '城堡', b: '象', n: '馬' }
  if (uci[4]) await page.getByRole('button', { name: names[uci[4]], exact: true }).click()
}
const progress = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), KEY)

async function expectNoOverflow(page: Page) {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(extra).toBeLessThanOrEqual(0)
}

test('錯題本：題數對得上，答對會說明，隔天再出，重新整理後進度還在', async ({ page }) => {
  await page.goto('./#/lab')
  const total = pool.questions.filter((q) => q.isMistake).length
  expect(total).toBeGreaterThanOrEqual(30)
  await expect(page.getByTestId('question-count')).toHaveText(`${total} 題`)
  await page.getByRole('link', { name: '做 5 題新的' }).click()

  const question = await current(page)
  await play(page, question.main.best)
  const answer = page.getByRole('region', { name: '答案' })
  await expect(answer.getByRole('heading', { name: '答對了' })).toBeVisible()
  await expect(answer).toContainText('這就是最好的一步。')
  await expect(answer).toContainText('下次 12/30 再考你。')

  await page.reload()
  expect((await current(page)).id).not.toBe(question.id)
  await page.goto('./#/lab')
  await expect(page.getByText(`今天沒有到期的題目，還有 ${total - 1} 題沒做過。`)).toBeVisible()
  await setDay(page, '2026-12-30')
  await page.reload()
  await page.getByRole('link', { name: '複習到期的 1 題' }).click()
  expect((await current(page)).id).toBe(question.id)
  await play(page, question.main.best)
  await expect(answer).toContainText('下次 1/2 再考你。')
  expect(problems).toEqual([])
})

test('答錯：揭曉當時走的、最佳手、分差、原因，明天再出；連回原本那一步', async ({ page }) => {
  await page.goto('./#/lab/new')
  const { id, fen, main } = await current(page)
  await play(page, main.played)
  const answer = page.getByRole('region', { name: '答案' })
  await expect(answer.getByRole('heading', { name: '這步不對' })).toBeVisible()
  await expect(answer).toContainText(`你當時走${main.playedSan}`)
  await expect(answer).toContainText(`引擎最佳${main.bestSan}`)
  await expect(answer).toContainText('引擎評分從')
  await expect(answer.getByTestId('reason')).toHaveText(main.reason.text)
  await expect(answer).toContainText('下次 12/30 再考你。')
  await expect(board(page).locator('marker')).toHaveCount(2)
  expect((await progress(page)).cards[positionKey(fen)]).toEqual({ streak: 0, due: '2026-12-30', last: '2026-12-29' })

  const opened = page.waitForEvent('popup')
  await answer.getByRole('link', { name: /看原本那盤/ }).click()
  const review = await opened
  await expect(review).toHaveURL(new RegExp(`#/review/.+\\?ply=${main.ply}$`))
  await expect(review.getByRole('list', { name: '著法' }).locator('[aria-current]')).toHaveText(
    new RegExp(`^${main.playedSan.replace('+', '\\+')}`),
  )
  await expect(review.getByRole('region', { name: '這步的說明' })).toBeVisible()
  await review.close()

  // 做到一半的練習還在
  await answer.getByRole('button', { name: '下一題' }).click()
  await current(page)
  await setDay(page, '2026-12-30')
  await page.goto('./#/lab')
  await page.reload()
  await page.getByRole('link', { name: '複習到期的 1 題' }).click()
  expect((await current(page)).id).toBe(id)
  expect(problems).toEqual([])
})

/** 只留一題，前三名的分析線自己給。 */
function single(lines: { move: string; gap: number }[]) {
  const question = pool.questions.find((q) => {
    const { before, after } = q.main
    return q.isMistake && q.side === 'white' && before.type === 'cp' && Math.abs(before.value) < 100 && after.score.type === 'cp'
  })!
  const { main } = question
  const row = structuredClone(analyses.find((one) => one.gameUrl === main.gameUrl)!)
  row.marks = row.marks.filter((mark) => mark.ply === main.ply)
  row.drops = row.drops.map((drop, i) => (i === main.ply - 1 ? drop : 0))
  row.turningPoints = []
  const [mark] = row.marks
  mark.topLines = lines.map(({ move, gap }, i) => ({
    rank: i + 1, depth: 16, moves: [move], score: { type: 'cp', value: mark.before.value - gap },
  }))
  return { row, main }
}
async function others(fen: string, skip: string[]) {
  const { Chess } = await import('chess.js')
  return new Chess(fen)
    .moves({ verbose: true })
    .filter((move) => !move.promotion && !skip.includes(move.lan))
    .map((move) => move.lan as string)
}

test('差 50 分以內的別的走法也算對，不用開引擎', async ({ page }) => {
  const { main } = single([])
  const [alternative] = await others(main.fen, [main.best, main.played])
  await serve(page, [single([{ move: main.best, gap: 0 }, { move: alternative, gap: 40 }]).row])
  const engine: string[] = []
  page.on('request', (request) => void (request.url().includes('/engine/') && engine.push(request.url())))
  await page.goto('./#/lab/new')
  await play(page, alternative)
  const answer = page.getByRole('region', { name: '答案' })
  await expect(answer.getByRole('heading', { name: '答對了' })).toBeVisible()
  await expect(answer).toContainText('和最佳手只差 0.4 分，也算對。')
  await expect(answer).toContainText(`引擎最佳${main.bestSan}`)
  expect(engine).toEqual([])
  await answer.getByRole('button', { name: '看結果' }).click()
  await expect(page.getByText('1 題答對 1 題。')).toBeVisible()
  expect(problems).toEqual([])
})

test('沒算過的走法用真的引擎比', async ({ page }) => {
  test.setTimeout(90_000)
  const { row, main } = single([])
  await serve(page, [row])
  await page.goto('./#/lab/new')
  const [move] = await others(main.fen, [main.best, main.played])
  await play(page, move)
  await expect(page.getByRole('region', { name: '答案' })).toContainText(/引擎評分：你這步|剛才重算/, {
    timeout: 60_000,
  })
  expect((await progress(page)).log).toHaveLength(1)
  expect(problems).toEqual([])
})

test('引擎壞掉時不會算答錯，可以自己判斷', async ({ page }) => {
  const { row, main } = single([])
  await serve(page, [row])
  await page.route('**/engine/*.wasm', (route) => route.fulfill({ status: 404 }))
  await page.goto('./#/lab/new')
  const [move] = await others(main.fen, [main.best, main.played])
  await play(page, move)
  await expect(page.getByRole('main').getByRole('alert')).toContainText('也沒有記成答錯')
  expect(await progress(page)).toBeNull()
  await page.getByRole('button', { name: '看答案，自己判斷' }).click()
  await expect(page.getByText(main.reason.text)).toBeVisible()
  expect(await progress(page)).toBeNull()
  await page.getByRole('button', { name: '算我答對' }).click()
  await expect(page.getByRole('heading', { name: '答對了' })).toBeVisible()
  expect((await progress(page)).log[0].correct).toBe(true)
})

test('作答前的頁面不透露答案，也不透露是哪盤棋', async ({ page }) => {
  await page.goto('./#/lab/new')
  for (let i = 0; i < 5; i++) {
    const { main, side } = await current(page)
    const game = pool.games.get(main.gameUrl)!
    const html = await page.locator('main').innerHTML()
    const text = await page.locator('main').innerText()
    expect(html).not.toContain(game.opponent)
    expect(html).not.toContain(main.gameUrl.split('/').at(-1))
    expect(page.url()).toMatch(/#\/lab\/new$/)
    // 「e4」這種短著法會剛好是棋盤座標，所以只查文字裡有沒有單獨出現
    for (const san of [main.bestSan, main.playedSan]) {
      if (san.length > 2) expect(text.split(/[\s，。：]+/)).not.toContain(san)
    }
    expect(text).not.toMatch(/最佳|原因|為什麼|引擎評分/)
    await expect(board(page).locator('marker')).toHaveCount(0)
    expect(side).toBe(game.side)
    await page.getByRole('button', { name: /直接看答案/ }).click()
    await expect(page.getByTestId('reason')).toBeVisible()
    await page.getByRole('button', { name: /下一題|看結果/ }).click()
  }
  await expect(page.getByText('5 題答對 0 題。答錯的明天會再出一次。')).toBeVisible()
})

test('用拖曳走子；不合法的走法會彈回去，題目還在', async ({ page }) => {
  await page.goto('./#/lab/new')
  const { main } = await current(page)
  const center = async (square: string) => {
    const box = (await page.locator(`[data-square="${square}"]`).boundingBox())!
    return [box.x + box.width / 2, box.y + box.height / 2] as const
  }
  const drag = async (from: string, to: string) => {
    await page.mouse.move(...(await center(from)))
    await page.mouse.down()
    await page.mouse.move(...(await center(to)), { steps: 8 })
    await page.mouse.up()
  }
  const from = main.best.slice(0, 2)
  const allowed = (await others(main.fen, [])).filter((move) => move.startsWith(from))
  const illegal = ['a1', 'h8', 'a8', 'h1'].find((sq) => sq !== from && !allowed.includes(from + sq))!
  await drag(from, illegal)
  await expect(page.getByRole('heading', { name: '這裡你會走哪一步？' })).toBeVisible()
  await drag(from, main.best.slice(2, 4))
  await expect(page.getByRole('heading', { name: '答對了' })).toBeVisible()
})

test('進度可以匯出再匯入；存不進去時會說', async ({ page }) => {
  await page.goto('./#/lab/new')
  await page.getByRole('button', { name: /直接看答案/ }).click()
  const saved = await progress(page)
  await page.goto('./#/lab')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '匯出進度' }).click()
  const path = await (await download).path()
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  const input = page.getByLabel('匯入進度')
  await input.setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('oops') })
  await expect(page.getByText('這個檔案不是練習進度，沒有匯入。')).toBeVisible()
  await input.setInputFiles(path)
  await expect(page.getByText('已匯入，檔案裡有 1 題的進度。')).toBeVisible()
  expect((await progress(page)).cards).toEqual(saved.cards)

  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
  })
  await page.getByRole('link', { name: /題新的/ }).click()
  await page.getByRole('button', { name: /直接看答案/ }).click()
  await expect(page.getByRole('alert')).toContainText('練習進度存不進這個瀏覽器')
})

test('舊格式的進度打開就接得上，合併另一台的紀錄後照全部作答重算', async ({ page }) => {
  const question = pool.questions.find((q) => q.isMistake)!
  const row = (day: string, correct: boolean) => ({ id: question.id, day, correct })
  const card = { streak: 1, due: '2026-12-29', last: '2026-12-28' }
  const old = JSON.stringify({ cards: { [question.id]: card }, log: [row('2026-12-28', true)], reviewed: {}, plan: null })
  await page.addInitScript(([key, text]) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, text)
  }, [KEY, old])
  await page.goto('./#/lab')
  await expect(page.getByRole('link', { name: '複習到期的 1 題' })).toBeVisible()
  const key = positionKey(question.fen)
  await expect.poll(async () => (await progress(page)).cards).toEqual({ [key]: card })
  expect(await page.evaluate((k) => localStorage.getItem(`${k}:before-v2`), KEY)).toBe(old)

  const other = { cards: {}, log: [row('2026-12-29', false), row('2027-01-05', true)], reviewed: {}, plan: null }
  await page.getByLabel('匯入進度').setInputFiles({
    name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(other)),
  })
  await expect(page.getByText('今天沒有到期的題目')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('有 1 筆作答的日期比今天還晚')
  const saved = await progress(page)
  expect(saved.cards[key]).toEqual({ streak: 0, due: '2026-12-30', last: '2026-12-29' })
  expect(saved.log).toHaveLength(3)
  expect(problems).toEqual([])
})

test('practice.json 壞掉時照樣能練，而且壞的不會留在瀏覽器裡', async ({ page }) => {
  // 每一題都少了原因，其他都對得上
  const bundle = buildPracticeBundle(games, analyses)
  const damaged = Object.fromEntries(
    Object.entries(bundle.games).map(([url, row]) => [
      url,
      { ...row, occurrences: row.occurrences.map((one) => ({ ...one, reason: undefined })) },
    ]),
  )
  await page.route('**/data/practice.json', (route) => route.fulfill({ json: { ...bundle, games: damaged } }))
  await page.goto('./#/lab/new')
  await current(page)
  await page.getByRole('button', { name: /直接看答案/ }).click()
  await expect(page.getByTestId('reason')).not.toBeEmpty()
  expect(problems).toEqual([])
})

test('還沒有分析過的對局時，說明要先做什麼', async ({ page }) => {
  await serve(page, [])
  await page.goto('./#/lab')
  await expect(page.getByText('還沒有分析過的對局，所以沒有題目。')).toBeVisible()
  await page.goto('./#/lab/due')
  await expect(page.getByText('現在沒有到期的題目。')).toBeVisible()
  expect(problems).toEqual([])
})

test('練這條提早答對：說明只算進答對率，下次的日期不變', async ({ page }) => {
  const { side, moves } = weakLines(games).find(({ side, moves }) => practiceLine(pool, side, moves).list.length)!
  const url = `./#${openingPath(side, moves)}`
  await page.goto(url)
  const question = await current(page)
  await play(page, question.main.best)
  await expect(page.getByTestId('next-due')).toHaveText('下次 12/30 再考你。')
  await setDay(page, '2026-12-30')
  await page.reload()
  await play(page, (await current(page)).main.best)
  await expect(page.getByTestId('next-due')).toHaveText('下次 1/2 再考你。')
  await setDay(page, '2026-12-31')
  await page.reload()
  expect((await current(page)).id).toBe(question.id)
  await play(page, question.main.best)
  await expect(page.getByTestId('next-due')).toHaveText(
    '還沒到複習的日子，這次只算進答對率。一樣 1/2 再考你。',
  )
  const saved = await progress(page)
  expect(saved.cards[positionKey(question.fen)]).toEqual({ streak: 2, due: '2027-01-02', last: '2026-12-31' })
  expect(saved.log).toHaveLength(3)
})

test('390px 做題和揭曉都沒有水平捲動，棋盤在最上面', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('./#/lab')
  await expect(page.getByTestId('question-count')).toBeVisible()
  await expectNoOverflow(page)
  await page.goto('./#/lab/new')
  await current(page)
  await expectNoOverflow(page)
  const box = (await board(page).boundingBox())!
  const prompt = (await page.getByRole('heading', { name: '這裡你會走哪一步？' }).boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(prompt.y)
  // 不用捲動就看得到棋盤和問題
  expect(prompt.y + prompt.height).toBeLessThan(844)
  await page.getByRole('button', { name: /直接看答案/ }).click()
  await expect(page.getByTestId('reason')).toBeVisible()
  await expectNoOverflow(page)
})

const today = (page: Page) => page.getByRole('region', { name: '今天的練習' })

test('首頁第一屏就是今天的練習，按一下直接開始做題，做完會打勾', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('./')
  const card = today(page)
  await expect(card.getByRole('heading', { name: '錯題 5 題' })).toBeVisible()
  await expect(card.getByRole('heading', { name: '開局弱點' })).toBeVisible()
  await expect(card.getByRole('heading', { name: '復盤 1 盤' })).toBeVisible()
  await expect(card.getByTestId('today-time')).toHaveText(/^大約 1[0-5] 分鐘$/)
  for (const link of await card.getByRole('link').all()) await expect(link).toBeInViewport({ ratio: 1 })
  const plan = (await progress(page)).plan

  await card.getByRole('link', { name: /^開始做題/ }).click()
  const first = await current(page)
  expect(first.id).toBe(plan.mistakes[0])
  await play(page, first.main.best)
  await expect(page.getByRole('heading', { name: '答對了' })).toBeVisible()

  // 做到一半回首頁：題目沒換，從下一題接著做
  await page.goto('./#/')
  await page.reload()
  expect((await progress(page)).plan).toEqual(plan)
  await card.getByRole('link', { name: /^繼續/ }).click()
  await expect(page.getByText('第 1 題，共 4 題')).toBeVisible()
  for (let i = 1; i < 5; i++) {
    expect((await current(page)).id).toBe(plan.mistakes[i])
    await page.getByRole('button', { name: /直接看答案/ }).click()
    await page.getByRole('button', { name: /下一題|看結果/ }).click()
  }
  await page.getByRole('link', { name: '回首頁看下一件事' }).click()
  await expect(card.getByText('✓ 做完了')).toHaveCount(1)

  await card.getByRole('link', { name: /^練這條/ }).click()
  for (let i = 0; i < plan.opening.ids.length; i++) {
    await current(page)
    await page.getByRole('button', { name: /直接看答案/ }).click()
    await page.getByRole('button', { name: /下一題|看結果/ }).click()
  }
  await page.getByRole('link', { name: '回首頁看下一件事' }).click()
  await card.getByRole('link', { name: /^開始復盤/ }).click()
  await page.getByRole('button', { name: '看完了' }).click()
  await page.getByRole('region', { name: '今天的復盤' }).getByRole('link', { name: '回首頁' }).click()
  await expect(card.getByText('✓ 做完了')).toHaveCount(3)
  await expect(card.getByTestId('today-time')).toHaveText('今天的都做完了')

  // 練習成效看得到今天的成績
  const effect = page.getByRole('region', { name: '練習成效' })
  const total = 5 + plan.opening.ids.length
  await expect(effect.getByText(`答了 ${total} 題，對 1 題`)).toHaveCount(2)

  // 隔天：答錯的到期了，排在最前面
  await setDay(page, '2026-12-30')
  await page.reload()
  await expect(card.getByText(/到期|都是到期要複習的/)).toBeVisible()
  await expect(card.getByRole('link', { name: /^開始做題/ })).toBeVisible()
  expect(problems).toEqual([])
})

test('390px：今天的練習在最上面，沒有水平捲動', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('./')
  const start = today(page).getByRole('link', { name: /^開始做題/ })
  await expect(start).toBeInViewport({ ratio: 1 })
  expect(await page.locator('main h1, main h2').first().innerText()).toBe('今天的練習')
  await expect(page.getByRole('region', { name: '練習成效' })).toBeVisible()
  await expectNoOverflow(page)
})

test('沒有分析結果時，首頁說明要先分析一盤', async ({ page }) => {
  await serve(page, [])
  await page.goto('./')
  await expect(today(page)).toContainText('還沒有分析過的對局')
  await expect(today(page).getByRole('link', { name: '挑一盤來分析' })).toBeVisible()
  expect(problems).toEqual([])
})

test('黑榜每一條都有練這條，題目都出自那條開局；沒有證據時照實說', async ({ page }) => {
  await page.goto('./')
  const links = page.getByRole('link', { name: /^練這條：執/ })
  await expect(links.first()).toBeVisible()
  const names = await links.evaluateAll((all) => all.map((link) => link.getAttribute('aria-label')!))
  const lines = weakLines(games)
  expect(names).toHaveLength(lines.length)
  for (const { side, line, moves } of lines) {
    const name = `${side === 'white' ? '執白' : '執黑'} ${line.name}`
    await page.goto('./#/')
    await page.getByRole('link', { name: `練這條：${name}`, exact: true }).click()
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
    const { list } = practiceLine(pool, side, moves)
    if (list.length) {
      const question = await current(page)
      expect(question.id).toBe(list[0].question.id)
      expect(
        question.occurrences.some(({ gameUrl }) =>
          moves.every((move, i) => byUrl.get(gameUrl)!.moves[i] === move),
        ),
      ).toBe(true)
    } else {
      await expect(page.getByText(/都還沒分析|沒有找到明顯走錯的地方/)).toBeVisible()
    }
  }
  expect(problems).toEqual([])
})

test('網站真的會送出去的資料：錯題至少 30 題，黑榜每一條都有題目', async ({ page }) => {
  await page.unroute('**/data/*.json')
  // build 時算好的題目要蓋到每一盤，少了首頁會慢十幾秒
  const load = async (name: string) => (await page.request.get(`./data/${name}.json`)).json()
  const [{ analyses: shipped }, practice] = [await load('analyses'), await load('practice')]
  expect(shipped.length).toBeGreaterThan(80)
  for (const { gameUrl, analysedAt } of shipped) expect(practice.games[gameUrl]?.analysedAt).toBe(analysedAt)
  await page.goto('./')
  await expect(today(page).getByRole('link', { name: /^開始做題/ })).toBeVisible({ timeout: 20_000 })
  const links = await page.getByRole('link', { name: /^練這條：執/ }).evaluateAll((all) =>
    all.map((link) => link.getAttribute('href')!),
  )
  expect(links.length).toBeGreaterThan(0)
  for (const href of links) {
    await page.goto(`./${href}`)
    await expect(page.getByRole('heading', { name: '這裡你會走哪一步？' })).toBeVisible()
  }
  await page.goto('./#/lab')
  const count = await page.getByTestId('question-count').innerText()
  expect(Number.parseInt(count)).toBeGreaterThanOrEqual(30)
  expect(problems).toEqual([])
})
