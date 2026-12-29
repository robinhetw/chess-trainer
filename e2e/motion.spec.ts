import { type Page, expect, test } from '@playwright/test'
import { reviewPath } from '../src/lib/gameId'
import { demoSteps, storedReply } from '../src/practice/demo'
import { type Question, buildPool, collectOccurrences } from '../src/practice/questions'
import { byUrl, fixtureAnalyses, games } from '../src/practice/testData'
import { bundledData } from './data'

test.use({ contextOptions: { reducedMotion: 'no-preference' } })

const analyses = fixtureAnalyses()
const pool = buildPool(games, new Map(analyses.map((row) => [row.gameUrl, collectOccurrences(byUrl.get(row.gameUrl)!, row)])))
let problems: string[]

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(String(error)))
  await page.route('https://api.chess.com/**', (route) => route.abort())
  await page.route('**/data/*.json', (route) => {
    const url = route.request().url()
    return route.fulfill({ json: url.includes('analyses') ? { analyses } : bundledData(url) })
  })
  // 數一共發了幾個聲音
  await page.addInitScript(() => {
    const original = AudioContext.prototype.createOscillator
    Object.assign(window, { sounds: 0 })
    AudioContext.prototype.createOscillator = function () {
      ;(window as unknown as { sounds: number }).sounds++
      return original.call(this)
    }
  })
})

const board = (page: Page) => page.getByTestId('board')
const sounds = (page: Page) => page.evaluate(() => (window as unknown as { sounds: number }).sounds)
async function current(page: Page): Promise<Question> {
  await expect(page.getByRole('heading', { name: '這裡你會走哪一步？' })).toBeVisible()
  const fen = await board(page).getAttribute('data-fen')
  return pool.questions.find((q) => q.fen === fen)!
}
async function play(page: Page, uci: string) {
  await page.locator(`[data-square="${uci.slice(0, 2)}"]`).click()
  await page.locator(`[data-square="${uci.slice(2, 4)}"]`).click()
}

test('答錯會一步步演對手怎麼應對，演完回到題目；可以跳過，也可以重看', async ({ page }) => {
  await page.goto('./#/lab/new')
  const stepsOf = (q: Question) => demoSteps(q.fen, q.main.played, storedReply(q, analyses, q.main.played))
  let question = await current(page)
  // 有一題當時走完就逼和，沒有後續可以演，換下一題
  if (stepsOf(question).length === 1) {
    await page.getByRole('button', { name: /直接看答案/ }).click()
    await expect(page.getByRole('button', { name: /^演一次走/ })).toHaveCount(0)
    await page.getByRole('button', { name: '下一題' }).click()
    question = await current(page)
  }
  const { played } = question.main
  const steps = stepsOf(question)
  expect(steps.length).toBeGreaterThan(1)
  await play(page, played)
  await expect(page.getByRole('heading', { name: '這步不對' })).toBeVisible()
  for (const step of steps) {
    await expect(board(page)).toHaveAttribute('data-fen', step.fen, { timeout: 3000 })
    await expect(page.getByTestId('demo')).toContainText(`${step.side === question.side ? '你' : '對手'}走 ${step.san}`)
  }
  await expect(board(page)).toHaveAttribute('data-fen', question.fen, { timeout: 4000 })
  await expect(board(page).locator('marker')).toHaveCount(2)
  expect(await sounds(page)).toBeGreaterThan(steps.length)

  await page.getByRole('button', { name: /^演一次走/ }).click()
  await expect(board(page)).toHaveAttribute('data-fen', steps[1].fen, { timeout: 4000 })
  await page.getByRole('button', { name: '跳過' }).click()
  await expect(board(page)).toHaveAttribute('data-fen', question.fen)
  expect(problems).toEqual([])
})

test('答對看得到棋子走過去；演到一半按下一題不會影響下一題', async ({ page }) => {
  await page.goto('./#/lab/new')
  const question = await current(page)
  await play(page, question.main.best)
  await expect(page.getByRole('heading', { name: '答對了' })).toBeVisible()
  await expect(page.getByTestId('demo')).toHaveText(`你走 ${question.main.bestSan}`)
  await page.getByRole('button', { name: '下一題' }).click()
  const next = await current(page)
  await page.waitForTimeout(2000)
  await expect(board(page)).toHaveAttribute('data-fen', next.fen)
  expect(problems).toEqual([])
})

test('復盤時走一步會滑動並響一聲；關掉聲音就安靜，重新整理還記得', async ({ page }) => {
  await page.goto(`./#${reviewPath(analyses[0].gameUrl)}?ply=1`)
  await expect(board(page)).toBeVisible()
  expect(await sounds(page)).toBe(0)
  await page.getByRole('button', { name: '下一步', exact: true }).click()
  // 滑動中的棋子有 transition
  await expect(board(page).locator('[style*="transform 300ms"]')).not.toHaveCount(0)
  expect(await sounds(page)).toBeGreaterThan(0)

  await page.getByRole('button', { name: '聲音：開' }).click()
  const before = await sounds(page)
  await page.getByRole('button', { name: '下一步', exact: true }).click()
  expect(await sounds(page)).toBe(before)
  await page.reload()
  await expect(page.getByRole('button', { name: '聲音：關' })).toBeVisible()
  expect(problems).toEqual([])
})

test('選棋子：會浮起來、換橘色、響一聲，並標出能走的格子；再點一次或點別處就放下', async ({ page }) => {
  await page.goto('./#/lab/new')
  const { fen, main } = await current(page)
  const [from, to] = [main.best.slice(0, 2), main.best.slice(2, 4)]
  const square = (name: string) => page.locator(`[data-square="${name}"]`)
  const inner = (name: string) => square(name).locator('> div')
  const scale = () => square(from).locator('[data-piece]').evaluate((piece) => getComputedStyle(piece).scale)
  const marked = () =>
    page.locator('[data-square] > div').evaluateAll(
      (all) => all.filter((one) => /radial-gradient|211, 47, 48/.test(one.getAttribute('style') ?? '')).length,
    )
  const { Chess } = await import('chess.js')
  const moves = new Chess(fen).moves({ verbose: true })
  const targets = new Set(moves.filter((move) => move.from === from).map((move) => move.to as string))
  const away = ['a1', 'h1', 'a8', 'h8', 'a4', 'h4', 'd5', 'e4'].find(
    (name) => name !== from && !targets.has(name) && !moves.some((move) => move.from === name),
  )!

  await square(from).click()
  await expect.poll(scale).toBe('1.12')
  await expect(inner(from)).toHaveCSS('background-color', 'rgb(245, 155, 35)')
  expect(await marked()).toBe(targets.size)
  expect(await sounds(page)).toBe(1)
  await square(from).click()
  await expect.poll(scale).toBe('1')
  expect(await marked()).toBe(0)
  await square(from).click()
  await square(away).click()
  expect(await marked()).toBe(0)

  // 拖曳到一半也看得到能走的格子，放到不能走的地方就取消
  const center = async (name: string) => {
    const box = (await square(name).boundingBox())!
    return [box.x + box.width / 2, box.y + box.height / 2] as const
  }
  await page.mouse.move(...(await center(from)))
  await page.mouse.down()
  await page.mouse.move(...(await center(away)), { steps: 6 })
  await expect.poll(marked).toBe(targets.size)
  await page.mouse.up()
  await expect.poll(marked).toBe(0)
  await expect(page.getByRole('heading', { name: '這裡你會走哪一步？' })).toBeVisible()

  // 選起來之後照樣走得了
  // 剛放手的 50 毫秒內，棋盤元件會忽略點擊
  await page.waitForTimeout(100)
  await square(from).click()
  await square(to).click()
  await expect(page.getByRole('heading', { name: '答對了' })).toBeVisible()
  expect(problems).toEqual([])
})
