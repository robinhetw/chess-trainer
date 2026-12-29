import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ANALYSIS_VERSION, replay } from '../engine/gameAnalyzer'
import { describeMark } from '../engine/lines'
import { seedGames } from '../testing'
import type { GameAnalysis } from '../types'
import { explain } from './explain'
import { type ClaimInput, checkClaims } from './explainClaims'
import { summarizeAll } from './games'

/** 真的引擎跑出來的完整分析結果（topLines 拿掉了）。改了分析規則就用 scripts/make-fixture.mjs 重做。 */
const analyses = JSON.parse(
  readFileSync('src/fixtures/analyses.json', 'utf8'),
) as GameAnalysis[]
const games = new Map(summarizeAll(seedGames()).map((game) => [game.url, game]))

type Input = ClaimInput & { id: string }
const toInputs = (list: GameAnalysis[]) => list.flatMap((analysis) => {
  const { fens, moves } = replay(games.get(analysis.gameUrl)!)
  return analysis.marks
    .filter((mark) => mark.side === analysis.side)
    .map((mark): Input => {
      const played = moves[mark.ply - 1].uci
      const fenBefore = fens[mark.ply - 1]
      const facts = describeMark(mark, fenBefore, played)
      return {
        id: `${analysis.gameUrl.split('/').at(-1)}#${mark.ply}`,
        fenBefore,
        punish: facts.punish.shown.map((step) => step.san),
        best: facts.best.shown.map((step) => step.san),
        punishRest: facts.punish.rest.map((step) => step.san),
        bestRest: facts.best.rest.map((step) => step.san),
        punishPv: [played, ...mark.punishPv],
        bestPv: mark.bestPv,
        mark,
        text: explain(mark, facts).join(''),
      }
    })
})
const inputs = toInputs(analyses)

describe('真實對局的說明', () => {
  it('樣本夠多，而且是目前的規則跑出來的', () => {
    expect(analyses.every((analysis) => analysis.version === ANALYSIS_VERSION)).toBe(true)
    expect(analyses.length).toBeGreaterThanOrEqual(17)
    expect(inputs.length).toBeGreaterThan(100)
  })

  it('每一句都和棋盤對得起來', () => {
    const count: Record<string, number> = {}
    const problems: string[] = []
    for (const input of inputs) {
      const report = checkClaims(input)
      for (const name of report.checked) count[name] = (count[name] ?? 0) + 1
      problems.push(...report.problems.map((problem) => `${input.id} ${problem}`))
    }
    console.info(`${inputs.length} 個說明，檢查 ${Object.values(count).reduce((a, b) => a + b, 0)} 個說法`, count)
    expect(problems).toEqual([])
    // 確定真的有查到吃子的說法，不是全部略過
    expect(count['懲罰線的吃子']).toBeGreaterThan(20)
  })

  it('網站上 88 盤的每個說明都對得起來', () => {
    const { analyses: shipped } = JSON.parse(readFileSync('public/data/analyses.json', 'utf8')) as { analyses: GameAnalysis[] }
    const all = toInputs(shipped)
    expect(all.length).toBeGreaterThan(600)
    expect(all.flatMap((input) => checkClaims(input).problems.map((problem) => `${input.id} ${problem}`))).toEqual([])
    // 線斷掉的地方，馬和象同時被兵捉，救不了兩個，所以不能說少一隻馬
    const fork = all.find(({ id }) => id === '853547894#24')!
    expect(fork.text).not.toContain('少掉')
    const facts = describeMark(fork.mark, fork.fenBefore, fork.punishPv[0])
    const lie = fork.text.replace(/對手最強的回應是 Nc4[^。]*。/, '對手會走 Nc4。照這條線走到 Nxe4，你會少掉一隻馬，只吃到一個兵，子力分少 2。')
    const rest = facts.punish.steps.slice(5, 10).map((step) => step.san)
    expect(checkClaims({ ...fork, punish: facts.punish.steps.slice(0, 5).map((s) => s.san), punishRest: rest, text: lie }).problems.join()).toContain('站得住')
  }, 180_000)

  const textOf = (id: string) => inputs.find((input) => input.id === id)!.text

  it('獨立檢查抓到的幾步，現在說得對', () => {
    expect(textOf('293582304#71')).toContain('對手會走 Kxd6')
    expect(textOf('293582304#71')).toContain('你會吃到一個城堡，也會被吃掉一隻象，子力分多 2')
    expect(textOf('350177125#26')).toContain('你會少掉一隻馬。')
    // 以前整步都漏掉
    expect(textOf('299280632#81')).toContain('對手會走 Ne2+。照這條線走，你會少掉一個城堡。')
    // 後面一直在換子，但丟的子沒拿回來
    expect(textOf('287374736#7')).toContain('你會少掉一個城堡和一隻馬。')
    expect(textOf('872108645#38')).toMatch(/你會少掉一個城堡/)
  })

  const MOVE = '[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|O-O(?:-O)?[+#]?'
  const swapSide = (who: string) => (who === '你' ? '對手' : '你')
  const swapPiece = (piece: string) => (piece === '一隻馬' ? '一個城堡' : '一隻馬')
  /** 每一種改法都會把真話改成假話、漏掉一句，或多說一句。改完一定要被抓到。 */
  const LIES: Record<string, (text: string) => string> = {
    最佳手的分數: (t) => t.replace(/(比較好的是 [^（]+（引擎評分 )[^）]+/, '$1+99.9'),
    最佳手: (t) => t.replace(/(比較好的是 )[^（]+/, '$1Kh8'),
    '走完的局面，你和對手對調': (t) => t.replace(/變成(你|對手)/, (_, who) => `變成${swapSide(who)}`),
    '走之前的局面，你和對手對調': (t) => t.replace(/走之前(你|對手)/, (_, who) => `走之前${swapSide(who)}`),
    '前後一樣的局面，你和對手對調': (t) => t.replace(/都是(你|對手)/, (_, who) => `都是${swapSide(who)}`),
    '稍微改成大幅領先': (t) => t.replace('稍微好一點', '大幅領先'),
    '大幅領先改成明顯比較好': (t) => t.replace('大幅領先', '明顯比較好'),
    '差不多改成你稍微好一點': (t) => t.replace(/走之前局面差不多/, '走之前你稍微好一點'),
    實際走的著法: (t) =>
      t.replace(new RegExp(`(走完 |只是 |不過 |大幅領先，|比較好，|好一點，)(${MOVE})`), '$1Kh8'),
    對手的回應: (t) => t.replace(new RegExp(`(對手(?:會走|最強的回應是) )(${MOVE})`), '$1Kh8'),
    走之前的分數: (t) => t.replace(/從 [+-]?\d+\.\d/, '從 +99.9'),
    走完的分數: (t) => t.replace(/掉到 [+-]?\d+\.\d/, '掉到 -99.9'),
    整句吃子說明刪掉: (t) => t.replace(/照這條線走[^。]+。/, ''),
    '對手的回應和吃子說明都刪掉': (t) => t.replace(/對手會走 [^。]+。照這條線走[^。]+。/, ''),
    '明顯丟子改成含糊帶過': (t) =>
      /照這條線走，你會少掉[^，。]*(城堡|馬|象)[^，。]*。/.test(t)
        ? t.replace(/對手會走 ([^。]+)。.*(?=比較好的是)/, '對手最強的回應是 $1，可以點下面的著法一步步看。')
        : t,
    刪掉最佳手那句: (t) => t.replace(/比較好的是.*$/, ''),
    刪掉開頭那句: (t) => t.replace(/^走之前[^。]+。/, ''),
    重複一句: (t) => t.replace(/(比較好的是[^。]+。)/, '$1$1'),
    '多一句沒看過的話': (t) => `${t}你的皇后被困住了。`,
    '句子裡多塞一段': (t) => t.replace('。', '，因為王不安全。'),
    '說沒有丟子': (t) => `${t}這條線沒有馬上丟子。`,
    少掉的子: (t) => t.replace(/你會少掉(一隻馬|一個兵|一個城堡|一隻象)/, (_, p) => `你會少掉${swapPiece(p)}`),
    吃到的子: (t) => t.replace(/(只|會|以)吃到(一隻馬|一個兵|一個城堡|一隻象)/, (_, a, p) => `${a}吃到${swapPiece(p)}`),
    數量: (t) => t.replace(/一(個兵|隻馬|隻象|個城堡)/, '三$1'),
    子力分差一分: (t) => t.replace(/(子力分[多少] )(\d+)/, (_, a, n) => `${a}${Number(n) + 1}`),
    子力分多和少對調: (t) => t.replace(/子力分(多|少)/, (_, a) => `子力分${a === '多' ? '少' : '多'}`),
    走到哪一步: (t) => t.replace(new RegExp(`走到 (${MOVE})`), '走到 Kh8'),
    刪掉走到哪一步: (t) => t.replace(new RegExp(`走到 (${MOVE})`), '走'),
    包括這步吃的: (t) => t.replace('（包括這步吃的）', ''),
    '子力分和引擎評分講反': (t) => t.replace(/（引擎評分 /, '（子力分 '),
    將殺的著法: (t) => t.replace(new RegExp(`(${MOVE}) 就(直接)?將殺`), 'Kh8 就$2將殺'),
    幾步殺: (t) => t.replace(/這裡你有 (\d)/, (_, n) => `這裡你有 ${Number(n) + 1}`),
  }

  it.each(Object.entries(LIES))('檢查器抓得到假話：%s', (_, lie) => {
    const changed = inputs
      .map((input) => ({ ...input, text: lie(input.text) }))
      .filter((input, i) => input.text !== inputs[i].text)
    expect(changed.length).toBeGreaterThan(0)
    expect(changed.filter((input) => !checkClaims(input).problems.length).map(({ id, text }) => `${id} ${text}`)).toEqual([])
  })
})
