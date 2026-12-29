// 從 public/data/analyses.json 挑出固定的 17 盤，存成測試用的 src/fixtures/analyses.json。不會跑引擎。
// 改了分析規則（ANALYSIS_VERSION）之後：先 npm run analyze，再 npm run fixture
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { FIXTURE_IDS } from './fixture-ids.mjs'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const { analyses } = JSON.parse(readFileSync('public/data/analyses.json', 'utf8'))
const picked = analyses.filter(({ gameUrl }) => FIXTURE_IDS.includes(gameUrl.split('/').at(-1)))
if (picked.length !== FIXTURE_IDS.length) {
  console.error(`17 盤裡只有 ${picked.length} 盤分析好了，先跑 npm run analyze`)
  process.exit(1)
}
const rows = picked.map((analysis) => ({
  ...analysis,
  analysedAt: 0,
  marks: analysis.marks.map((mark) => ({ ...mark, topLines: [] })),
}))
writeFileSync('src/fixtures/analyses.json', `${JSON.stringify(rows)}\n`)
console.log(`已更新 src/fixtures/analyses.json，${rows.length} 盤，規則第 ${rows[0].version} 版`)
