import { type Page, expect, test } from '@playwright/test'
import { bundledData } from './data'
import { seedGames, seedStats } from '../src/testing'

const CORS = { 'access-control-allow-origin': '*' }
const DATA = '**/data/*.json'

let problems: string[]

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(String(error)))
  // 自動測試不碰真的 Chess.com，個別測試再自己補上假回應
  await page.route('https://api.chess.com/**', (route) => route.abort())
  await useSeedData(page)
})

/** 固定用 seed 的 119 盤，之後每週同步更新 public/data 也不影響測試。 */
async function useSeedData(page: Page) {
  await page.route(DATA, (route) => route.fulfill({ json: bundledData(route.request().url()) }))
}

const opening = (page: Page, side: string, name: string) =>
  page.getByRole('region', { name: side, exact: true }).locator(`[data-opening="${name}"]`)

async function expectNoOverflow(page: Page) {
  const size = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }))
  expect(size.scroll).toBeLessThanOrEqual(size.client)
}

test('總覽的數字正確', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByText('共 119 盤，最新一盤是 2026/12/16')).toBeVisible()

  const ratings = page.getByRole('region', { name: '積分' })
  for (const rating of ['1070', '1168', '1381']) {
    await expect(ratings.getByText(rating, { exact: true })).toBeVisible()
  }
  await expect(page.getByTestId('recent-record')).toHaveText('12 勝 17 敗 1 和')

  const overall = page.getByRole('region', { name: '整體勝率' })
  await expect(overall.getByRole('row', { name: /標準棋/ })).toContainText('36 勝 46 敗 6 和40.9%')
  await expect(overall.getByRole('row', { name: /Chess960/ })).toContainText('18 勝 13 敗 0 和58.1%')
  await expect(overall.getByRole('row', { name: /全部對局/ })).toContainText('54 勝 59 敗 6 和45.4%')

  const hotspots = [
    ['執白', '1. d4 d5 2. e3', '10 盤：2 勝 7 敗 1 和'],
    ['執黑', '1. e4 e5 2. Nf3', '20 盤：4 勝 15 敗 1 和'],
    ['執黑', '1. e4 e5 2. Nf3 d6', '7 盤：1 勝 5 敗 1 和'],
  ]
  for (const [side, name, record] of hotspots) {
    await expect(opening(page, side, name)).toContainText(record)
    await expect(opening(page, side, name)).toContainText('失分熱點')
  }
  await expect(page.getByText('標準棋 88 盤裡，有精準度的是 68 盤')).toBeVisible()
  expect(problems).toEqual([])
})

test('真的從 /chess-trainer/data/ 讀得到內建資料', async ({ page }) => {
  await page.unroute(DATA)
  const response = page.waitForResponse(/\/chess-trainer\/data\/robintwno1_all_games\.json$/)
  await page.goto('./')
  expect((await response).ok()).toBe(true)
  const text = await page.getByText(/^共 \d+ 盤/).textContent()
  expect(Number(/\d+/.exec(text!)![0])).toBeGreaterThanOrEqual(119)
  expect(problems).toEqual([])
})

test('對局清單可以篩選', async ({ page }) => {
  await page.goto('./')
  const list = page.getByRole('region', { name: '所有對局' })
  const count = list.getByTestId('game-count')
  await expect(count).toContainText('119')
  await list.getByRole('button', { name: 'Chess960' }).click()
  await expect(count).toContainText('31')
  await expect(list.getByRole('listitem')).toHaveCount(20)
  await list.getByRole('button', { name: '再看 11 盤' }).click()
  await expect(list.getByRole('listitem')).toHaveCount(31)
  await list.getByRole('button', { name: '敗', exact: true }).click()
  await expect(count).toContainText('13')
  await list.getByRole('button', { name: '標準棋' }).click()
  await expect(count).toContainText('46')
  await list.getByRole('button', { name: 'Rapid' }).click()
  await expect(count).toContainText('0')
})

test('在 hash 路由重新整理不會壞', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('link', { name: '錯題本' }).click()
  await expect(page).toHaveURL(/\/chess-trainer\/#\/lab$/)
  await page.reload()
  await expect(page.getByRole('heading', { name: '錯題本' })).toBeVisible()
  await expect(page.getByText('還沒有分析過的對局，所以沒有題目。')).toBeVisible()
  await page.getByRole('link', { name: '總覽', exact: true }).click()
  await expect(page.getByText(/^共 119 盤/)).toBeVisible()
  expect(problems).toEqual([])
})

test('引擎在 /chess-trainer/ 底下算得出著法', async ({ page }) => {
  await page.goto('./')
  const wasm = page.waitForResponse(/\/chess-trainer\/engine\/stockfish-19-lite-single\.wasm$/)
  await page.getByRole('button', { name: '測試引擎' }).click()
  expect((await wasm).ok()).toBe(true)
  await expect(page.getByText(/引擎正常。.*推薦 [a-h][1-8][a-h][1-8]/)).toBeVisible({ timeout: 20_000 })
  expect(problems).toEqual([])
})

test('引擎的 js 載入失敗時說得清楚', async ({ page }) => {
  await page.route('**/engine/*.js', (route) => route.abort())
  await page.goto('./')
  await page.getByRole('button', { name: '測試引擎' }).click()
  await expect(page.getByText('引擎出錯，已經關閉。重新整理網頁再試一次。')).toBeVisible()
  await expect(page.getByRole('button', { name: '測試引擎' })).toBeEnabled()
})

test('同步：遇到 429 會等再重試，新對局會出現，重新整理還在', async ({ page }) => {
  const newGame = {
    ...seedGames().at(-1)!,
    url: 'https://www.chess.com/game/daily/999999999',
    end_time: Date.UTC(2026, 11, 28) / 1000,
  }
  const requests: string[] = []
  let firstAt = 0
  let secondAt = 0
  await page.clock.setFixedTime(new Date('2026-12-29T04:00:00Z'))
  await page.route('https://api.chess.com/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/pub/player/robintwno1/', '')
    requests.push(path)
    if (requests.length === 1) {
      firstAt = performance.now()
      return route.fulfill({
        status: 429,
        headers: { ...CORS, 'access-control-expose-headers': 'Retry-After', 'Retry-After': '2' },
      })
    }
    if (requests.length === 2) secondAt = performance.now()
    return route.fulfill({
      headers: CORS,
      json: path === 'stats' ? seedStats() : { games: [newGame, seedGames().at(-1)] },
    })
  })
  await page.goto('./')
  await page.getByRole('button', { name: '同步最新對局' }).click()
  await expect(page.getByText(/2 秒後重試/)).toBeVisible()
  await expect(page.getByText('已新增 1 盤，積分已是最新。')).toBeVisible({ timeout: 10_000 })
  expect(requests).toEqual(['games/2026/12', 'games/2026/12', 'stats'])
  expect(secondAt - firstAt).toBeGreaterThan(1900)
  await page.reload()
  await expect(page.getByText('共 120 盤，最新一盤是 2026/12/28')).toBeVisible()
})

test('引擎的 wasm 不見時很快就說明，不用等 30 秒', async ({ page }) => {
  await page.route('**/engine/*.wasm', (route) => route.fulfill({ status: 404 }))
  await page.goto('./')
  await page.getByRole('button', { name: '測試引擎' }).click()
  await expect(page.getByText('引擎檔案讀不到。重新整理網頁再試一次。')).toBeVisible({ timeout: 3000 })
})

/** 對局請求依序拿 months 裡的回應，用完後回空清單。 */
async function mockChessCom(page: Page, months: unknown[], stats: unknown = seedStats(), delay = 0) {
  const requests: string[] = []
  await page.route('https://api.chess.com/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/pub/player/robintwno1/', '')
    requests.push(path)
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
    await route.fulfill({
      headers: CORS,
      json: path === 'stats' ? stats : (months.shift() ?? { games: [] }),
    })
  })
  return requests
}
const added = (id: string) => ({
  ...seedGames().at(-1)!,
  url: `https://www.chess.com/game/daily/${id}`,
  end_time: Date.UTC(2026, 11, 28) / 1000,
})
const syncStatus = (page: Page) => page.getByRole('main').getByRole('status').first()

test('同步拿到壞資料時略過並告知筆數，重新整理後畫面正常', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-29T04:00:00Z'))
  const { white: _white, ...noPlayer } = added('1')
  await mockChessCom(page, [
    { games: [null, {}, noPlayer, { ...added('2'), end_time: undefined }, added('3')] },
  ])
  await page.goto('./')
  await page.getByRole('button', { name: '同步最新對局' }).click()
  await expect(syncStatus(page)).toHaveText(
    '已新增 1 盤，積分已是最新。有 4 筆對局資料不完整，已略過。',
  )
  await page.reload()
  await expect(page.getByText(/^共 120 盤/)).toBeVisible()
})

test('本機已經存了壞資料，畫面還是出得來', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByText(/^共 119 盤/)).toBeVisible()
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('chess-trainer')
        open.onsuccess = () => {
          const tx = open.result.transaction('games', 'readwrite')
          tx.objectStore('games').put({ url: 'https://x/bad', end_time: 1798300001, rules: 'chess' })
          tx.oncomplete = () => {
            open.result.close()
            resolve()
          }
        }
      }),
  )
  await page.reload()
  await expect(page.getByText(/^共 119 盤/)).toBeVisible()
  expect(problems).toEqual([])
})

test('第二個月失敗時，說明第一個月存了什麼', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-05T04:00:00Z'))
  await mockChessCom(page, [{ games: [added('1')] }, {}])
  await page.goto('./')
  await page.getByRole('button', { name: '同步最新對局' }).click()
  await expect(syncStatus(page)).toHaveText(
    '已新增 1 盤，但 2027/01 沒抓到，積分也沒更新。Chess.com 傳回的對局格式不對，晚點再試。',
  )
})

test('積分無效時不說已更新', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-29T04:00:00Z'))
  await mockChessCom(page, [{ games: [added('1')] }], null)
  await page.goto('./')
  await page.getByRole('button', { name: '同步最新對局' }).click()
  await expect(syncStatus(page)).toHaveText(
    '已新增 1 盤，但積分沒更新。Chess.com 傳回的積分格式不對，晚點再試。',
  )
})

test('同步時換頁再回來，進度還在，也不會跑第二次', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-29T04:00:00Z'))
  const requests = await mockChessCom(page, [], seedStats(), 1200)
  await page.goto('./')
  await page.getByRole('button', { name: '同步最新對局' }).click()
  await page.getByRole('link', { name: '錯題本' }).click()
  await page.getByRole('link', { name: '總覽', exact: true }).click()
  await expect(page.getByRole('button', { name: '同步中' })).toBeDisabled()
  await expect(syncStatus(page)).toHaveText('沒有新對局，積分已是最新。')
  expect(requests).toEqual(['games/2026/12', 'stats'])
})

test('第一次開就讀不到檔案時，畫面只有中文說明', async ({ page }) => {
  await page.route(DATA, (route) => route.abort())
  await page.goto('./')
  await expect(page.getByRole('alert')).toHaveText(
    '網站的對局檔案讀不到，可能是網路不穩。重新整理網頁再試一次。',
  )
})

test('只有積分檔案不見時，對局照樣顯示', async ({ page }) => {
  await page.route('**/data/profile_stats.json', (route) => route.fulfill({ status: 404 }))
  await page.goto('./')
  await expect(page.getByText(/^共 119 盤/)).toBeVisible()
  await expect(page.getByRole('alert')).toHaveText('網站的積分檔案這次讀不到，對局不受影響。')
})

test('頁面程式出錯時有中文說明，不是空白，也不會先叫人清資料', async ({ page }) => {
  // 讓圖表元件在畫面上出錯
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'ResizeObserver')
  })
  await page.goto('./')
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('這一頁顯示不出來')
  await expect(alert).toContainText('先重新整理一次')
  await expect(alert).toContainText('請先不要清除網站資料')
  await page.getByRole('link', { name: '錯題本' }).click()
  await expect(page.getByRole('heading', { name: '錯題本' })).toBeVisible()
})

test('390px 時圖表說明框不超出圖表，建議復盤的著法不截斷', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('./')
  const chart = page.getByRole('img', { name: /精準度走勢/ })
  await chart.scrollIntoViewIfNeeded()
  const box = (await chart.boundingBox())!
  const tooltip = chart.locator('xpath=following-sibling::div[@role="status"]')
  for (const ratio of [0.1, 0.3, 0.45, 0.5, 0.55, 0.7, 0.98]) {
    await page.mouse.move(box.x + box.width * ratio, box.y + 100)
    const tip = (await tooltip.boundingBox())!
    expect(tip.x).toBeGreaterThanOrEqual(box.x)
    expect(tip.x + tip.width).toBeLessThanOrEqual(box.x + box.width + 0.5)
  }
  const cut = await page
    .getByRole('region', { name: '建議先復盤' })
    .locator('li span.text-muted')
    .evaluateAll((spans) => spans.filter((span) => span.scrollWidth > span.clientWidth + 1).length)
  expect(cut).toBe(0)
})

for (const [name, width, height] of [
  ['desktop', 1280, 900],
  ['mobile', 390, 844],
] as const) {
  test(`${name} 寬度 ${width} 沒有水平捲動`, async ({ page }, info) => {
    await page.setViewportSize({ width, height })
    for (const hash of ['', '#/review', '#/review/daily-287374736', '#/lab', '#/lab/new', '#/inspector']) {
      await page.goto(`./${hash}`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expectNoOverflow(page)
      await page.screenshot({
        path: info.outputPath(`${name}${hash.replace('#', '').replaceAll('/', '-')}.png`),
        fullPage: true,
      })
    }
    expect(problems).toEqual([])
  })
}
