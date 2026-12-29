import { defineConfig } from '@playwright/test'

const PORT = 4317

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  // 有些測試會跑真的引擎，一次只開一個，不要把筆電的 CPU 吃滿
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}/chess-trainer/`,
    headless: true,
    locale: 'zh-TW',
    // 大部分測試不看動畫，關掉比較快也比較穩。動畫另外在 motion.spec.ts 測
    contextOptions: { reducedMotion: 'reduce' },
  },
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/chess-trainer/`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
