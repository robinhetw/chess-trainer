# chess-trainer

Robin（Chess.com：`RobinTWno1`）自己用的西洋棋復盤網站，純靜態，放在 GitHub Pages。

網址：https://robinhetw.github.io/chess-trainer/

目前做好的是對局總覽：積分、戰績、開局紅黑榜、精準度走勢、對局清單，從 Chess.com 補抓新對局，單盤復盤（用瀏覽器裡的 Stockfish 找失誤），以及用自己的失誤出題的錯題本和今天的練習。練習進度可以用 Dropbox 跨裝置同步。局面快診還沒做。規格看 [SPEC.md](SPEC.md)，進度看 [DEVLOG.md](DEVLOG.md)。

## 在本機跑

需要 Node.js 22 以上。

```bash
npm ci
npm run dev        # http://localhost:5173/chess-trainer/
```

| 指令 | 用途 |
|---|---|
| `npm run typecheck` | 型別檢查 |
| `npm test` | 單元測試 |
| `npm run test:e2e` | 先 build，再用 headless Chromium 測整個網站。第一次要先跑 `npx playwright install chromium` |
| `npm run build` | 產生 `dist/` |
| `npm run analyze` | 把 `public/data/` 裡還沒分析的標準棋跑完，存成 `analyses.json`。可以按 Ctrl+C 停，下次接著跑 |
| `npm run fixture` | 從 `analyses.json` 挑 17 盤更新測試資料，改了分析規則才需要 |

## 部署

推到 `main` 就會自動部署。第一次要先到 repo 的 Settings → Pages，把 Source 改成 GitHub Actions。

## 資料放在哪

- `seed/`：最初的 119 盤，不要改，測試也用它。
- `public/data/`：網站實際讀的資料，`analyses.json` 是預先分析好的結果。
- 瀏覽器的 IndexedDB：同步來的新對局、分析結果都存在這裡。清掉網站資料就要重新抓、重新分析。
- 瀏覽器的 localStorage：練習進度存在這裡，可以匯出、匯入，或用 Dropbox 同步。沒有備份或同步的話，換瀏覽器或清掉網站資料就會不見。

## Stockfish 授權

`public/engine/` 裡是 [Stockfish.js](https://github.com/nmrugg/stockfish.js) 19.0.2 的 lite 單執行緒版，檔案沒有修改，授權是 GPL-3.0，全文在 [Copying.txt](public/engine/Copying.txt)。

- Stockfish.js 原始碼：https://github.com/nmrugg/stockfish.js
- Stockfish 原始碼：https://github.com/official-stockfish/Stockfish
