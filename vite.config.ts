import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: '/chess-trainer/',
  plugins: [react(), tailwindcss()],
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // chess.js 重播整盤不快，CI 主機又比較慢
    testTimeout: 20_000,
    // 開太多會把筆電的 CPU 吃滿
    maxWorkers: 2,
  },
})
