# 交給 Claude Code 的完整開發 Prompt（個人化西洋棋練習工具）

> 使用方式：在新的專案資料夾放入本資料夾的 `SPEC.md` 與 `seed/robintwno1_all_games.json`、`seed/profile_stats.json`，啟動 Claude Code 後直接貼上以下整段 Prompt。

---

請幫我開發一個「個人化西洋棋學習與復盤網頁工具」，目標使用者是我自己（Chess.com ID：`RobinTWno1`），透過分析我的真實對局與失分落點來設計復盤與練習，不需要 Chess.com 付費訂閱。完整規格已放在專案根目錄的 `SPEC.md`，請先完整閱讀後再開始。

### 1. 架構與部署（務必嚴格遵守）
- **前端主體**：純前端 SPA（React 19 + TypeScript + Vite + Tailwind CSS + `chess.js` + `react-chessboard` + `Dexie.js` IndexedDB），部署在 **GitHub Pages**（透過 `.github/workflows/deploy.yml` 自動部署）。
- **引擎**：瀏覽器內執行 **Stockfish 17（或最新穩定版）WebAssembly**（Web Worker 背景運算）做失誤標記與候選著法分析。注意 GitHub Pages 不支援自訂 COOP/COEP header，請選用不依賴 `SharedArrayBuffer` 的單執行緒 WASM 版本，確保線上版可直接運作。
- **資料同步（混合模式）**：
  1. **初始預載**：將 `seed/robintwno1_all_games.json`（119 盤歷史對局，其中 94 盤含 `accuracies` 精準度數據）與 `seed/profile_stats.json` 打包到 `public/data/`，開網頁就能直接瀏覽與分析。
  2. **GitHub Actions 每週定時同步**：建立 `.github/workflows/sync-chess-games.yml` 與 `scripts/sync_chess_com.py`，每週定時抓 Chess.com Public API 補齊新棋並 commit 回 `public/data/`。
  3. **前端一鍵即時同步**：提供按鈕從瀏覽器直接呼叫 Chess.com Public API，補齊 2026/12/18 之後的新對局並寫入 IndexedDB（序列化節流、遇 429 退避重試）。
  4. **選配本機深度分析腳本**：在 `scripts/batch_analyze.py` 提供本機 Python + Stockfish 17 批次分析腳本，輸出與前端完全相容的 `MistakeCard` JSON 供網頁匯入。

### 2. 第一期（MVP）功能範圍：專注「失誤分析」
- 第一期只把**失誤分析與個人錯題本**做到扎實好用，先不做開局互動課、不做殘局特訓、不做截圖 OCR、不串付費 LLM API（開局課與殘局特訓排在第二期，先預留清楚的資料介面即可）。
- 第一期必備頁面與功能：
  1. **對局總覽與精準度儀表板**：積分統計、勝率、開局紅黑榜（高亮 `1. d4 d5 2. e3`、`1. e4 e5 2. Nf3`、`2... d6` 等失分熱點）、94 盤既有精準度數據分析與低精準度對局優先列表。
  2. **單盤失誤分析（Game Review）**：Stockfish WASM 逐手標記 `inaccuracy`（≥70cp）、`mistake`（≥150cp）、`blunder`（≥300cp）以及漏看將殺、漏殺、大優逼和；棋盤顯示評分條、最佳手綠箭頭、實際壞手紅箭頭與對手懲罰線。
  3. **個人化錯題本（Blunder Lab）**：自動擷取每盤 2–3 個最大轉折點存進 IndexedDB，支援互動重練、落子前 10 秒防呆檢查（將軍／白吃／弱格與逼和）、規則式繁中白話診斷（`motifAnalyzer.ts`）、簡易 SRS 間隔重複，以及「一鍵複製結構化摘要給 Chess Teacher」。
  4. **局面快診室（Inspector）**：貼入 FEN / PGN 或從歷史對局跳轉，看 Top 3 候選手並試走直覺著法看對手反擊。

### 3. 專案 `CLAUDE.md` 必寫規則（請在 Stage 0 直接建立）
請在專案根目錄建立 `CLAUDE.md`，明確寫入以下兩組規範並在整個開發過程遵守：

1. **禁止使用 `claude-in-chrome` 與本機測試規則**：
   - 嚴禁呼叫任何 `mcp__claude-in-chrome__*` 工具或操作外部瀏覽器外掛。
   - 所有 UI 畫面檢查、console 錯誤驗證與端對端測試，一律在**本機使用 headless Playwright** 測試 `localhost` 開發伺服器，測試完即關閉背景程序。
2. **去 AI 味繁體中文文案規則（台灣用語）**：
   - 全站介面、提示與失誤解說皆使用自然繁體中文（台灣），棋譜記號（如 `Bf4`、`Ne5`、`O-O`）保留英文代數記譜。
   - 講人話、短句直說重點，解釋「為什麼這步會吃虧／中什麼陷阱」，不寫翻譯腔、不寫空洞誇張詞（如「全面賦能」「深度洞察」「卓越體驗」「一鍵解鎖」）、不加多餘感嘆號或勵志套話。

### 4. 開發流程要求
- 請維護 `DEVLOG.md` 記錄每個階段的完成項目與本機驗證結果。
- **現在請先只做 Stage 0**：
  1. 讀完 `SPEC.md`，建立 `CLAUDE.md`。
  2. 回報你的專案目錄結構、核心套件版本、`stockfish.wasm` 在 Vite + GitHub Pages 下的具體載入方案，以及第一期 4 個主要頁面的版面規劃。
  3. **先不要直接開寫 Stage 1 程式碼**，等我確認 Stage 0 規劃後再往下做。
