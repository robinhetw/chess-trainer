import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { type Plugin, createServer } from 'vite'
import { defineConfig } from 'vitest/config'

/**
 * build 時用網站自己的程式，把內建對局的題目先算好，存成 data/practice.json。
 * 每次 build 都從 analyses.json 重算，所以兩份檔案一定一致。
 */
function practiceBundle(): Plugin {
  const read = (name: string) => JSON.parse(readFileSync(`public/data/${name}`, 'utf8'))
  return {
    name: 'practice-bundle',
    apply: 'build',
    async generateBundle() {
      const server = await createServer({
        configFile: false,
        server: { middlewareMode: true, hmr: false, ws: false, watch: null },
        appType: 'custom',
        logLevel: 'error',
        optimizeDeps: { noDiscovery: true },
      })
      try {
        const { summarizeAll } = await server.ssrLoadModule('/src/lib/games.ts')
        const { buildPracticeBundle } = await server.ssrLoadModule('/src/practice/bundle.ts')
        const games = summarizeAll(read('robintwno1_all_games.json').games)
        const bundle = buildPracticeBundle(games, read('analyses.json').analyses)
        this.emitFile({ type: 'asset', fileName: 'data/practice.json', source: JSON.stringify(bundle) })
      } finally {
        await server.close()
      }
    },
  }
}

export default defineConfig({
  base: '/chess-trainer/',
  plugins: [react(), tailwindcss(), practiceBundle()],
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // chess.js 重播整盤不快，CI 主機又比較慢
    testTimeout: 20_000,
    // 開太多會把筆電的 CPU 吃滿
    maxWorkers: 2,
  },
})
