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
