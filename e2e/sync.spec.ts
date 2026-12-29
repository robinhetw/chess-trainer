import { type Browser, type Page, expect, test } from '@playwright/test'
import { fixtureAnalyses } from '../src/practice/testData'
import { FakeDropbox } from '../src/sync/fakeDropbox'
import { bundledData } from './data'

/** 自動測試不碰真的 Dropbox，全部由假的回應。 */
let server: FakeDropbox
let problems: string[]
test.beforeEach(() => {
  server = new FakeDropbox()
  problems = []
})

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization,content-type,dropbox-api-arg',
  'access-control-expose-headers': 'dropbox-api-result',
}

/** 分開的瀏覽器資料，等於另一台裝置。 */
async function device(browser: Browser, options = {}): Promise<Page> {
  const context = await browser.newContext(options)
  const page = await context.newPage()
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(String(error)))
  await page.route('https://api.chess.com/**', (route) => route.abort())
  await page.route('**/data/*.json', (route) => {
    const url = route.request().url()
    return route.fulfill({ json: url.includes('analyses') ? { analyses: fixtureAnalyses() } : bundledData(url) })
  })
  await page.route(/^https:\/\/(api|content)\.dropboxapi\.com\//, (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: CORS })
    const reply = server.handle(request.url(), request.headers(), request.postData() ?? '')
    return route.fulfill({ ...reply, headers: { ...CORS, ...reply.headers } })
  })
  // 按了「允許」之後直接轉回來
  await page.route('https://www.dropbox.com/oauth2/authorize?**', (route) => {
    const asked = new URL(route.request().url()).searchParams
    const back = `${asked.get('redirect_uri')}?code=thecode&state=${asked.get('state')}`
    return route.fulfill({ status: 200, contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back)})</script>` })
  })
  return page
}

const panel = (page: Page) => page.getByRole('region', { name: '同步進度' })
async function connect(page: Page) {
  await page.goto('./#/lab')
  await panel(page).getByRole('button', { name: '連結 Dropbox' }).click()
  await expect(panel(page).getByText(/^上次同步 \d\d:\d\d。$/)).toBeVisible()
}

test('電腦答一題，手機連結後看得到進度；授權碼不留在網址，正式版的安全限制沒有擋到', async ({ browser }) => {
  const desktop = await device(browser)
  await connect(desktop)
  expect(desktop.url()).toMatch(/\/chess-trainer\/#\/lab$/)
  await expect(desktop.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1)
  await desktop.getByRole('link', { name: '做 5 題新的' }).click()
  await desktop.getByRole('button', { name: /直接看答案/ }).click()
  await expect.poll(() => server.file?.text ?? '', { timeout: 10_000 }).toContain('"correct":false')

  const phone = await device(browser, { viewport: { width: 390, height: 844 } })
  await phone.goto('./#/lab')
  const fresh = phone.getByText(/還有 \d+ 題沒做過/)
  const count = async () => Number(/還有 (\d+) 題/.exec(await fresh.innerText())![1])
  const before = await count()
  await connect(phone)
  await expect.poll(count).toBe(before - 1)
  const extra = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(extra).toBeLessThanOrEqual(0)
  // 第一次連結時雲端還沒有檔案，瀏覽器自己會記一行 409
  expect(problems).toEqual([expect.stringContaining('status of 409')])
})

test('授權被取消後，首頁和錯題本都會提醒，重新連結就恢復', async ({ browser }) => {
  const page = await device(browser)
  await connect(page)
  server.links.clear()
  await page.goto('./')
  await page.reload()
  await expect(page.getByRole('region', { name: '今天的練習' }).getByRole('alert')).toContainText('進度現在只存在這台')
  await page.getByRole('link', { name: '到錯題本最下面處理' }).click()
  await panel(page).getByRole('button', { name: '重新連結 Dropbox' }).click()
  await expect(panel(page).getByText(/^上次同步/)).toBeVisible()
  await panel(page).getByRole('button', { name: '中斷這台的連結' }).click()
  await expect(panel(page).getByRole('button', { name: '連結 Dropbox' })).toBeVisible()
  expect(server.links.size).toBe(0)
})

test('今天的練習換一台可以接著做，題目一樣', async ({ browser }) => {
  const desktop = await device(browser)
  await connect(desktop)
  const card = (page: Page) => page.getByRole('region', { name: '今天的練習' })
  await desktop.goto('./#/')
  await card(desktop).getByRole('link', { name: /^開始做題/ }).click()
  await desktop.getByRole('button', { name: /直接看答案/ }).click()
  await desktop.getByRole('button', { name: '下一題' }).click()
  const fen = await desktop.getByTestId('board').getAttribute('data-fen')
  await expect.poll(() => server.file?.text ?? '', { timeout: 10_000 }).toContain('"correct":false')

  const phone = await device(browser, { viewport: { width: 390, height: 844 } })
  await connect(phone)
  await phone.goto('./#/')
  await card(phone).getByRole('link', { name: /^繼續/ }).click()
  await expect(phone.getByText('第 1 題，共 4 題')).toBeVisible()
  await expect(phone.getByTestId('board')).toHaveAttribute('data-fen', fen!)
  expect(problems).toEqual([expect.stringContaining('status of 409')])
})
