import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { beforeEach, expect, it, vi } from 'vitest'
import { seedGames } from '../testing'

beforeEach(async () => {
  vi.resetModules()
  await Dexie.delete('chess-trainer')
})

it('從第一版升級：原本四張表的資料都在，新表可以用', async () => {
  const [game] = seedGames()
  const rows = {
    games: game,
    mistakes: { id: `${game.url}#5`, gameUrl: game.url, ply: 5 },
    srs: { cardId: `${game.url}#5`, step: 2, dueAt: 9 },
    settings: { key: 'lastSyncAt', value: 123 },
  }
  // 和 Stage 1 上線的版本一模一樣
  const old = new Dexie('chess-trainer')
  old.version(1).stores({
    games: 'url, end_time',
    mistakes: 'id, gameUrl',
    srs: 'cardId, dueAt',
    settings: 'key',
  })
  for (const [table, row] of Object.entries(rows)) await old.table(table).put(row)
  old.close()

  const { db } = await import('./db')
  for (const [table, row] of Object.entries(rows)) {
    // 錯題卡補上版本 0，其他都不變
    const expected = table === 'mistakes' ? { ...row, analysisVersion: 0 } : row
    expect(await db.table(table).toArray()).toEqual([expected])
  }
  expect(db.verno).toBe(3)
  expect(await db.analyses.count()).toBe(0)
  db.close()
})

it('從第二版升級：錯題卡補上版本 0，已經有版本的不改，分析和複習進度都在', async () => {
  const old = new Dexie('chess-trainer')
  old.version(1).stores({
    games: 'url, end_time',
    mistakes: 'id, gameUrl',
    srs: 'cardId, dueAt',
    settings: 'key',
  })
  old.version(2).stores({ analyses: 'gameUrl, version' })
  const cards = [
    { id: 'a#5', gameUrl: 'a', ply: 5, playedMove: 'Nf3', punishingLine: ['e7e5'], createdAt: 1 },
    { id: 'b#7', gameUrl: 'b', ply: 7, analysisVersion: 3 },
  ]
  const progress = { cardId: 'a#5', step: 2, dueAt: 9 }
  const analysis = { gameUrl: 'a', version: 2, marks: [] }
  await old.table('mistakes').bulkPut(cards)
  await old.table('srs').put(progress)
  await old.table('analyses').put(analysis)
  old.close()

  const { db } = await import('./db')
  expect(await db.mistakes.toArray()).toEqual([{ ...cards[0], analysisVersion: 0 }, cards[1]])
  expect(await db.srs.toArray()).toEqual([progress])
  expect(await db.analyses.toArray()).toEqual([analysis])
  db.close()
})
