import { readFileSync } from 'node:fs'
import { type Page, expect, test } from '@playwright/test'
import { bundledData } from './data'
import { seedGames } from '../src/testing'
import type { GameAnalysis } from '../src/types'

// 都是 seed 裡的短局，用真的引擎跑
const WHITE = '287374736' // 執白，18 個半回合，被將殺
const SHORT = ['874714345', '893848911', '905852631'] // 2 到 3 個半回合

let problems: string[]

test.setTimeout(90_000)
test.beforeEach(async ({ page }) => {
  problems = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(String(error)))
  await page.route('https://api.chess.com/**', (route) => route.abort())
  // 預先分析的結果是空的，每一盤都像新對局。要測內建結果的再用 serveAnalyses
  await page.route('**/data/*.json', (route) =>
    route.fulfill({ json: bundledData(route.request().url()) }),
  )
})

const serveAnalyses = (page: Page, json: unknown) =>
  page.route('**/data/analyses.json', (route) => route.fulfill({ json }))

const board = (page: Page) => page.getByTestId('board')
const fen = (page: Page) => board(page).getAttribute('data-fen')
const summary = (page: Page) => page.getByTestId('summary')

/** 讀出本機資料庫的一張表。 */
const table = (page: Page, name: string) =>
  page.evaluate(
    (store) =>
      new Promise<Record<string, unknown>[]>((resolve) => {
        const open = indexedDB.open('chess-trainer')
        open.onsuccess = () => {
          const request = open.result.transaction(store).objectStore(store).getAll()
          request.onsuccess = () => {
            open.result.close()
            resolve(request.result)
          }
        }
      }),
    name,
  )

test('分析一盤、看失誤、走懲罰線，重新整理後結果還在', async ({ page }) => {
  await page.goto(`./#/review/daily-${WHITE}`)
  await page.getByRole('button', { name: '開始分析' }).click()
  await expect(page.getByRole('progressbar')).toBeVisible()
  await expect(summary(page)).toContainText('你這盤有', { timeout: 80_000 })

  // 先停在最大的轉折點，有紅綠兩支箭頭
  const panel = page.getByRole('region', { name: '這步的說明' })
  await expect(panel).toBeVisible()
  await expect(page.getByText('綠箭頭是最佳手，紅箭頭是實際走的。')).toBeVisible()
  await expect(board(page).locator('marker')).toHaveCount(2)

  const cards = await table(page, 'mistakes')
  expect(cards.length).toBeGreaterThanOrEqual(1)
  expect(cards.length).toBeLessThanOrEqual(3)
  expect(cards.every((card) => card.side === 'white')).toBe(true)

  // 懲罰線：點第一步，再用鍵盤往前、往回，最後回到對局
  const before = await fen(page)
  await panel.getByRole('list').first().getByRole('button').first().click()
  const first = await fen(page)
  expect(first).not.toBe(before)
  await page.keyboard.press('ArrowRight')
  await expect(board(page)).not.toHaveAttribute('data-fen', first!)
  await page.keyboard.press('ArrowLeft')
  await expect(board(page)).toHaveAttribute('data-fen', first!)
  await page.keyboard.press('Escape')
  await expect(board(page)).toHaveAttribute('data-fen', before!)

  // 上下個失誤、著法清單、走勢圖
  const moves = page.getByRole('list', { name: '著法' })
  await moves.getByRole('button').first().click()
  await expect(moves.locator('[aria-current]')).toHaveText('c3')
  await page.getByRole('button', { name: '下個失誤' }).click()
  await expect(panel).toBeVisible()
  const graph = page.getByRole('img', { name: /整盤評分走勢/ })
  const box = (await graph.boundingBox())!
  await graph.click({ position: { x: box.width - 3, y: 40 } })
  await expect(moves.locator('[aria-current]')).toHaveText(/#/)
  await expect(page.getByRole('button', { name: '下一步' })).toBeDisabled()

  await page.reload()
  await expect(summary(page)).toBeVisible({ timeout: 5000 })
  await expect(page.getByRole('button', { name: '重新分析這盤' })).toBeVisible()
  expect(problems).toEqual([])

  await page.setViewportSize({ width: 390, height: 844 })
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
  // 手機上棋盤在最上面，其他內容在下面
  expect((await board(page).boundingBox())!.y).toBeLessThan((await summary(page).boundingBox())!.y)
})

test('從總覽點一盤會進復盤頁；在輸入框裡按方向鍵不會動棋盤', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('region', { name: '建議先復盤' }).getByRole('link').first().click()
  await expect(page).toHaveURL(/#\/review\/(daily|live)-\d+$/)
  await expect(board(page)).toBeVisible()
  const start = await fen(page)
  await page.evaluate(() => document.body.append(document.createElement('input')))
  await page.locator('body > input').focus()
  await page.keyboard.press('ArrowRight')
  expect(await fen(page)).toBe(start)
  await page.locator('body > input').blur()
  await page.keyboard.press('ArrowRight')
  await expect(board(page)).not.toHaveAttribute('data-fen', start!)
})

test('Chess960、沒有的對局都有說明，不是錯誤', async ({ page }) => {
  const url = seedGames().find((game) => game.rules === 'chess960')!.url
  await page.goto(`./#/review/daily-${url.split('/').at(-1)}`)
  await expect(page.getByRole('heading', { name: 'Chess960 不做引擎分析' })).toBeVisible()
  await expect(page.getByRole('button', { name: '開始分析' })).toHaveCount(0)
  await page.goto('./#/review/daily-1')
  await expect(page.getByRole('alert')).toContainText('找不到這盤棋')
  expect(problems).toEqual([])
})

test('分析到一半離開會繼續跑，取消後不存半成品，還能重新開始', async ({ page }) => {
  await page.goto(`./#/review/daily-${WHITE}`)
  await page.getByRole('button', { name: '開始分析' }).click()
  await page.getByRole('link', { name: '錯題本' }).click()
  const bar = page.getByRole('region', { name: '背景分析' })
  await expect(bar).toContainText('正在分析第 1 盤，共 1 盤')
  await bar.getByRole('link').click()
  await page.getByRole('button', { name: '取消' }).click()
  await expect(page.getByRole('button', { name: '開始分析' })).toBeVisible()
  expect(await table(page, 'analyses')).toEqual([])
  expect(await table(page, 'mistakes')).toEqual([])
  await page.getByRole('button', { name: '開始分析' }).click()
  await expect(summary(page)).toBeVisible({ timeout: 80_000 })
  expect(problems).toEqual([])
})

test('勾選多盤在背景分析，換頁不中斷，分析過的不能再勾', async ({ page }) => {
  await page.route('**/data/robintwno1_all_games.json', (route) =>
    route.fulfill({
      json: {
        games: seedGames().filter(
          (game) => game.rules === 'chess960' || SHORT.some((id) => game.url.endsWith(id)),
        ),
      },
    }),
  )
  await page.goto('./#/review')
  const list = page.getByRole('region', { name: '所有對局' })
  await list.getByRole('button', { name: '選多盤一起分析' }).click()
  await expect(list.getByRole('checkbox').first()).toBeVisible()
  await list.getByRole('button', { name: 'Chess960' }).click()
  await expect(list.getByRole('checkbox', { disabled: false })).toHaveCount(0)
  await list.getByRole('button', { name: '標準棋' }).click()
  await list.getByRole('button', { name: '勾選目前列出的 3 盤' }).click()
  await list.getByRole('button', { name: '分析這 3 盤' }).click()
  await page.getByRole('link', { name: '錯題本' }).click()
  const bar = page.getByRole('region', { name: '背景分析' })
  await expect(bar).toContainText('分析結束，完成 3 盤。', { timeout: 60_000 })
  expect(await table(page, 'analyses')).toHaveLength(3)
  await bar.getByRole('button', { name: '關閉' }).click()
  await expect(bar).toHaveCount(0)

  await page.getByRole('link', { name: '單盤復盤', exact: true }).click()
  await list.getByRole('button', { name: '標準棋' }).click()
  await expect(list.getByText('，已分析')).toHaveCount(3)
  await list.getByRole('button', { name: '選多盤一起分析' }).click()
  await expect(list.getByRole('checkbox', { disabled: false })).toHaveCount(0)
  expect(problems).toEqual([])
})

test('引擎檔案讀不到時有說明，可以再試一次', async ({ page }) => {
  await page.route('**/engine/*.wasm', (route) =>
    route.fulfill({ body: Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]) }),
  )
  await page.goto(`./#/review/daily-${WHITE}`)
  await page.getByRole('button', { name: '開始分析' }).click()
  await expect(page.getByRole('main').getByRole('alert')).toContainText('引擎檔案讀不到', {
    timeout: 5000,
  })
  await expect(page.getByRole('button', { name: '再試一次' })).toBeVisible()
})

test('舊規則留下的分析不會顯示，會請使用者重跑', async ({ page }) => {
  await page.goto(`./#/review/daily-${SHORT[1]}`)
  await page.getByRole('button', { name: '開始分析' }).click()
  await expect(summary(page)).toBeVisible({ timeout: 30_000 })
  // 改成第一版的樣子：版本 1，標記裡沒有完整的分析線
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('chess-trainer')
        open.onsuccess = () => {
          const store = open.result.transaction('analyses', 'readwrite').objectStore('analyses')
          const all = store.getAll()
          all.onsuccess = () => {
            const [old] = all.result
            old.version = 1
            for (const mark of old.marks) {
              delete mark.punishPv
              delete mark.bestPv
              mark.punishingLine = []
              mark.bestLine = []
            }
            store.put(old).onsuccess = () => {
              open.result.close()
              resolve()
            }
          }
        }
      }),
  )
  await page.reload()
  await expect(page.getByText('這盤以前分析過，但分析方法改過')).toBeVisible()
  await expect(summary(page)).toHaveCount(0)
  await expect(page.getByRole('region', { name: '這步的說明' })).toHaveCount(0)
  await page.getByRole('button', { name: '開始分析' }).click()
  await expect(summary(page)).toBeVisible({ timeout: 30_000 })
  expect(problems).toEqual([])
})

test('引擎無聲無息停掉時會說明，再試一次就能分析完', async ({ page }) => {
  let dead = true
  // 會打招呼，但叫它算棋就再也不出聲的引擎
  await page.route('**/engine/*.js', (route) =>
    dead
      ? route.fulfill({
          contentType: 'text/javascript',
          body: `onmessage = ({ data }) => {
            if (data === 'uci') postMessage('uciok')
            if (data === 'isready') postMessage('readyok')
          }`,
        })
      : route.continue(),
  )
  await page.clock.install()
  await page.goto(`./#/review/daily-${SHORT[0]}`)
  await page.getByRole('button', { name: '開始分析' }).click()
  await expect(page.getByRole('progressbar')).toBeVisible()
  await page.waitForTimeout(1000)
  await page.clock.runFor(130_000)
  await expect(page.getByRole('alert').first()).toContainText('引擎兩分鐘沒有回應，已經關掉。請再試一次。')
  dead = false
  await page.getByRole('button', { name: '再試一次' }).click()
  await expect(summary(page)).toBeVisible({ timeout: 30_000 })
})

test('預先分析過的對局打開就有結果，載入時不會先閃出開始分析，也不開引擎', async ({ page }) => {
  const engineRequests: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/engine/')) engineRequests.push(request.url())
  })
  // 用網站真的會送出去的那份檔案，故意晚一點才送到
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/data/analyses.json', async (route) => {
    await held
    await route.continue()
  })
  await page.goto(`./#/review/daily-${WHITE}`)
  await expect(page.getByText('正在載入分析結果。')).toBeVisible()
  await expect(page.getByRole('button', { name: '開始分析' })).toHaveCount(0)
  release()
  await expect(summary(page)).toContainText('你這盤有')
  await expect(page.getByRole('region', { name: '這步的說明' })).toBeVisible()
  const cards = await table(page, 'mistakes')
  expect(cards.some((card) => String(card.gameUrl).endsWith(`/${WHITE}`))).toBe(true)
  expect(engineRequests).toEqual([])
  expect(problems).toEqual([])
})

test('預先分析的檔案壞掉或不見時，網站照常能用', async ({ page }) => {
  await serveAnalyses(page, { nothing: true })
  await page.goto(`./#/review/daily-${WHITE}`)
  await expect(page.getByRole('button', { name: '開始分析' })).toBeVisible()
  await page.route('**/data/analyses.json', (route) => route.fulfill({ status: 404 }))
  await page.reload()
  await expect(page.getByRole('button', { name: '開始分析' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('結果要多走幾步才看得到時，說明提到的那一步點得到', async ({ page }) => {
  const analyses = JSON.parse(readFileSync('src/fixtures/analyses.json', 'utf8')) as GameAnalysis[]
  const analysis = analyses.find(({ gameUrl }) => gameUrl.endsWith('/872108645'))!
  await serveAnalyses(page, { analyses: [analysis] })
  await page.goto('./#/review/daily-872108645')
  await page.getByRole('list', { name: '著法' }).getByRole('button').nth(37).click()
  const panel = page.getByRole('region', { name: '這步的說明' })
  await expect(panel).toContainText('子力分：兵 1')
  const target = /照這條線走到 (\S+?)，/.exec(await panel.innerText())![1]
  const last = panel.getByRole('list').first().getByRole('button').last()
  await expect(last).toHaveText(target)
  await last.click()
  await expect(last).toHaveAttribute('aria-current', 'step')
  await expect(page.getByRole('button', { name: '下一步' })).toBeDisabled()
  expect(problems).toEqual([])
})
