# Robin 的復盤室

**繁體中文** | [English](README.en.md)

用自己下過的棋來練棋。網站會從 Chess.com 抓對局，用 Stockfish 找出走錯的地方，再變成題目，讓你隔幾天重做一次。

**網站：https://robinhetw.github.io/chess-trainer/**

這是 Robin（Chess.com：`RobinTWno1`）自己用的工具。它是純靜態網站，放在 GitHub Pages，沒有後端，也不用註冊。介面是繁體中文。

## 可以做什麼

- **今天的練習**：每天排好錯題、開局弱點和一盤復盤，大約 10 到 15 分鐘。
- **錯題本**：題目都來自真的下過的棋。答錯隔天再考，答對隔 1、3、7、14 天再考。
- **看懂為什麼**：看完答案後，可以一步一步看最佳手好在哪，每步有白話說明和箭頭，也會比較兩種走法的結果。
- **單盤復盤**：重看整盤棋，標出失誤、最佳手和對手的應對。沒分析過的棋，可以直接在瀏覽器裡分析。
- **對局總覽**：積分、戰績、開局紅黑榜、精準度走勢和對局清單。
- **跨裝置同步**：連結 Dropbox 後，電腦做到一半，手機可以接著做。這是選用功能，不連結也能用。
- **棋子特效和聲音**：聲音可以關。系統開了「減少動態效果」時，不會播放動畫。

## 失誤怎麼判斷

- 引擎是 Stockfish 19 lite 單執行緒版。先用深度 12 看完整盤，可疑的地方再用深度 16 細看。
- 評分掉 0.7 分算小失誤，1.5 分算失誤，3 分算嚴重失誤。走完還是大幅領先的，降一級。
- 掉 1.5 分以上的會進錯題本，但走完還是大幅領先、降成小失誤的不收。答案和最佳手差 0.5 分以內，都算答對。
- 說明文字是照規則從棋盤和分析結果算出來的，沒有用 AI 產生。看不出原因時會直接說，不會亂猜。

小失誤可能會漏掉一些。換子還沒結束的地方，也可能算不準最後賺賠多少。

## 資料存在哪裡

| 資料 | 位置 |
|---|---|
| 內建的對局和分析結果 | 這個 repo 的 `public/data/`，是公開的 |
| 後來抓的新對局、在瀏覽器裡分析的結果 | 那個瀏覽器的 IndexedDB，不會同步 |
| 練習進度 | 那個瀏覽器的 localStorage，可以匯出、匯入 |
| 同步的練習進度 | 你自己 Dropbox 裡的 app 專用資料夾 |

沒有同步或匯出的話，清除網站資料，練習進度就會不見。

連結 Dropbox 時，網站只能讀寫自己的專用資料夾，看不到其他檔案。授權存在瀏覽器裡，180 天後要重新連結，也可以隨時中斷。

## 在本機跑

需要 Node.js 22 以上。

```bash
npm ci
npm run dev
```

打開終端機顯示的網址，通常是 http://localhost:5173/chess-trainer/ 。

| 指令 | 用途 |
|---|---|
| `npm run typecheck` | 型別檢查 |
| `npm test` | 單元測試 |
| `npm run test:e2e` | 先 build，再用 headless Chromium 測整個網站。第一次要先跑 `npx playwright install chromium` |
| `npm run build` | 產生 `dist/` |
| `npm run analyze` | 分析 `public/data/` 裡還沒分析的標準棋，存成 `analyses.json`。可以按 Ctrl+C 停，下次接著跑 |
| `npm run fixture` | 從 `analyses.json` 挑 17 盤更新測試資料，改了分析規則才需要 |

使用的工具：React、TypeScript、Vite、Tailwind CSS、chess.js、react-chessboard、Dexie、Vitest、Playwright。

## 主要資料夾

| 位置 | 內容 |
|---|---|
| `src/engine/` | 引擎、失誤判斷和分析線 |
| `src/practice/` | 出題、複習日期、每天的安排和走法說明 |
| `src/sync/` | Dropbox 同步 |
| `src/components/`、`src/pages/` | 畫面 |
| `public/data/` | 網站讀的對局和分析結果 |
| `seed/` | 最初的 119 盤，測試也會用，不要改 |
| `e2e/` | 端對端測試 |

規格看 [SPEC.md](SPEC.md)，開發過程和驗證結果看 [DEVLOG.md](DEVLOG.md)。

## 部署

推到 `main` 後，GitHub Actions 會做型別檢查、單元測試和 build，都通過才部署。端對端測試要自己在本機跑。

第一次要先到 repo 的 Settings → Pages，把 Source 改成 GitHub Actions。

## 想改成自己的

目前沒有換帳號的設定畫面，要改程式：

1. `src/lib/games.ts` 的 `USERNAME` 換成你的 Chess.com 帳號。
2. `public/data/` 換成你的對局和統計，再跑 `npm run analyze`。程式和測試裡有寫到檔名、對局的地方也要一起改。
3. 要用同步的話，到 Dropbox 建立自己的 app，選 App folder，把 `src/sync/dropbox.ts` 的 `APP_KEY` 換掉，並登記你的網址。
4. repo 名稱不同時，`vite.config.ts` 的 `base` 也要改。

## 授權

`public/engine/` 裡是 [Stockfish.js](https://github.com/nmrugg/stockfish.js) 19.0.2 的 lite 單執行緒版，檔案沒有修改，授權是 GPL-3.0，全文在 [Copying.txt](public/engine/Copying.txt)。

- Stockfish.js 原始碼：https://github.com/nmrugg/stockfish.js
- Stockfish 原始碼：https://github.com/official-stockfish/Stockfish

這個專案自己的程式碼還沒有指定授權。

對局和積分來自 Chess.com 的公開資料。本站是個人練習用，和 Chess.com、Dropbox 沒有關係。
