import { isCurrent, toMistakeCards } from '../engine/gameAnalyzer'
import { summarizeAll } from '../lib/games'
import { loadPracticeBundle, precomputed } from '../practice/bundle'
import type { GameAnalysis, GameSummary, MistakeCard } from '../types'
import { db, fetchBundled, saveAnalysis } from './db'

/** public/data/analyses.json 的格式，由 scripts/batch-analyze.mjs 產生。 */
export interface AnalysisBundle {
  analyses: GameAnalysis[]
}

/**
 * 把預先分析好的結果併進本機，回傳這次新存了幾盤。讀不到或格式不對就當作沒有，不會丟錯。
 * ready 是對局併完的時候。檔案先下載，不用等它。
 * 本機已經有能用的分析（不管是之前載入的，還是在瀏覽器跑的）就不動，所以平常開網頁不會重寫。
 */
export async function importBundledAnalyses(ready?: Promise<unknown>): Promise<number> {
  try {
    const [file] = await Promise.all([fetchBundled('analyses.json'), ready])
    const bundle = file as Partial<AnalysisBundle> | null
    if (!Array.isArray(bundle?.analyses)) throw new Error('analyses.json: invalid format')
    return await mergeAnalyses(bundle.analyses)
  } catch (error) {
    console.warn('預先分析的結果這次讀不到，沒分析過的對局要自己按開始分析', error)
    return 0
  }
}

async function mergeAnalyses(rows: GameAnalysis[]): Promise<number> {
  const byUrl = new Map(rows.filter((row) => typeof row?.gameUrl === 'string').map((row) => [row.gameUrl, row]))
  const urls = [...byUrl.keys()]
  const [rawGames, stored] = await Promise.all([db.games.bulkGet(urls), db.analyses.bulkGet(urls)])
  const local = new Map(stored.map((analysis, i) => [urls[i], analysis]))

  const rowsToSave: { game: GameSummary; analysis: GameAnalysis; cards: MistakeCard[] }[] = []
  for (const game of summarizeAll(rawGames.filter((game) => game !== undefined)).reverse()) {
    if (!game.isStandard || isCurrent(local.get(game.url), game)) continue
    try {
      const analysis = byUrl.get(game.url)!
      if (!isCurrent(analysis, game) || !isComplete(analysis)) continue
      const cards = precomputed(await loadPracticeBundle(), game, analysis)?.cards ?? toMistakeCards(game, analysis)
      rowsToSave.push({ game, analysis, cards })
    } catch (error) {
      console.warn(`${game.url} 預先分析的結果有問題，已略過`, error)
    }
  }
  if (!rowsToSave.length) return 0

  return db.transaction('rw', db.analyses, db.mistakes, db.srs, async () => {
    const saving = rowsToSave.map(({ game }) => game.url)
    const now = await db.analyses.bulkGet(saving)
    // 前面在算的時候，使用者可能剛好自己分析完其中一盤
    const pending = rowsToSave.filter(({ game }, i) => !isCurrent(now[i], game))
    // 本機沒有舊卡的一次存完，比一盤一盤存快很多。有舊卡的要顧到複習進度，照原本的方式換
    const withCards = new Set(await db.mistakes.where('gameUrl').anyOf(saving).uniqueKeys())
    const fresh = pending.filter(({ game }) => !withCards.has(game.url))
    await db.analyses.bulkPut(fresh.map(({ analysis }) => analysis))
    await db.mistakes.bulkPut(fresh.flatMap(({ cards }) => cards))
    for (const { game, analysis, cards } of pending) {
      if (withCards.has(game.url)) await saveAnalysis(analysis, cards)
    }
    return pending.length
  })
}

/** 畫面會直接用到的欄位都在，壞掉的一盤才不會讓整頁出錯。 */
function isComplete({ moves, evals, drops, marks, turningPoints }: GameAnalysis): boolean {
  return (
    evals.length === moves.length + 1 &&
    evals.every(({ score }) => Number.isFinite(score.value)) &&
    drops.length === moves.length &&
    marks.every(
      ({ ply, before, after, bestPv, punishPv }) =>
        ply >= 1 &&
        ply <= moves.length &&
        Number.isFinite(before.value) &&
        Number.isFinite(after.score.value) &&
        bestPv.length > 0 &&
        Array.isArray(punishPv),
    ) &&
    turningPoints.every((ply) => marks.some((mark) => mark.ply === ply))
  )
}
