# chess-trainer

Robin（Chess.com：`RobinTWno1`）自己用的西洋棋復盤網站，純靜態，放在 GitHub Pages。

網址：https://robinhetw.github.io/chess-trainer/

目前做好的是對局總覽：積分、戰績、開局紅黑榜、精準度走勢、對局清單，以及從 Chess.com 補抓新對局。單盤復盤、錯題本、局面快診還沒做。規格看 [SPEC.md](SPEC.md)，進度看 [DEVLOG.md](DEVLOG.md)。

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

## 部署

推到 `main` 就會自動部署。第一次要先到 repo 的 Settings → Pages，把 Source 改成 GitHub Actions。

## 資料放在哪

- `seed/`：最初的 119 盤，不要改，測試也用它。
- `public/data/`：網站實際讀的資料。
- 瀏覽器的 IndexedDB：同步來的新對局，以後的錯題和複習進度也會存在這裡。換瀏覽器或清掉網站資料就會不見。

## Stockfish 授權

`public/engine/` 裡是 [Stockfish.js](https://github.com/nmrugg/stockfish.js) 19.0.2 的 lite 單執行緒版，檔案沒有修改，授權是 GPL-3.0，全文在 [Copying.txt](public/engine/Copying.txt)。

- Stockfish.js 原始碼：https://github.com/nmrugg/stockfish.js
- Stockfish 原始碼：https://github.com/official-stockfish/Stockfish
