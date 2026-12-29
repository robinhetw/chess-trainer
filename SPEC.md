# 個人化西洋棋練習與復盤工具 — 完整產品與工程規格書（v1.2 最終定稿）

> 對象使用者：Robin（Chess.com ID：`RobinTWno1`，Daily ~1070 / Rapid ~1168 / Tactics 最高 1381）  
> 語言與口吻：繁體中文（台灣），講人話、重「為什麼」與避開陷阱，去 AI 味、不只丟引擎分數  
> 核心架構：**混合版（GitHub Pages 純前端 SPA ＋ GitHub Actions 每週自動同步 Chess.com 快取 ＋ 選配本機 Python / Stockfish 17 深度批次腳本）**

---

## 1. 專案目標

針對 `RobinTWno1` 的真實對局與失分落點，打造一套免訂閱、可部署於 GitHub Pages 的個人化西洋棋學習與復盤網頁工具。

- **第一期（MVP 核心）只做「失誤分析與個人錯題本」**：把 119 盤歷史對局＋後續新棋，用瀏覽器版 Stockfish WebAssembly 標出關鍵失誤步與分數落差，結合 Chess.com 既有的精準度數據（`accuracies`），轉成可互動復盤的個人錯題與 10 秒防呆檢查。
- **第二期（擴充模組）再上「專屬開局互動課＋防逼和收官」**：執白倫敦體系（`1. d4 d5 2. Bf4`）、執黑對 `1. e4`（卡羅康 `1... c6` 與 `1... e5 2... Nc6` 兩套）、大優防逼和收官特訓。

---

## 2. 系統架構與資料流

### 2.1 主體：純前端 SPA（GitHub Pages 靜態部署）
- **技術棧**：React 19 + TypeScript + Vite + Tailwind CSS + `chess.js` + `react-chessboard` + `Dexie.js`（IndexedDB）。
- **瀏覽器引擎**：`stockfish.wasm`（Web Worker 背景執行，MultiPV = 3，Depth 16–18）。
  - ⚠️ **GitHub Pages 關鍵限制**：GitHub Pages 不支援自訂 `COOP`/`COEP` Header，因此請優先採用**單執行緒（single-threaded）WASM 版 Stockfish**，或確認不依賴 `SharedArrayBuffer` 即可在 GitHub Pages 正常啟動。
- **初始資料打包**：將現有 119 盤歷史對局（`seed/robintwno1_all_games.json`，涵蓋 2020/11–2026/12/16，其中 94 盤含 `accuracies`）與帳號統計（`seed/profile_stats.json`）直接打包於 `public/data/`，開頁即可零等待瀏覽與分析。
- **一鍵即時同步**：前端提供「同步最新對局」按鈕，直接呼叫 Chess.com Public API（`api.chess.com/pub/player/robintwno1/games/{YYYY}/{MM}`）補齊 2026/12/18 之後的新棋並快取至 IndexedDB（序列化節流、遇 429 自動退避重試）。

### 2.2 自動化資料層：GitHub Actions 每週定時預抓
- 新增 `.github/workflows/sync-chess-games.yml`（每週排程 `cron` + 支援 `workflow_dispatch` 手動觸發）：
  - 呼叫 Chess.com Public API 抓取 `robintwno1` 最新月份對局與統計。
  - 依 `url` 合併去重，更新 `public/data/robintwno1_all_games.json` 與 `public/data/profile_stats.json`。
  - 若有新對局，自動 commit 回 `main` 並觸發 GitHub Pages 重新部署。

### 2.3 選配本機工具：Python + Stockfish 17 深度批次分析腳本
- 註：已改用 Node 腳本 `scripts/batch-analyze.mjs`（`npm run analyze`）取代下面的 Python 版，結果存成 `public/data/analyses.json`，網站開啟時自動載入。
- `scripts/batch_analyze.py`（使用 `python-chess` + 本機 Stockfish 17，Depth 20–22）：
  - 用於一次深度掃描上百盤歷史對局，產出標準 `MistakeCard[]` JSON。
  - 前端提供「匯入批次分析 JSON」按鈕寫入 IndexedDB（依 `gameUrl + ply` 去重）。

### 2.4 明確排除出 v1
- ❌ 棋盤截圖 OCR（準確率不穩，用自動同步＋貼 FEN／PGN 取代）。
- ❌ 付費 LLM API 串接（採規則式繁中白話診斷 `motifAnalyzer.ts` ＋ 一鍵複製結構化摘要給 Chess Teacher）。
- ❌ 常駐後端伺服器與登入系統。

---

## 3. 第一期（MVP）核心功能規格：失誤分析系統

### 3.1 對局總覽與精準度儀表板
- 顯示 `RobinTWno1` 的 Daily / Rapid / Tactics 積分、近 30 盤勝和負、開局勝率紅黑榜（高亮 `1. d4 d5 2. e3`、`1. e4 e5 2. Nf3`、`2... d6` 等失分熱點）。
- 結合既有 94 盤 Chess.com `accuracies` 數據，呈現精準度趨勢與低精準度對局清單（優先推薦先復盤）。

### 3.2 Stockfish WASM 失誤分析與標記
- 支援單盤即時分析與勾選多盤背景分析（顯示進度條、可取消）。
- 失誤分級（使用者視角 centipawn 落差 `drop = prev_cp - curr_cp`）：
  - `inaccuracy`：`70 <= drop < 150`
  - `mistake`：`150 <= drop < 300`
  - `blunder`：`drop >= 300`
  - 高優先特殊標籤：`ALLOWED_MATE`（走完被 1–2 步將殺）、`MISSED_MATE`（漏看 1–3 步殺）、`STALEMATE_THROW`（`>= +500cp` 走出逼和）。
- 棋盤同步顯示：評分條、最佳手綠箭頭、實際壞手紅箭頭，以及走入壞手後的對手懲罰線（2–4 步 PV）。

### 3.3 個人化錯題本與 10 秒防呆檢查
- 每盤自動擷取 2–3 個最大轉折點存為 `MistakeCard`（IndexedDB 持久化＋JSON 匯出／匯入）。
- 互動復盤練習：
  - 還原失誤前一手局面，內建「落子前 10 秒防呆檢查」（1. 對手能將軍嗎？2. 對手能白吃哪顆子？3. 有無單王防守弱格或逼和風險？）。
  - **規則式繁中診斷（`motifAnalyzer.ts`）**：自動辨識漏看將殺、漏殺、大優逼和、送子／無根子、開局關死 `c1` 象等常見模式，用自然繁中解釋原因。
  - **一鍵複製給 Chess Teacher**：輸出 FEN + 輪誰走 + Top 3 PV + 實際壞手與分數落差。
  - 簡易間隔重複（SRS）：答對拉長複習間隔（1 → 3 → 7 → 14 → 30 天），答錯隔天再練。

### 3.4 局面快診室（FEN / PGN）
- 支援貼入 FEN／PGN 或從對局列表一鍵跳轉，看 Stockfish Top 3 並試走直覺著法對比分數落差與對手反擊。

---

## 4. 第二期（Phase 2）擴充模組（先預留路由與資料介面）
1. **專屬開局互動課（3 套）**：執白倫敦體系（`1. d4 d5 2. Bf4`）、執黑卡羅康防禦（`1... c6`）、執黑傳統穩健主線（`1... e5 2... Nc6`），含引導演練與盲練測驗。
2. **防逼和收官特訓**：雙車殺、后王殺、單車殺與歷史勝勢逼和局重打。

---

## 5. 建議專案目錄結構

```text
chess-trainer/
├── .github/
│   └── workflows/
│       ├── deploy.yml                  # Build & deploy to GitHub Pages
│       └── sync-chess-games.yml        # 每週定時抓 Chess.com Public API 更新 public/data/
├── public/
│   └── data/
│       ├── robintwno1_all_games.json   # 初始打包 119 盤歷史對局
│       └── profile_stats.json          # 初始帳號統計
├── scripts/
│   ├── sync_chess_com.py               # GitHub Actions 用的 Chess.com 增量同步腳本
│   └── batch_analyze.py                # 選配：本機 Stockfish 17 深度批次分析腳本
├── src/
│   ├── api/chessCom.ts                 # 前端一鍵同步（含節流與 429 重試）
│   ├── engine/
│   │   ├── stockfishWorker.ts          # Stockfish WASM Web Worker 封裝
│   │   ├── gameAnalyzer.ts             # 單盤/批次失誤標記與轉折點擷取
│   │   └── motifAnalyzer.ts            # 規則式繁中白話診斷
│   ├── store/db.ts                     # Dexie.js IndexedDB（games, mistakes, srs, settings）
│   ├── components/
│   │   ├── ChessBoardPanel.tsx
│   │   ├── BlunderChecklist.tsx        # 落子前 10 秒防呆檢查
│   │   └── EvalBar.tsx
│   └── pages/
│       ├── Dashboard.tsx               # 儀表板、精準度趨勢、開局紅黑榜
│       ├── GameReview.tsx              # 單盤失誤標記與復盤
│       ├── BlunderLab.tsx              # 個人化錯題本（SRS）
│       └── Inspector.tsx               # FEN/PGN 局面快診室
├── CLAUDE.md                           # 本機測試規則＋去 AI 味文案規範
├── DEVLOG.md                           # 分階段開發與驗證紀錄
└── SPEC.md
```
