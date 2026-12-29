// 拍三張截圖：首頁、做題中、揭曉答案，再加手機寬度的首頁和做題，存到 screenshots/。用本機的 headless Chromium 和 build 好的網站。
//   npm run build && npm run screenshots
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { preview } from 'vite'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
mkdirSync('screenshots', { recursive: true })
const server = await preview({ preview: { port: 4318, strictPort: true }, logLevel: 'warn' })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'zh-TW' })
  await page.route('https://api.chess.com/**', (route) => route.abort())
  const shot = async (name) => {
    await page.waitForTimeout(500) // 等棋子動畫停下來
    await page.screenshot({ path: `screenshots/${name}.png` })
    console.log(`screenshots/${name}.png`)
  }
  await page.goto('http://localhost:4318/chess-trainer/')
  const start = page.getByRole('link', { name: /^開始做題/ })
  await start.waitFor({ timeout: 60_000 })
  await shot('1-首頁')
  await start.click()
  await page.getByRole('heading', { name: '這裡你會走哪一步？' }).waitFor()
  await shot('2-做題中')
  await page.getByRole('button', { name: /直接看答案/ }).click()
  await page.getByTestId('reason').waitFor()
  await shot('3-揭曉答案')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('http://localhost:4318/chess-trainer/#/lab/today')
  await page.reload()
  await page.getByRole('heading', { name: '這裡你會走哪一步？' }).waitFor()
  await shot('手機-做題中')
  await page.goto('http://localhost:4318/chess-trainer/#/')
  await page.getByRole('link', { name: /^繼續/ }).waitFor()
  await shot('手機-首頁')
} finally {
  await browser.close()
  await new Promise((resolve) => server.httpServer.close(resolve))
}
