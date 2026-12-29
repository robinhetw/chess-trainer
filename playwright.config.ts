import { defineConfig } from '@playwright/test'

const PORT = 4317

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: true,
  workers: 4,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}/chess-trainer/`,
    headless: true,
    locale: 'zh-TW',
  },
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/chess-trainer/`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
