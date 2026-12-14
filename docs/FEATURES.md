# CB 可轉債分析平台 — 功能總覽

> 本檔記錄整個網頁(前端) + pipeline(後端) 的所有功能。修改功能時順手更新這份檔案。

---

## 0. 平台架構

```
┌─ 前端 (純 HTML/CSS/JS, 無框架, Chart.js v4) ────────────┐
│  index.html / js/* / css/style.css                      │
│  ↓ fetch                                                │
│  data/all-data.json (主要)  +  data/twsa.json (競拍)    │
│  + data/etf-holdings.json + Supabase (公用追蹤清單)     │
└─────────────────────────────────────────────────────────┘
            ↑ 每日寫入
┌─ 後端 pipeline (Python) ────────────────────────────────┐
│  scripts/fetch_stocks.py     抓 raw CSV/XLSX → Drive    │
│  scripts/parse_and_export.py 主合併 → all-data.json     │
│  scripts/parse_etf.py        ETF 持股                   │
│  scripts/vcp_scanner.py      VCP 選股                   │
│  scripts/strength_scanner.py 強勢股 (RS)                │
│  scripts/backfill_*.py       回補資料                   │
└─────────────────────────────────────────────────────────┘
```

主入口：`index.html` (localhost 開啟用 `dev.bat`,啟動 Python http.server :8000)

---

## 1. 頂部導覽

- **Logo + 標題**「CB 可轉債分析平台」
- **tab**: `CB 分析` / `ETF 持股` / `VCP 選股` / `CB 日曆` / `報告清單` / `產業族群` (§14)
  (`強勢股` 已於 2026-08-14 暫時封存, 見 §7)
- **右上區**:
  - 資料日期 (從 stockTrading 末日推算)
  - 標的數狀態列
  - 手機版篩選 toggle (☰)
  - 重新載入按鈕 (↻) — 清快取 + 重抓 JSON

---

## 2. CB 分析 tab (主畫面)

### 2.1 左側篩選面板 ([js/filters.js](../js/filters.js))

| 群組 | 欄位 | 說明 |
|---|---|---|
| 基本 | 關鍵字搜尋 | 股號 / 股名 / CB 代碼 / CB 名稱 |
| 基本 | 追蹤清單 | 下拉選清單,顯示該清單內標的 |
| 個股篩選 | 產業搜尋 | 同時搜「產業分類」+「CB 經營項目」 |
| 個股篩選 | 線型T >= N日 | 連續 N 日符合 T 線型 |
| 個股篩選 | 第一根表態 | 量價突破訊號 |
| 狀態篩選 | 有 新高/強勢/三線 | 至少其中一個徽章 |
| 狀態篩選 | 新近 新高/強勢/三線 ≤ N 日 | streak 在 1~N 天 |
| 成交量 | 成交量(張) >= | 最新日 |
| 成交量 | 量比(今/5日均) >= | 流動性放大 |
| 法人篩選 | 法人累計天數 | 1/3/5/10/20/60/120/360 日下拉(影響表格欄) |
| 法人篩選 | 外資 / 投信 連續買超 >= N日 | 各別 |
| 法人篩選 | 外資 + 投信 同買超 | 勾選 |
| 融資融券 | 融資餘額 / 融券餘額 >= | 張 |
| 融資融券 | 今日 融資 / 融券 增加 | 勾選 |
| CB篩選 | 僅顯示有 CB 交易 | 排除尚未掛牌 |
| CB篩選 | 僅顯示初級市場案件 | 即將發 CB 的標的 |
| CB篩選 | CB價格第一根表態 | 勾選 |
| CB篩選 | CB溢價率 / 收盤價 >= / <= | 範圍 |
| CB篩選 | 距離到期日(天) >= / <= | 自填天數,可組區間 |
| CB篩選 | CB 創 N 日新高 | |
| CB篩選 | CB 成交量 / 量比 >= | 主 CB |

> **2026-08-18 調整**:整個「CB條件」群組已移除(轉換價值 / 已轉換比例 / 近期發行 /
> 距到期日下拉 / 提前賣回收益率 / 到期收益率 / 轉換開始日 / 擔保情形 / 排除暫停轉換)。
> 其中「距到期日」下拉改成 CB篩選 內的 `cbMaturityDaysMin` / `cbMaturityDaysMax`
> 兩個自填天數欄位;「CB價格第一根表態」移到「僅顯示初級市場案件」下方。
> 一併刪掉只服務舊條件的 `_convValue_()` / `_daysFromNow_()`。

操作按鈕：套用篩選 / 清除條件 / 匯出 CSV / 匯入 CSV 追蹤

**篩選與主表格兩個分頁的連動 (2026-07 修正)**

「CB篩選」裡除了前兩個勾選框 (僅顯示有CB交易 / 僅顯示初級市場案件) 以外,
其餘都是**逐檔 CB** 判斷 (`filterDefs[*].cbApply`),其餘條件是**個股層級** (`apply`)：

- 個股分頁 `Filters.applyFilters()` — 個股條件套在個股上;CB 條件只要該股**任一檔** CB 符合就通過
- 可轉債分頁 `Filters.applyCBFilters()` — 個股條件套在正股上,CB 條件套在**那一列的那檔 CB** 上,只回傳符合的 CB

⚠️ 舊版所有 CB 條件只比對 `stock.mainCB` (= 該股第一檔有成交的 CB),而可轉債分頁又把通過個股攤平成全部 `stock.cbs`,
所以有多檔 CB 的個股 (資料上有 73 檔) 在可轉債分頁會看到不符合條件的 CB → 看起來像「篩選器對可轉債分頁沒作用」。
逐檔欄位 `cb.firstBarSignal` / `cb.highDays` 在 dataProcessor 的 cb ohlcv 迴圈補算 (原本只有 mainCB 有)。
`Table.render()` 的 CB 列以 `options.cbRows` 傳入,未提供才退回攤平。

### 2.2 主表格 ([js/table.js](../js/table.js))

欄位：☆ / 代碼 / 名稱 / **新高** / **強勢** / **三線** / 產業 / 收盤 / 漲跌% / 成交量(張) / **5日均量** / **20日均量** / 外資N日 / 投信N日 / 自營N日 / 法人合計 / 融資餘額 / 融資增減 / 融券餘額 / 融券增減

- 點欄位標題可排序 (狀態欄按 streak 數值)
- 點 ☆ 開啟追蹤清單選單 (可同時加多個清單)
- 點 row 開啟右側詳情面板

**主表格三個分頁 (folder tab)**: `個股` / `可轉債` / `分布圖`
- `個股` = 一列一檔股票 (`STOCK_COLUMNS`)、`可轉債` = 攤平成一列一檔 CB (`CB_COLUMNS`)
- `分布圖` ([js/scatterView.js](../js/scatterView.js)) 吃跟 `可轉債` 同一份列 (`Filters.applyCBFilters` 的結果)，
  所以 `activeColumns()` 對 scatter 也回傳 `CB_COLUMNS` (否則切過去 sort key 會被重置)

### 2.2b 分布圖分頁 ([js/scatterView.js](../js/scatterView.js))

當日全市場 CB 收盤的散布圖：**橫軸 = CB 收盤價，縱軸 = CB 溢價率(%)**，一點 = 一檔 CB。

- **產業下拉篩選** (`產業: 全部 / 單一產業`)：選項是這批資料裡有的產業別 (第一段) + 檔數，依檔數排序；
  選了就只畫該產業的點，跟兩組滑軌是 AND。換篩選後若選的產業不在資料裡會自動退回「全部」。
  想同時看兩三個產業 → 分色切「產業」後用圖例 chip 關掉不要的
- **點樣式可切換** (`樣式: 小點 / 氣泡`)：
  - `氣泡`：圈圈大小 = **發行總額** (`cb.actualTotal`，沒有就退 `issueTotal`)，用 sqrt 讓面積正比金額；
    圈內畫兩行字 (上 = CB 代號、下 = CB 名稱)，由 `scatterBubbleLabel` plugin 在 `afterDatasetsDraw` 手繪
  - 標籤防重疊：所有可見點依半徑由大到小排,撞到已畫標籤的就跳過；圈 <10px 不畫、<13px 只畫代號、
    字寬超過直徑會逐級縮到 8px。同一組內大圈先畫(在底層)，小圈才不會整個被蓋掉
  - 氣泡底色 alpha 調到 `66` (小點是 `cc`)，看得出重疊；tooltip 加「發行總額」
- **分色可切換** (`分色: 產業 / 價格帶`，狀態記在模組內)：
  - `價格帶`：<100 綠 / 100–110 藍 / 110–130 橘 / ≥130 紅
  - `產業`：見下
  - 切換走 `regroup()` — 只換 datasets 不重建 chart，滑軌/座標軸不動，並把所有分組的顯示狀態重設為顯示
- Chart.js `type:'scatter'`，**產業模式下依產業別上色**：`industryCategory` 只取第一段 (「電機機械、CoWoS概念股…」→ 電機機械)，
  依檔數由多到少取前 16 個產業配色，其餘併成「其他」(灰)；顏色用完後再用 pointStyle 形狀區分
- 圖例是外部 HTML chip (`.scatter-legend`，非 canvas 內建 legend，產業多不會被裁掉)，顯示產業名 + 檔數，點擊切換顯示/隱藏
- **雙滑軌**：`CB 價格` 與 `溢價率` 各一組 (兩個 `input[type=range]` 疊在同一軌道，`pointer-events` 只開在 thumb)，
  拉動同時篩選點與縮放座標軸；「重設範圍」回到資料全距
- 滑軌範圍在模組內記住；資料全距 (`lastBounds`) 一變 (換篩選 / 換日期) 才重設
- 點任一點 → `onRowClick(cb.stockRef)` 開右側詳情面板；tooltip 顯示 CB代號/名稱、收盤、溢價率、轉換價、成交量、產業
- 左側篩選面板的所有條件都會先套用，圖上只畫通過篩選的 CB
- 只畫「同時有收盤價與溢價率」的 CB (未上市/當日無成交的會被排除)

### 2.2c 指數圖分頁 ([js/cbIndexView.js](../js/cbIndexView.js), 2026-11-30 新增)
回推外部「可轉債指數歷史波動」圖做的簡易版。位置在 `分布圖` 後面 (使用者指定)，**與左側篩選無關**，看全市場。
- **資料** `data/cb_index.json` (columnar)：來源 = 櫃買 RSta0113 每日檔 (全體掛牌 CB，含等價+議價)
  - 全量重建：`python scripts/build_cb_index.py [--dir 資料夾 ...]` (預設讀 `Y:\我的雲端硬碟\xlsx_uploads\轉(交)換債日統計報表`，遞迴、可多資料夾 → 2004 起歷史檔放好後加 `--dir` 重跑)
  - 每日增量：`parse_and_export.py` Phase 4.97 (只在本輪有 CB_PRICE 時跑，Drive 下載當日 RSta0113 → `lib/cb_index.append_day`)，GHA 一起 commit
- **算法** ([scripts/lib/cb_index.py](../scripts/lib/cb_index.py))：
  - 指數收盤 = 全體 CB「明日參考價」**簡單平均**；開/高/低 = 有成交用其開高低、沒成交用參考價，再平均
  - 高價 CB 佔比 = 參考價 ≥150/≥200/≥300 檔數 ÷ 全體 (警戒 18% / 8% / 3%)
  - 破 100 佔比 = 近 20 交易日有成交的 CB 中參考價 <100 的比例；再算近 750 日百分位與 20 日百分位變化 (≥+10 加速中、≤−10 回穩)
  - 高低檔帶 = 整段歷史收盤百分位 (綠 ≤20% / ≤10%、紅 ≥80% / 90% / 95%)；均線 87 / 284 日 (照原圖參數)
- **回推驗證 (2026-11-27)**：高價佔比 24/10/2 檔與原圖**完全吻合**；破 100 分母 338 吻合、分子 154 vs 原圖 142；
  指數本身簡單平均 109.19 vs 原圖 103.46 (走勢比例 0.772 vs 0.766，原圖疑為發行餘額加權，尚無餘額資料驗證)
- 踩坑：封關日 (2026-02-12/13) 的 RSta0113 仍列參考價但全無成交 → 以「成交檔數 <5」判定空殼跳過
- **歷史 2004-01 ~ 2025-12** 已補齊 (2026-12-01, [scripts/backfill_cb_daily_history.py](../scripts/backfill_cb_daily_history.py), 5,454 檔 0 缺口)：
  2007 起走 TPEx 月清單 API `www/zh-tw/bond/cbDaily?...fileCode=rsta0113` → storage 原檔；2004–2006 解析舊站 `hist.tpex.org.tw/.../CB{民國yymmdd}.HTML`
  轉成同格式 (舊站中文已損毀，名稱用 2007+ 代號對照補，約 4 成留空，數字完整)。可重跑，已存在的檔跳過。www.tpex.org.tw 2026-12 實測本機未被擋。
- 已知差異：簡單平均在 2007 高點約 185，原圖約 130 → 原圖應有封頂或加權，壓抑少數高價 CB；2008 底 101.8 vs 原圖 99.26

### 2.3 右側詳情面板 ([index.html:48-91](../index.html#L48-L91))

- **標題列**: ☆ + 代號 名稱 + 新高/強勢/三線 徽章
- **股價資訊** 卡片 (4 欄: 收盤 / 漲跌 / 漲跌% / 成交量) + **個股技術分析** 按鈕
- **CB 可轉債資訊** + **CB 技術分析** 按鈕
  - 每張 CB 卡: 收盤/漲跌/成交量/CB溢價率/成交金額/轉換價/發行總額/流通餘額/餘額增減/轉換期間/到期日/最近賣回日/賣回日/擔保/經營項目 + 「更多資訊」按鈕(展開承銷商/票面利率/剩餘年期/賣回價格/賣回殖利率/強制贖回日/停止轉換 細節)
  - 公司執行贖回權 / 轉換價格調整 事件條
  - **CB開標統計表** 按鈕 (有 auction PDF 才出現)
  - **得標預估價** 框 (有開標資料就顯示,**掛牌後仍保留**): 截標日前 5 交易日 MA5 / 轉換價 × 100 × {1.20,1.25,1.30,1.35}。截標日優先取開標「投標期間」末日,初級市場卡無 auction 時退回 polling 字串解析。轉換價用發行時原始價 (`issueConvPrice`)。實作 `_buildEstimateHtml` / `_auctionEndYmd`
  - **初級市場資訊**: CBAS 為主、元大次之、富邦第三,單一 CB 只顯示最新階段卡 (近期掛牌 > 近期生效 > 董事會公告),備註合併三方 [統一]/[元大]/[富邦]
- **增資進度** — MOPS 重大訊息辨識出的現金增資定價/繳款期限/催繳/新股上市櫃 (§8.2.5)
- **新聞資訊** (近期股票相關) + **MOPS 重大訊息**(橘色「重訊」標籤,點標題就地展開公告全文;以股票代號比對,不靠股名)
- **投資重點儀表板** — 連結到 `investing.0099914.xyz/companies/<code>/`

### 2.6 週報 · 正向訊號榜 分頁 ([js/signalView.js](../js/signalView.js))

全市場有 CB 的個股，12 項正向條件加權評分（55 + 30 × 命中權重/16），分 A(80+)/B(70-79)/C(60-69) 三級。
資料來源 `data/signal_rank.json`（`scripts/positive_scan.py` → `scripts/build_signal_rank_json.py` 產出，
內容含評分表 + `scripts/output/signal_commentary.json` 併入的週報評論文字）。對照基準是
`scripts/weekly_snapshots.py` 帳本裡「上一份正式週報」，不是檔案系統上最新快照，避免被臨時掃描污染
(詳見 build 腳本註解)。

**往期週報切換 (2026-09-18 新增)**：頁面最下方「往期週報」按鈕列，顯示週報／前週週報／前前週週報…
最多 5 檔，各標實際日期。`build_signal_rank_json.py` 每次執行都會把當次結果歸檔一份到
`data/signal_rank_history/<YYYYMMDD>.json`，並維護同資料夾的 `index.json`（日期新到舊）供按鈕列讀取；
點按鈕會 fetch 對應歷史檔並整頁重繪（含評分表、評論、掉出榜單），點第一顆「週報」回到最新一期。
`prompt_universe.md` 已同步要求連同 `data/signal_rank_history/` 一起 commit。

**一鍵執行 + 上傳 (2026-09-22 新增)**：雙擊專案根目錄 `週報.exe`(原始碼
`scripts/weekly_report_launcher.py`，用 PyInstaller 打包，跟 `券商進出.exe`／`日報.exe`
同一種做法，exe 必須留在專案根目錄；exe 只是啟動器，實際邏輯都在既有的
`scripts/schedule/weekly_universe.py`(2026-10-02 起開頭會先透過 `scripts/gha_dispatch.py`
觸發 GitHub Actions「TDCC Shareholding Weekly」並等跑完，失敗只警告，`--no-tdcc` 可跳過)——排程用的同一支(Windows 工作排程器「CB週報_週六14點」，週六 14:00，經 `scripts/schedule/run_universe.cmd`；舊的週日 17:00 排程已於 2026-10 取消)，這裡只是包一層
方便手動雙擊)。跟「日報」不同的是**週報多一份完整報告頁，且不用 Artifact**
(2026-10-04 統一，以 `prompt_universe.md` 為準：headless `claude -p` 沒有 Artifact 權限)：
`claude -p` 把完整報告 HTML 存成 `reports/weekly/<YYYYMMDD>.html`(GitHub Pages 自動部署)、
把該頁網址寫進 `signal_commentary.json` 的 `artifactUrl`(欄位名沿用舊稱，網頁「看完整報告」
按鈕的唯一來源)，再連同 `data/signal_rank*` 一起 commit + push；`claude -p` 沒跑完（找不到
CLI、逾時、失敗）就不會 push，不會讓半吊子的資料覆蓋網頁週報分頁，需要的話重新雙擊
一次即可。

### 2.7 日報 · CB 漲幅／量能排行 分頁 ([js/dailyView.js](../js/dailyView.js), 2026-09-22 新增)

「CB 分析」表格工具列裡「週報」左邊的分頁，套用同一套技術面(均線/量比/位階)＋籌碼面
(外資投信/大戶/融資券)＋券商分點規格，但對象改成**當日**的 CB 漲幅榜／量能榜前 N 檔
(預設 100)，而不是全市場個股評分。

- **資料**：`scripts/daily_cb_scan.py` 從 `data/all-data.json` 的 `cbDailyTrading` 取當日漲幅/成交量
  排行前 N 檔 CB，對其對應個股跑 `holdings_review.analyze`（技術面/法人/融資券/大戶/CB）與
  `positive_scan.score_one`（附上週報同一套分數，僅供參考），再併入
  `data/broker_daily/<日期>.json` 的當日券商買超前 2 名與前 5 名集中度。輸出
  `scripts/output/daily_cb_scan.json`（A=漲幅榜、B=量能榜）。
- `scripts/build_daily_cb_rank_json.py` 把上面結果轉成網頁用的 `data/daily_cb_rank.json`，
  同時歸檔一份到 `data/daily_cb_rank_history/<YYYYMMDD>.json`（+ 維護 `index.json`），
  供頁面下方「日報」往期切換按鈕讀取，切換方式跟 §2.6 週報一致。
- **評論由 `claude -p` 自動寫（2026-09-22 新增，headless，見 `scripts/schedule/prompt_daily.md`）**：
  `publish_daily_report.py` 掃描完會呼叫 `claude -p --permission-mode bypassPermissions
  --model opus`，餵 `prompt_daily.md`，讓它讀 `daily_cb_scan.json` 分析、寫
  `scripts/output/daily_commentary.json`（格式同 `signal_commentary.json`：
  lede/stats/highlights/sections，`date` 必須等於當次掃描日期）、自己跑
  `build_daily_cb_rank_json.py` 並 commit + push。找不到 `claude` CLI、逾時
  (30 分鐘)、或它沒把 `data/daily_cb_rank.json` 更新成功，都不會擋住數字上傳——外層腳本
  驗證失敗就退回只上傳表格數字的備援路徑（`--no-claude` 可以直接跳過這步）。日期對不上
  當次掃描日期的舊評論檔一律略過，不會把舊文字誤貼到新的一天。**刻意不發 Artifact**
  （跟 §2.6 週報不同）：評論文字本來就會整段顯示在網頁「日報」分頁裡，沒有「看完整報告」
  按鈕，`dailyView.js` 也沒有渲染這顆按鈕的程式碼，就算評論檔哪天意外帶了 `artifactUrl`
  也不會顯示。
- **一鍵執行 + 上傳**：雙擊專案根目錄 `日報.exe`(原始碼 `scripts/daily_report_launcher.py`，
  用 PyInstaller 打包，跟 `券商進出.exe` 同一種做法，exe 必須留在專案根目錄；exe 本身只是
  啟動器，實際邏輯都在 `scripts/publish_daily_report.py`，改邏輯不用重新打包)。
  **排程(2026-10-02 新增)**：Windows 工作排程器「CB日報_每交易日21點」，週一~五 21:00，經
  `scripts/schedule/run_daily.cmd` 直接跑 `publish_daily_report.py --if-trading-day`(休市日自動跳過；
  不跑 exe 是因為 exe 結尾的「按 Enter 關閉視窗」會卡住排程)；已開「錯過就補跑」，僅登入狀態執行。
  補跑若已跨到非交易日會被 `--if-trading-day` 跳過，需手動跑。
  完整流程：(2026-10-02 新增)先用 git credential 的 token 呼叫 GitHub API 觸發
  `margin-late.yml`(融資融券)並等它跑完(最多 20 分鐘；失敗只警告不擋日報，`--no-margin` 可跳過)
  → git 同步 → `daily_cb_scan.py` → `claude -p` 寫評論+build+push（見上）→
  失敗才落回純數字的 `build_daily_cb_rank_json.py` + git commit/push 備援（跟
  `all-data.json` 撞車時重試 3 次）。也可以不用 exe 直接跑：
  `PYTHONUTF8=1 python scripts/publish_daily_report.py [--top 100] [--no-push] [--no-claude]`。

**表格各欄位定義**（2026-09-23 記錄）：

CB 端：
- **CB量比** = 當日 CB 成交量 ÷ 過去 60 個交易日均量(不含今天)；均量 <5 張顯示「—」(基期太小倍
  數沒意義，如新掛牌 CB)。算法見 `daily_cb_scan.py` 的 `base = sum(vl[n-61:n-1]) / min(60, n-1)`。

個股技術面：
- **股當日/5日/20日** = 個股收盤價對 1/5/20 個交易日前的累積漲跌%。
- **股量比** = 個股當日成交量 ÷ 20 日均量(不含今天)；≤0.5 視為量縮。
- **位階** = (今日收盤 − 60日最低) ÷ (60日最高 − 60日最低) × 100%。
- **均線** = 收盤>月線(20MA)>季線(60MA) → 「多頭」；收盤<月線 → 「月線下」；其餘 → 「整理」。

個股籌碼面：
- **外資5日/投信5日** = 最近 5 個交易日買賣超合計(張)。
- **大戶4週** = 集保股權分散表「持股 100 張以上」佔股本比例，本期 − 4 期(週)前的差(百分點)。
- **融資日增/融券日增** = 融資(或融券)餘額今日 − 昨日(張)。
- **融資5日** = (今日融資餘額 ÷ 5 日前餘額 − 1) × 100%。
- **券資比** = 融券餘額 ÷ 融資餘額 × 100%。
- **週報分** = 借用 §2.6 週報同一套 12 項加權評分，這裡僅供參考(不受多頭門檻篩選)。
- **券商買超前2/前5集中** = 當日券商分點買超(買張−賣張)排名前 2 名；前 5 名合計淨買 ÷ 當日
  個股總成交量 × 100%，算法見 `daily_cb_scan.py` 的 `broker_today()`。

以上全部沿用 `holdings_review.analyze` 的計算，跟 §2.6 週報表格是同一套公式，只是週報算的是
「股票 20 日量比」、日報這裡另外多算了「CB 60 日量比」。

### 2.8 日報/週報強化 (2026-10-04)

針對「自動報告的比較段不可信、失真只靠文字提醒、沒驗證」做的一批改動，全部是**腳本先算好、claude 只解讀**：

| 項目 | 檔案 | 說明 |
|---|---|---|
| **盤下鎖碼偵測** | `scripts/lib/cb_offmarket.py` | 網路技巧(鄭大 CB 社團)：盤面成交量很小，但三大法人(多為自營商＝券商做 CBAS 拆解)淨買遠大於盤面量。資料 = `cbBondInstitutional`(CB 本身法人買賣超，合併儲存格代號欄留空) + `cbDailyTrading` 成交量 + `cbasCalendar.issuedInfo.balThisWeek`(發行餘額)。觸發：單日淨買 ≥100 張且(≥盤面量 1.5 倍 或 ≥餘額 3%)，或 5 日累計 ≥200 張且 ≥盤面 5 日量 1.5 倍且 ≥餘額 8%。驗收案例：晟田五 2026-09-30 盤面 309、自營 +1,375、佔 3,000 張的 45.8%。**資料現象，不等於特定人鎖碼** |
| **族群共振** | `scripts/lib/sector_resonance.py` | 上榜個股依 `industry_chain/sectors.json`(細分板塊 110 類)歸類，排除「…・其他」大雜燴板塊，**命中比例優先**排序；附成員今日漲跌中位數與近 5 日法人淨買(億，來自 `sector_flow.json` stk) |
| **點名後追蹤** | `scripts/lib/pick_followup.py` | 日報：昨天 highlights → 今天；週報：上週 70+/80+ → 本週。對照「網站內 CB 個股中位數」(stockTrading 只含 CB 白名單個股，約 415 檔，不是全市場) |
| **失真旗標** | `daily_cb_scan.py distortion_flags()` | 掃描階段打 `flags`：CB基期過小(60日均量<5)、CB爆量不漲、個股量縮上漲、個股爆量收黑、融資餘額<300張、融券基期小、無週報分。網頁 CB 欄位顯示 ⚠，hover 看原因 |
| **週報差異預算** | `scripts/weekly_diff.py` → `scripts/output/weekly_diff.json` | 升級/降級/新進 70+/掉榜(含原因 score/gate/nodata)/族群共振/點名追蹤/本週盤下鎖碼。掉榜 gate 原因需要 `positive_scan.py` 新存的 `positive_rejected.json`(被多頭門檻擋掉的 60+)。`prompt_universe.md` 規定「與上次比較」數字一律引用此檔 |
| **評論對帳** | `scripts/verify_commentary.py daily\|weekly` | build 前跑：date/段落/highlights 與資料一致、文字裡「股名…NN.N 分」只能是本期或上期分數、週報 highlights 須恰為 80+ 全部、artifactUrl 與 reports/weekly 檔存在。ERROR → 結束碼 1；兩份 prompt 都要求修到 0 個 ERROR |
| **失敗告警** | `scripts/lib/notify.py` | Telegram 只發管理員(`TG_CB_CHAT_ID`，不廣播白名單)。週報：scan/diff 失敗、claude 跑完驗收不過(評論缺、artifactUrl 空、頁面不存在、未 push、對帳 ERROR)；日報：掃描失敗、評論未產出退回純數字、對帳 ERROR |
| **訊號回測** | `scripts/backtest_signal.py` → `scripts/output/backtest_signal.json` | 見下 |

網頁日報分頁在評論下方多一塊「附加分析」(`js/dailyView.js buildExtras`)：盤下鎖碼表、族群共振表、昨日點名追蹤；資料在 `daily_cb_rank.json` 的 `extras`。

**回測結果 (2026-10-04，只陳述事實；進場=訊號日收盤，未計成本/滑價/流動性)**：
- 盤下鎖碼 2026 全年重建，去重後 225 件事件：之後 5/10/20 日 CB 超額(對全部 CB 中位數)**平均 +1.4/+1.6/+2.9%，但中位數 ≈ 0、勝率 ≈ 50%**——平均被少數大贏家(最大 +56%)拉高；「淨買 ≥1.5 倍盤面量」子集反而中位數為負(勝率 40~46%)；佔餘額 5~15% 子集勝率 70% 但只有 20 件。結論：**目前不能當進場訊號，只當觀察清單**，條件待更多樣本再調。
- 日報榜單個股分數：≥70 / 60~69 / <60 之後 1/3/5 日平均報酬 1.01/3.44/4.45% vs 0.47/1.39/2.66% vs 0.29/0.80/1.25%(全市場 0.42/1.38/2.31%)——**分數越高報酬越高，單調**，但樣本只有 8 個資料日且同一檔重複計入、含動能效應。
- 週報分級只有 6 份快照(A 級僅 0~5 檔)，樣本太小不下結論。**分數無法用歷史資料重算**，只能靠每期快照累積；要更準得開始每天存分數快照。

---

## 3. 技術分析 Modal

### 3.1 個股技術分析 ([js/charts.js renderTech*](../js/charts.js), [js/app.js openTechModal](../js/app.js))

**標題列**:
- ◀ 股號 股名 ▶ — 置中,固定寬 280px,箭頭不跳動
- 左右箭頭切換 `filteredData` 內前後股票 (兩 modal 並排時連動同步)
- 右邊 `CB 技術分析` 按鈕 (點開後兩 modal 並排對照)
- ⚠️ header 左側「統一/富邦/元大額度」勾選 (未串接到主邏輯,待補)

**版面**: 上下兩區,**35% : 65%** 比例
- **上**: K 線 / 量能 + MA5/MA10/MA20 線 + 成交量 bar (色塊 legend 同列)
- **下**: 2 個檔案夾 tab 切換

| Tab | 3 個 sub-chart |
|---|---|
| 法人買賣 | 外資 / 投信 / 自營商 (bar=當日買賣超,line=累積持股,左軸=張,右軸=累積) |
| 資券 | 乖離率 5/10/20 三線 + 融資 (bar=增減,line=餘額) + 融券 |
| 大戶明細 | 張數比例 (大戶%/散戶%/股價) + 持股人數 + 週明細表 — 見 §3.1b |

時間軸: 預設 **60 個交易日** (`APP_CONFIG.techAnalysisDays`)

**縮放 + 左右平移** (2026-08-18):視窗由兩個參數決定,個股 / CB 兩個 modal **共用同一組**,
所以並排對照時會同步移動。

| 參數 | 意義 |
|---|---|
| `APP_CONFIG.techAnalysisDays` | 視窗長度 (20~240) |
| `APP_CONFIG.techAnalysisOffset` | 視窗右緣距離最新一筆的根數 (0 = 貼齊最新) |

| 操作 | 行為 |
|---|---|
| 滾輪 | 縮放視窗長度 |
| 拖曳圖面 | 左右平移 (往右拖 = 看更早的歷史) |
| Shift+滾輪 | 左右平移 (一次 1/4 視窗) |
| ← / → | 平移一根,按住 Shift 一次半個視窗 |
| 點右上角徽章 | 回到最新 (offset 歸零) |

- 取窗一律走 `techSlice()` / `techMaxOffset()` ([js/config.js](../js/config.js)),
  K 線、法人、資券、CB 溢價/餘額所有 sub-chart 共用,不再各自 `slice(-days)`
- 拖曳用 pointer events + `setPointerCapture`,滑出圖表外也不會斷;
  一根 K 棒的像素寬優先讀 Chart.js 的 `chartArea.width / labels.length`,拿不到才用容器寬估算
- 操作方向與「發行事件軸」那張 K 線 (§8.2) 對齊
- 徽章 offset > 0 時轉琥珀色並顯示 `←N`;開窗時 offset 歸零
  (並排時開 CB 窗不歸零,才不會把個股窗已拉好的位置洗掉)
- 滾輪拉長視窗後 offset 可能超過上限 → 夾回 `techMaxOffset()`,否則右側會空一段

### 3.1b 大戶明細 tab (集保股權分散表)

資料來源 = **集保 TDCC 股權分散表**,每週五一筆 (跟日 K 對不上,所以這個 tab
**不吃 `techSlice()`**,自己取最近 `APP_CONFIG.holderWeeks` 週,預設 52 週)。

**門檻列** (兩組 segment,狀態存在 `APP_CONFIG`,個股/CB modal 共用):

| 控制 | 選項 (張) | 對應集保持股分級 |
|---|---|---|
| `大戶持股>` (`holderBigLots`, 預設 1000) | 200 / 400 / 600 / 800 / **1000** | 11-15 / 12-15 / 13-15 / 14-15 / **15** |
| `散戶持股<` (`holderSmallLots`, 預設 50) | 10 / **50** / 100 / 200 / 400 | 1-3 / **1-9** / 1-9+10 … 依級距邊界 |

- 門檻選項**必須落在集保級距邊界上**,不然級距切不乾淨 → 選項寫死在
  [js/config.js](../js/config.js) `HOLDER_BIG_THRESHOLDS` / `HOLDER_SMALL_THRESHOLDS`,
  加總靠 `holderBigIdx()` / `holderSmallIdx()` 由 `HOLDER_LEVELS` 的 loLots/hiLots 推
- 散戶預設 <50 張 = **分級 1-9** (使用者定義的散戶)
- 每個按鈕的 tooltip 會標它涵蓋哪幾個分級

**3 個 sub-chart** ([js/charts.js](../js/charts.js) `renderTechHolderChart` /
`renderTechHolderPeopleChart`,序列由 `buildHolderSeries()` 統一組):

| 區塊 | 內容 |
|---|---|
| 張數比例 | 左軸 大戶% (橘) / 右軸 散戶% (綠) / 隱藏軸 股價 (灰) |
| 持股人數 | 左軸 大戶人數 (橘,填色) / 右軸 散戶人數 (綠) |
| 週明細表 | 日期 / 大戶持股% / 大戶增減% / 散戶持股% / 大戶人數 / 股價,新到舊,可捲動 |

- 股價取「集保資料日(週五)當天或之前最近一個交易日收盤」(`_closeAtOrBefore`),
  遇到週五休市不會開天窗
- 某級距整段沒資料回 `null` 不回 0 (缺資料 ≠ 0)
- 比例軸刻度到小數第 2 位 — 大戶比例常常一整年只動 1~2%,`toFixed(1)` 會整排一樣

### 3.1c 籌碼日報 tab (券商分點買賣超)

個股技術分析 modal 第 4 個 tab (仿 LINE「籌碼K線」的籌碼日報)。[index.html](../index.html) Panel D、[js/app.js renderBrokerDaily](../js/app.js)。

- **資料**:`data/broker_daily/YYYYMMDD.json` + `index.json`(日期清單),由 `scripts/build_broker_daily.py` 從 Drive 券商進出 CSV 產生。每檔每日只存買超 Top30 / 賣超 Top30 券商,格式 `[券商, 買張, 賣張, 買金額(千元), 賣金額(千元)]`,另存 `vol`(當日總成交張數 = 全部券商買進股數 / 1000)。預設保留 30 個交易日。
- **統計天數** 1/3/5/10/20:前端取最近 N 個日期檔跨日加總再排 Top15(天數不足的按鈕反灰)。跨日是「每天 Top30 的加總」,天數多時排名有些微誤差。
- **摘要**:籌碼集中 = 買方 Top15 淨買張 − 賣方 Top15 淨賣張;集中度 = 籌碼集中 / 成交量;佔股本比重 = 籌碼集中 / 發行張數。主力動向門檻(自訂):集中度 ≥20% 大買、≥5% 偏買、≤-20% 大賣、≤-5% 偏賣,其餘中性。
- **損益(萬)**:以網頁最新一根 K 線收盤價估算。買方 (收盤−買均價)×淨張、賣方 (賣均價−收盤)×淨張。
- **踩坑**:金額單位曾誤存成百萬元導致買均價縮 1/1000(金像電顯示 1.00);金額欄一律是「千元」,均價 = 金額/張數。
- 沒有券商進出資料的標的(不在抓取清單)整頁顯示「此標的在所選期間沒有券商進出資料」。

### 3.1d 營收 tab (月營收 MoM/YoY)

個股技術分析 modal 第 5 個 tab。[index.html](../index.html) Panel E、[js/app.js renderRevenuePanel](../js/app.js)、[js/charts.js renderTechRevenueChart](../js/charts.js)。

- **資料**:`data/revenue.json`,格式 `{code: {n: 名稱, m: {"YYYY-M": 千元}}}`,由 `scripts/build_revenue.py` 產生。**只抓「網站標的池」**(見 10.3 白名單,約 4xx 檔),不是全市場 2000+ 檔。
- **兩段式來源**(見腳本開頭註解):
  1. **快速路徑**(每次都跑):TWSE OpenAPI 整批月營收 `t187ap05_L`(上市)+ `t187ap05_P`(上櫃),兩個 dataset 都掛在 `openapi.twse.com.tw`,不會撞到 `tpex.org.tw` 的 Cloudflare 封鎖(此站對部分 IP 會整域擋掉)。單月全市場一次拿齊,只挑標的池內的股號寫入。
  2. **回補路徑**(只對「還沒抓過」的股號跑,用 `_bf` flag 標記):FinMind `TaiwanStockMonthRevenue` 逐檔拉完整歷史(預設回補到 2018-01)。FinMind 匿名配額很緊(實測連續打幾百檔就會 402/403),遇到連續配額錯誤會提早結束該輪、留到下次排程(每月 1~15 日)自動接著補,不會卡死或洗掉已抓到的資料。標的池若有股號被踢出白名單,下次執行會自動從檔案移除。
- **前端顯示**:長條圖(只顯示目前表格對應的那兩年,隨 ◀▶ 連動)+ 兩年併排表格(仿 uAnalyze 排版:月 / 營收(百萬) / MoM% / YoY% × 2 年)。MoM/YoY 由前端從相鄰月份 / 去年同月自算,不存在後端。圖表區固定至少佔面板 1/3 高度(`.tech-chart-sub` / `.revenue-table-wrap` flex 1:2)。
- 沒有月營收資料(ETF/TDR/債券等非發行公司股號、或還沒被抓過/還沒公告)顯示「尚無月營收資料」。

### 3.1e EPS tab (單季 EPS QoQ/YoY)

個股技術分析 modal 第 6 個 tab,排版與 3.1d 營收 tab 完全對稱(月→季、MoM→QoQ)。[index.html](../index.html) Panel F、[js/app.js renderEpsPanel](../js/app.js)、[js/charts.js renderTechEpsChart](../js/charts.js)。

- **資料**:`data/eps.json`,格式 `{code: {n: 名稱, q: {"YYYY-Q": 元/股}}}` (Q 為 1~4),由 `scripts/build_eps.py` 產生,跟營收**同一個 workflow revenue-fetch.yml、同一個每月 1~15 日排程**一起跑。
- **兩段式來源**(見腳本開頭註解),跟營收版邏輯對稱但有兩個差異:
  1. **偵測路徑**:TWSE OpenAPI 整批 EPS `t187ap14_L`(**只有上市**)。⚠️ 它的「基本每股盈餘」是**年度累計**不是單季(2026-11 盟立 2464 Q3 被寫成累計 3.57、實際單季 2.81;歷年 Q4 也被寫成全年 EPS)。累計相減也還原不了(每季加權股數不同,3.57-0.24-0.42=2.91≠2.81),所以**不寫入數值**,只用來找「bulk 季別比 eps.json 最新季還新」的股號,丟給路徑 2 抓。2026-11-14 已對 209 檔上市標的重拉 FinMind 修正。
  2. **回補/更新路徑**:FinMind `TaiwanStockFinancialStatements`(篩 `type=="EPS"` 那幾列,已驗證是單季數字非累計)。跟營收不同,EPS **不是抓過一次就永久跳過**——用 `expected_quarter()` 依季報截止日(Q1 5/15、Q2 8/14、Q3 11/14、年報 3/31,留約 1 個月緩衝)粗估「這個時間點該有的最新一季」,股號目前最新一季落後這個推算值、或存的季數 < 5 (代表只有路徑 1 給的當季 1 筆、還沒做過 FinMind 全歷史回補)才會排進這輪回補。
- **前端顯示**:同營收 tab 排版,長條圖只顯示目前兩年、可能有負值(虧損季),用紅漲綠跌配色;表格欄位 季 / EPS(元) / QoQ% / YoY%。
- **負值基期**:`cur/base-1` 在基期為負時方向會反(-0.11→0.32 會算出 -390.9%),所以只有基期 > 0 才顯示百分比;跨正負顯示「轉盈/轉虧」,兩期皆虧顯示「虧損縮小/虧損擴大」(`epsChg()`)。

### 3.1f 法人目標價 tab (券商報告目標價, 2026-12-03 新增)

個股技術分析 modal 第 7 個 tab。[index.html](../index.html) Panel G、[js/app.js renderTargetPanel](../js/app.js)、CSS `.tp-*`。版面參考看盤 App「法人目標」頁。

- **資料來源**:Drive「券商報告」資料夾 (`1UY8w7gbjZGNwRL3ATDvVExU9dcIesI-F`,他人經 LINE Bot 批量上傳,**不是本 repo 管的**),底下每天一個 `YYYY-MM-DD` 子資料夾,放各券商 PDF (2026-12 約 300 個資料夾 / 2.4 萬檔)。service account 讀得到 (連結分享)。
- **腳本**:`scripts/build_target_prices.py` → `data/target_prices.json` (`{updated, stocks: {code: [{b 券商, d 日期, tp 目標價|null, r 評等, px 報告時股價, s 摘要一句, id Drive檔}]}}`) + `data/target_prices_seen.json` (已處理檔 id,增量用)。
  - **只處理檔名含已知股號** (`data/stock_names.json`) 的 PDF;盤勢/產業/總經報告直接略過 (約 13k/24k 檔是個股相關)。券商、日期也從檔名解析 (8 碼/6 碼/民國 7 碼日期,都沒有就用資料夾名)。
  - **純規則抽取,不用 LLM** (GHA 不需額外 secret)。單股報告:前兩頁所有「目標價」錨點投票 (`目標價 X 元`、`12個月目標價 (NT$)`、群益 `3 個月/12 個月`、國票/兆豐「投資評等/目標價」下一行、`TP 230`、英文 `Price target NT$`/`TP to NT$`;「從 X 上修至 Y」取 Y;前次/原/vs 開頭的排除;表頭並列兩數字(前次/本次)降權)。抽不到目標價但有評等也收 (tp=null,只算看多比例)。
  - **多股晨訊/早報** (檔名多個股號或含早報/晨訊):以股號/股名為起點切段到下一檔表頭,取最靠近的目標價;**同一份文件多檔抽到同值 = 切錯,全丟**。漏抓比誤抓好。
  - **摘要**:偵測頁面分欄 (字元 x 分布找空白切點) 後,取「含目標價+建議/評等」那句 (不足 60 字補前一句),≤160 字。repo 是 public,只放一句重點 + Drive PDF 連結。
- **踩坑**:中信字型把數字拆成 `1 5 3 .0 元` → 中信一律合併數字間空白 (其他券商只在大量出現時才合併,避免把「目標價 195 220」併成 195220)。收盤價 regex 要嚴格 (曾把「收盤價 6個月目標價」的 6、「收盤 / 2026」吃成股價,再用比例過濾把正確目標價濾掉)。合庫部分報告只給評等不給目標價;中信「法說摘要」兩者都沒有 → 不收。
- **前端**:共識目標價 = 近 180 天**每家券商最新一份**的平均 (目標價/目前收盤 不在 0.25~4 倍的不計),最高/最低同口徑;潛在報酬一律對**目前收盤價**;看多% = 同窗口每家最新評等中屬買進類 (Buy/買進/增加持股/強力買進/逢低買進/Outperform/Overweight…) 的比例。下方逐份報告卡片 (券商、評等、日期、目標價、潛在報酬、摘要「更多」展開、PDF 連結)。
- **排程**:`.github/workflows/target-prices.yml` 每日 12:30 / 20:30 TPE,掃近 7 天資料夾的新檔 (`--days`);首次回補本機跑 `python scripts/build_target_prices.py --full --workers 10` (約 13k PDF、10 程序 ~1.5 小時)。

### 3.2 CB 技術分析

**標題列**: ◀ CB代號 CB名 ▶,多 CB 時用 tab pills 切換 (active 藍底)

**版面**: 同上下結構
- **上**: CB K 線 / 量能
- **下**: 2 個檔案夾 tab

| Tab | 3 個 sub-chart |
|---|---|
| 法人買賣 | CB 外資 / CB 投信 / CB 自營商 |
| 溢價/餘額 | CB 溢價率 / 流通餘額 / (保留空格) |

**共用 X 軸**: `cb.ohlcv ∩ stock.trading` 日期交集,排除非交易日

### 3.3 並排對照模式

- 任一 modal header 點對方按鈕 → 雙開
- 兩個 modal 各佔 49vw,任一關閉自動退出並排
- 左右箭頭切股票時雙邊連動

### 3.4 簡易報告 & 企業報告 (詳情面板 / 股價資訊)

詳情面板「股價資訊」標題列右側有兩顆按鈕:

| 按鈕 | 行為 | 來源 |
|---|---|---|
| `簡易報告` | iframe 內嵌 `investing.0099914.xyz/companies/{code}/` (對方已開放 frame-ancestors) | 外部一頁式投資儀表板 |
| `📄` | Modal 顯示 Drive 企業報告 PNG;header 一顆「📕 完整報告 PDF」按鈕,點開新分頁看 PDF | Drive `我的雲端硬碟/Telegram Bot/企業報告/` |

**📄 企業報告流程**:
- 後端 [build_company_reports_index.py](../scripts/build_company_reports_index.py) 掃 Drive 根 folder `1pck7m3BIKw69CtvByhhMV6D_wmbhHW1w`
- 每個子資料夾命名 `{4位股號}{name}/` (如 `2330台積電/`;2026-10-24 起由名稱在前改為股號在前,內部檔名前綴同步 `2330台積電_報告.pdf`),內含**依內容命名的版本子資料夾** (2026-10-24 起取代 V1/V2…):
  `26Q2` = 最新財報 2026Q2;`26Q2F1`/`26Q2F2` = 再含 Q2 季底後第 1/2 場法說;`26Q3`、`26Q3F1`…
  排序 = (年, 季, F)。同內容基礎的舊重跑版放 `_封存/` (不收)。`_產業鏈總覽` 無財報季別,仍用 `V{n}`
- 版本名由企業報告 skill 的 `scripts/report_version.py` 依 sources 推算 (最新 `季報_YYYYQn.pdf` + 逐字稿日期);
  uAnalyze 逐字稿檔名帶法說日期 `{folder}_法說逐字稿_uAnalyze_{YYYYMMDD}.txt`
- 挑最新版本,從內找 `{code}.png` (簡易報告) 跟 `{code}_報告.pdf` (完整報告) 的 file id;>1 版時收 `versions` 供 modal 切換
- 報告清單頁版本篩選鈕依「財報季」分組 (26Q2 含 26Q2F1/F2);modal 版本列用 `_reportVerCmp` 排序 (不可再用 parseInt 數字)
- 寫 [data/company_reports.json](../data/company_reports.json): `{ stocks: { "3324": {png_id, pdf_id, version, folder_name}, ... }, _meta: {...} }`
- 整合到 `parse_and_export.py` **Phase 4.9**,每日 pipeline 自動重建索引
- 前端 [sheetsApi.js](../js/sheetsApi.js) `loadAll()` 併發載入,塞進 `data.companyReports`
- [app.js openCompanyReportModal](../js/app.js) 查 code → 動態組 thumbnail URL: `https://drive.google.com/thumbnail?id={png_id}&sz=w1600`,PDF 開 `https://drive.google.com/file/d/{pdf_id}/view`
- 找不到 → 顯示「此標的尚未產出企業報告」

**Service Account 要求**: `stocks-backup@cb-analysis-494501.iam.gserviceaccount.com` 需有「企業報告/」folder Viewer 權限

---

## 4. CB 日曆 tab ([js/calendar.js](../js/calendar.js))

- **月曆**: 6 週 × 7 天,事件以 chip 顯示
- **9 種事件類型** (左側 legend 可勾選):
  - CB發行日 / CB拆解日 (預設開)
  - CB詢圈期間 / CB競拍期間 / 董事會公告日
  - CB到期日 / CB賣回日 / 強制贖回日 / 重設轉換日
- 點 chip → 切回 CB 分析並開該股詳情
- **左側下方 CB 開標統計表**: 開標日 / CB名稱 / 最低 / 平均 / 競拍張
  - 按開標日新到舊排序
  - 點 row 開啟既有 auction modal
  - 背景 silentRefresh 完成後自動 re-render
- **資料來源**: 統一 CBAS (`lib/cbas_calendar.py`) 為主來源,**元大「發行案件」(`lib/yuanta_issuance.py`) 補充 + 核對**
  - 元大每天更新,常比統一更早收錄新案並補上掛牌/拆解日
  - 統一缺的 (cbCode,type) 事件用元大補進去 (每筆標 `source:'yuanta'`),統一已有則保留統一、不覆蓋
  - 核對摘要寫在 `cbasCalendar.yuantaCrosscheck` ({consistent, supplied, mismatches[], onlyYuanta[]}),並推送到 Telegram (`↳ 元大核對 補充N 不符N 僅元大N`)
  - 來源檔:Drive `CB發行案件-元大` folder,檔名 `CB發行案件彙整-元大債券{民國YYYMMDD}.xlsx`,挑日期最大那份

---

## 5. ETF 持股 tab ([js/etfView.js](../js/etfView.js))

- 15 檔 ETF 持股對比 (5 欄 grid)
- 與 CB 發行資訊交叉比對

---

## 6. VCP 選股 tab ([js/vcpView.js](../js/vcpView.js))

全台股 (上市+上櫃 ~1990 檔**個股**, 排除 ETF/權證) 的 VCP (Volatility Contraction
Pattern) 掃描。資料來源 `data/vcp.json` (由 `scripts/vcp_scanner.py` 產生)。

- **screener 表格**: ☆ / 代號 / 名稱 / 市 / 等級 / 狀態 / 分數 / 收盤 / Pivot / 距% / 波數 / 收斂深度 / 量縮
- **三級 tier** (一次掃描同時判定, 前端即時切換): 嚴格(高點帶寬≤3%) / 標準(≤4%) / 寬鬆(≤6%)
- **狀態 stage**: 突破(剛站上壓力線+帶量) / 待突破(貼壓力線下方) / 已突破(延伸) / 觀察
- 點列開 **K 線收斂圖 modal**: K棒+MA+量, 疊「壓力線(Pivot)金線」+「收斂區塊」+ 收斂明細表

### 6.1 偵測模型 (壓力線觸碰)

1. 盤中高低點 ZigZag (≥8% 反轉) 找轉折峰/谷;**反轉須在比極值更晚的交易日確認**
   (單根大振幅 K 棒不可同日製造一高一低)
2. 由高往低找壓力線 (ceiling),須全部滿足:
   - 觸碰 ≥2 次、首末橫跨 ≥20 日、最後觸碰在近 30 交易日內
   - **相鄰觸碰間隔 ≤35 日** (砍 V 型反彈, 如 2880)
   - **收斂期間高點不得高於壓力線 >6%** (砍被貫穿洗盤, 如 4722)
3. 每次觸頂 = 一波收斂;**低點只取高點「之後」的日子最低** (同日高低不重複取)
4. **Pivot = 有確認回檔的收斂波高點最高值** (不含突破當下尚無回檔的高點, 如 6672)
5. 共同條件: 高點群等高(帶寬) + 低點逐步墊高 + 深度遞減 (量縮僅計分不過濾)
6. 趨勢前提: Minervini 趨勢樣板 (收盤>MA50>MA150>MA200、距52週高≤25%…)
7. **嚴格級額外**: ≥3 波 + 帶寬≤3% + 現價距「近6個月高點」≤20%
8. stage 純看價格相對 Pivot: breakout(剛站上0~6%) / setup(下方0~near) /
   extended(上方>6%) / watch(下方>near);是否帶量另記於 `volSurge`

### 6.2 資料 pipeline (**GitHub Actions 自動化**)

```
Drive 上市/上櫃每日交易明細 CSV
  │ .github/workflows/vcp-scan.yml   排程 19:35 TPE (11:35 UTC) 週一~五
  │   1. actions/cache 還原 scripts/cache/universe/ (與強勢股共用 universe-cache-* 池)
  │   2. build_universe.py --refresh-latest  抓 Drive 當天最新交易日
  │   3. vcp_scanner.py --no-excel           產 data/vcp.json
  ▼
data/vcp.json  ──commit + push──▶ 觸發 GH Pages rebuild ──▶ 線上網站
```

- ⚠️ 全市場歷史**只在 Drive 原始 CSV** (all-data.json / Supabase 都被 CB 白名單砍過)
- 快取與 Excel 在 `.gitignore`, **不上傳**; 上線只 commit `data/vcp.json`
- 與 [strength-scan.yml](../.github/workflows/strength-scan.yml) 讀同一份快取但**獨立成兩支** workflow (故障隔離);
  排程錯開 5 分鐘 (VCP 19:35 / 強勢股 19:40) 避免同時搶 Drive
- 本機仍可手動跑: `python vcp_scanner.py [YYYYMMDD]` (預設出 Excel, 加 `--no-excel` 略過)
- ⚠️ `is_individual_stock` (vcp_scanner 自有一份) 未排除 `00` 開頭 ETF — 與 lib/universe 版不同,
  待統一 (strength 版已修, 見 §7.1)

---

## 7. 強勢股 (相對強度 RS) tab ([js/strengthView.js](../js/strengthView.js))

> **[2026-08-14] 已暫時封存**:前端 tab 按鈕在 [index.html](../index.html) 被註解掉
> (`tab-strength`),`strength-scan.yml` 的每日排程也停用 (只留 workflow_dispatch)。
> 程式碼 (`strengthView.js` / `strength_scanner.py`) 與 `data/strength.json` 全部保留,
> 復原 = 取消註解那一行 tab 按鈕 + workflow 的 schedule 區塊。以下說明為封存前狀態。

全台股 (上市+上櫃 ~1985 檔**個股**, 排除 ETF/權證) 的強勢個股掃描。資料來源
`data/strength.json` (由 `scripts/strength_scanner.py` 產生)。與 VCP 共用
`scripts/build_universe.py` 的全市場快取與 `scripts/lib/universe.py` 讀取/前處理。

**雙層版面**(方法論: 強勢類股 > 強勢個股 — 先找主流族群, 再挑族群內乖離健康的龍頭):

- **上層 族群強度熱圖**: 依族群 RS 中位數排名的 chips (強度條 + 成分股數 + RS≥90 檔數 + 龍頭), 點選即篩選下方個股
- **下層 個股排行**: ☆ / 代號 / 名稱 / 市 / **狀態** / **族群** / 總分 / RS / 動能 / 量價 / 收盤 / 漲跌% / 距高% / **乖離%** / 3月% / 12月%
- **側欄**: RS 門檻 segment (≥90/≥80/≥70, scanner 只輸出 ≥70, 預設顯示 ≥90) · 操作狀態勾選 · 排除⚠️延伸過熱 · 市場 · **熱門概念 chips** · 排序 · 搜尋
- 點列開 **K 線 modal**: K棒+MA5/20/60+量, 疊青色「52週高」虛線, 指標面板 + 概念標籤

### 7.1 三訊號 + 綜合分數

- **RS 相對強度** (主指標): 加權報酬 `0.4×3月 +0.2×6月 +0.2×9月 +0.2×12月` → 對全市場(通過流動性者)做**百分位排名 1~99**。缺長期歷史的期間跳過並重新正規化權重。
- **動能** (0~100): 均線多頭排列 + 距52週高 + 突破新高(短60日/長252日) + 近月報酬 + MA60上揚
- **量價** (0~100): 近5日均量/近60日均量 + 上漲量/下跌量(累積) + 當日量/50日均量
- **綜合分數** = `0.5×RS + 0.3×動能 + 0.2×量價`
- 流動性/體質過濾: 4碼個股、收盤≥10、近50日均額≥2000萬、歷史≥120根
  - ⚠️ `is_individual_stock` 須排除 `00` 開頭 — 4碼老 ETF (0050/0052/0056…) 會通過「4碼純數字」檢查

### 7.2 操作狀態 stage + ⚠️延伸旗標 (門檻經真實資料校準)

**stage 四態互斥** (回答「現在在哪、能不能買」), 依序判定:

| 狀態 | 條件 | 意義 |
|---|---|---|
| ⚪ 修正觀察 watch | 距52週高 >25% 或 跌破 MA60 | 強勢已破壞 (25% = Minervini 趨勢樣板 Stage 2 上限) |
| 🔴 突破中 breakout | 距高 ≤5% **且** 近5日剛創52週高 **且** 帶量 | 正在發動, 最可操作 |
| 🟢 貼高蓄勢 setup | 距高 ≤10% | 在買點附近等突破 |
| 🔵 回檔整理 pullback | 距高 10~25% 且站上 MA60 | 仍強, 但需重建型態 |

**⚠️延伸過熱 extended** = 對 MA20 乖離 ≥15%, **獨立風險旗標可疊加在任何 stage 上**, 不是第五態。

- ⚠️ **不可把 extended 做成互斥狀態**: 6182 合晶「今天爆量創新高」+「乖離37%已噴出」是兩個不同軸的事實,
  壓成單一標籤必丟一半資訊。實測: extended 若排在 breakout 前判定, 會把當日所有貼高領頭羊吃光 → breakout 歸零。
- ⚠️ **突破的兩個條件必須是「且」不是「或」**: 用「或」時 3675 德微 (5日前創高、之後跌13.7%、量比0.51)
  這種**失敗的突破**會被誤判成「突破中」。帶量門檻同理不可只看單日爆量 (8096 擎亞 量比0.79 曾誤入)。

### 7.3 族群 (產業) 強度

分群鍵 = `產業分類2 if ≠'-' else 產業分類1` (來源 `all-data.json` 的 `stockIndustry`, 覆蓋 ~1950 檔)。

- ⚠️ **上市/上櫃分類欄位不一致**: 上市 `ind1=電子工業, ind2=半導體業`;其他 `ind1=半導體業, ind2='-'`。
- ⚠️ **同產業不同名**: `金融業`/`金融保險`、`其他電子業`/`其他電子類` 等 6 組 → `GROUP_ALIASES` 合併。
- 強度 = 族群內 RS **中位數** → 小樣本收縮 `(n×med + 10×50)/(n+10)` → 對族群做百分位 1~99。
  - 用中位數: 避免單一妖股 (禾伸堂 12月+1198%) 把整個族群拉高。
  - 收縮 + 成分股 ≥15 才排名: 未收縮時「化學工業」(8檔, RS≥90僅1檔) 強度 96, 竟排在
    「電子零組件業」(160檔, RS≥90有39檔) 之前。`其他` 是混合桶, 標在個股上但不排名。
- ⚠️ **族群統計必須在 RS 門檻篩選「之前」算** — 要用全部通過流動性的 ~1050 檔, 否則中位數只算到
  RS≥70 的倖存者, 每個族群都會虛高。
- scanner 對 `all-data.json` 的依賴有 graceful fallback: 檔案缺失/格式變動只是不分群, 不會讓 workflow 掛掉。

### 7.4 除權息/分割的處理 (乾淨區間)

不做價格還原。改成「**遇到斷點只在斷點後的乾淨區間量強度**」: `preprocess` 標記單日
向下跳空 >15% 的斷點(分割/大額配股/減資假象),報酬與新高的回看窗一律**不跨越最近一次
斷點**。這樣分割不會低估、暴跌/減資假象也不會被灌成強勢。
> 早期做過「向後還原」但會把 -80% 的暴跌斷點當配息往上還原,把暴跌股假造成 RS90+,已廢除。
> 代價: 近期剛分割(如國巨 2327)的股, 12月報酬跨不過斷點會顯示 0, 但仍靠乾淨的 3/6 月給到高 RS。

### 7.5 資料 pipeline (**GitHub Actions 自動化**, 與 VCP 不同)

```
Drive 上市/上櫃每日交易明細 CSV
  │ .github/workflows/strength-scan.yml   排程 19:40 TPE (11:40 UTC) 週一~五
  │   1. actions/cache 還原 scripts/cache/universe/ (增量, key 帶 run_id 持續保溫)
  │   2. build_universe.py --refresh-latest  抓 Drive 當天最新交易日
  │   3. strength_scanner.py --no-excel      產 data/strength.json
  ▼
data/strength.json  ──commit + push──▶ 觸發 GH Pages rebuild ──▶ 線上網站
```

- 排在 fetch-stocks (18:23 TPE 寫 Drive) 之後;cache miss 時 build_universe 自動全量重建 (無狀態 fallback)
- 手動觸發: workflow_dispatch 可指定 as-of 日期
- 本機驗證: `python strength_scanner.py [YYYYMMDD]` (預設出 Excel 到 scripts/output/, 加 `--no-excel` 略過)
- 全市場歷史**只在 Drive 原始 CSV**, 同 VCP;快取/Excel 在 `.gitignore` 不上傳

---

## 8. CB 開標統計表 Modal ([js/auctionView.js](../js/auctionView.js))

**上一檔 / 下一檔** (2026-08-20): 標題列右側 `◀ 59/60 ▶`,或直接按 `←` `→`
(`App.onAuctionKey`,輸入框聚焦時不攔)。順序 = `twsa.json` 的 `auction` 陣列排列
(序號 115001、115002… 依開標先後),與進入畫面無關;頭尾不繞回去。
⚠️ `showAuctionModal` 的現股**必須用 cbCode 前 4 碼查 stockMap**,不能用
`selectedStock` — 切檔後 selectedStock 還停在原本那檔,會畫錯 K 線。
`AuctionView.open(payload, {keepPage:true})` 讓切檔時留在目前分頁。

從 CB 卡按鈕 / CB 日曆側欄 row 點擊觸發 (`App.showAuctionModal(cbCode)`)。
**兩頁式**:同一個 modal,上方 pill tab 切換,資料由 app.js 組好 payload 丟進
`AuctionView.open()`(cbCode / auction 原始列 / stock.ohlcv / convPrice / tcri / events)。

### 8.1 第 1 頁「開標全覽」

- **開標摘要 6 KPI**: 競拍張數 / 合格投標(+筆數) / 需求倍數 / 得標張數(+筆數) / 加權均價(+溢價率、轉換價值) / 得標總金額(億)
  - 需求倍數 = 合格投標張數 ÷ 競拍張數
  - 轉換價值 = 100 × 開標日現股收盤 ÷ 轉換價;溢價率 = 加權均價 ÷ 轉換價值 − 1
  - 轉換價來源:已掛牌用 `cb.issueConvPrice`,未掛牌退回初級市場卡 `pm.convPrice`
- **得標價位分布圖** (手繪 SVG 棒棒糖,非 Chart.js): 線高/點大 = 該價位張數
  - 綠 = 均價以下、紅 = 均價以上,橘線 = 加權均價
  - X 軸上界取**成交量加權 P99**,單筆極端高價踢出範圍並在右下註明
  - 黃色價帶 = 涵蓋 ≥30% 得標張數的**最窄連續價帶** (雙指標掃描 `mainBand`)
  - 標註張數最大的 3 個價位;頁尾給「前 3 價位占比」
- **關鍵足跡表**: 取張數最大的 10 個價位、再依價格由高至低 — 價位/溢價率/得標張數/成交金額/占總量
- **法人足跡**: 甜甜圈(法人合格投標比率) + 合格投標、法人得標兩條比例棒

### 8.2 第 2 頁「發行事件軸」

- **現股日 K** (Chart.js + 自繪 plugin): 轉換價虛線 / 競拍期間色塊 / 事件編號圓點
  - 視窗 = 第一個事件前 20 根 ~ **最後一個「已發生」事件**後 25 根,不足補到 50 根
  - 賣回日/到期日在數年後,若拿來當右界會把發行期間壓成左邊一小撮 → 只看已發生事件
  - **滾輪縮放 + 拖曳平移** (2026-08-20, `bindKInteractions()`):
    滾輪 = 縮放(以自動視窗當倍率 1,下限 20 根、上限整段歷史);
    按住拖曳 = 左右平移(pointer events + setPointerCapture,滑出圖表外也不斷);
    Shift+滾輪 = 平移。徽章顯示根數,hover 顯示目前日期區間。
    平移量 `kPan` 是相對「自動視窗右界」的位移(根),每次繪製後夾回合法範圍再寫回,
    否則同方向一直拖會累積成大數字、回頭要拖很久才有反應。
    只攔 `.auc-k-wrap` 上的事件,面板其他地方照常捲動;換一檔 CB 時 zoom/pan 都重設
  - ⚠️ 早於視窗左界的事件必須**不畫**:`dates.findIndex(d => d >= e.ymd)` 會回 0,
    半年前的董事會公告會被畫在第一根 K 棒上,縮放後特別明顯 (2026-08-20 修)
- **完整事件總覽**: 固定七段 CB 發行流程 (`TIMELINE_SLOTS`),不依日期排序而是照流程順序:

  | # | 節點 | 來源 |
  |---|---|---|
  | 1 | 董事會公告 | `cbasCalendar` board 事件 (含 `data/cb_board_dates.json` 存檔回填) |
  | 2 | 代收價款公告 | MOPS 重大訊息「…代收價款行庫及存儲專戶行庫」(`scripts/mops_news.py`) |
  | 3 | 競拍公告(轉換價公告) | MOPS 重大訊息「…之轉換價格及溢價率」(`scripts/mops_news.py`) |
  | 4 | 競拍期間 | 日曆 auction 事件,沒有就用 twsa「投標期間」 |
  | 5 | 競拍結果公告 | twsa 開標日期 (帶均價/張數/轉換價) |
  | 6 | CB 上市櫃日 | 日曆 issue 事件 |
  | 7 | CB 拆解日 | 日曆 aso 事件;沒有的話由 Phase 4.76 用上市櫃日推算 (標「推估」) |

  抓不到日期的節點**留空位顯示「尚無資料來源」並調暗**,不會悄悄消失;
  只有拿到日期的才給編號 (K 線圓點用同一組號碼)。
  七段以外的既有事件 (詢圈/重設轉換/賣回/到期/強贖) 依日期接在後面。

### 8.2.1 董事會公告日存檔 (`data/cb_board_dates.json`)

CBAS 的董事會公告日只出現在「董事會公告 / 近期生效」兩張分頁,案子一推進到
「近期掛牌」就從表上消失,`已發行CB資料.xlsx` 也沒有這欄 → **開標後回頭看已經
查不到當初的董事會日**(所以現有 58 檔有開標統計表的 CB,沒有任何一檔在日曆
裡還留著 board 事件)。

`lib/cbas_calendar.py::_merge_board_archive()` 每次解析時把看到的 board 事件
累積寫進 `data/cb_board_dates.json`(同一檔留最早那次 = 董事會決議發行),再把
已從 CBAS 消失的補回 events(`source: "archive"`)。
`parse-and-export.yml` 的 `git add` 有帶這個檔,不然 runner 每次都從空的重來。

⚠️ 這是**往後累積**的機制:2026-08-16 用當時日曆上的 81 筆 board 事件做初始
seed,更早就已經掛牌的 CB(含 32191 倚強科一)追不回來,那一格會顯示「尚無資料來源」。

### 8.2.4 缺漏的拆解日用上市櫃日推算 (Phase 4.76, 2026-08-20)

CBAS 的拆解日只出現在「預計發行 · 近期掛牌」那張表,案子一掛牌就從表上消失
→ 掛牌一陣子的 CB 全都沒有 aso(開標清單 55 檔 CB 裡 45 檔缺)。

慣例:**上市櫃日當天算第 1 個交易日,第 6 個交易日拆解**。以 31494 正達四驗證
(上市 2026/08/31 → 拆解 2026/09/07),現有 4 組 issue+aso 齊全的資料 **4/4 吻合**。

`derive_missing_aso()` 以 `stockTrading` 的日期表頭當交易日曆(= 實際有成交的
市場交易日,自帶農曆假日),推不到第 6 個交易日的(上市日太新、或早於交易日表
起點 2025-01-02)就不補。補出來的事件標 `source: "derived"`,事件軸顯示
「推估 (上市櫃日起第 6 個交易日)」,跟 CBAS 給的真實日期分得出來。

2026-08-20 首次套用:全庫 373 檔缺 aso → 補上 202 檔,開標清單 55 檔 CB 全部齊了。

### 8.2.5 增資定價辨識 (`scripts/lib/capital_raise.py`, 2026-08-26)

從重大訊息「說明」全文辨識現金增資/私募流程,抽四個欄位 + 定價:

| 欄位 | 來源 |
|---|---|
| 公告時間 `announcedAt` | 重訊本身的發言日期時間 |
| 最後繳費期限 `payDeadline` | 原股東/員工認股繳款期間的**迄日** |
| 催繳/特定人 `chaseDeadline` + `chaseKind` | 催繳期間或特定人繳款期間,兩者都有取較晚的 |
| 新股上市櫃 `listingDate` | 股款繳納憑證上市櫃日 / 撥券日 |
| 增資定價 `price` | 每股認購(發行)價格 |

**做法是「先切編號欄位再抽日期」**,不是在整段文字裡找關鍵詞 —— 說明多半長這樣:

```
9.發行價格:每股發行價為新臺幣82元整
16.現金增資認股基準日:115/09/02
20.股款繳納期間:
115/09/07~115/09/11(原股東及員工繳款)
115/09/14~115/09/16(特定人繳款)
```

實測踩到的坑(都寫在程式註解裡,改規則前先看):
- 「新增**資金**貸與」也含「增資」兩字 → 一定要先排掉,還有配股配息/註銷庫藏股
- CB 或員工認股權「轉換普通股之增資基準日」是換股不是募資 → 排除
- 「20.股款繳納期間:」底下再拆成「(1)原股東…(2)特定人…」時**母欄位是空的**,
  `_field()` 不跳過空值就會誤判成沒資料
- 沒有編號欄位的散文(催繳公告)才走關鍵詞視窗,而且要**切句**:不切會把
  「繳款期限」抓成下一句的催繳迄日
- 視窗的 `back`(往前看)只能用來判斷 require/exclude,**不能拿去切句** —— 往前
  那段會撞到欄位編號被當成句尾,整段被砍光
- **含 `.{0,N}` 間隔的樣式一律要 `re.S`**:MOPS 會在句子中間硬斷行,
  「劃撥至該股
東及員工之集保帳戶」不跨行就整個配不到(新股上市櫃日漏抓的主因)
- 日期**寫在關鍵詞前面**的句型(「…115年09月08日劃撥至集保帳戶」)要用
  `date_back=True` 回頭找,而且只在同一子句內找(`_clause_before`),
  不砍子句邊界會撈到上一格的日期
- 找繳款期限要排掉含「特定人」的句子(back=60 才看得到「原特定人…調整繳款期間為…」),
  找催繳迄日要排掉「…劃撥至集保帳戶」那句(那是撥券日)

**說明全文的來源**:OpenAPI 有,但逐檔補漏的列表頁只有主旨 →
`fetch_mops_detail()` 用 MOPS 細節頁(`step=2` + `spoke_date`/`spoke_time`/`seq_no`,
三個值只在該列的 onclick JS 裡)補抓,只對疑似增資的公告抓,每次上限 `--details`(預設 80)。
抽出來的結果獨立存在 `capitalRaise`,因為說明全文 45 天後會被清掉(檔案大小),不能事後重算。
改了抽取規則要重算舊資料:`python scripts/mops_news.py --rebuild`。

前端:個股詳情面板「增資進度」區塊(沒有增資案就整區隱藏),上方四格摘要
**各取最近一則有值的**(定價在定價公告、上市櫃日在收足公告,不會在同一則),
下方列出該檔所有增資公告。只抓到主旨的標「無說明」。

### 8.2.2 MOPS 重大訊息 → 事件軸第 2/3 段 (`scripts/mops_news.py`, 2026-08-20)

CBAS / 元大 / 富邦三個初級市場來源都沒有「代收價款公告」「轉換價公告」欄位,
但發債公司一定會在公開資訊觀測站發這兩則重大訊息:

```
公告本公司國內第四次有擔保轉換公司債之轉換價格及溢價率      → auctionNotice
公告本公司國內第四次有擔保轉換公司債代收價款行庫及存儲專戶行庫 → collection
```

**期次 → CB 代號**:「第四次」→ 4 → `3149` + `4` = `31494`(第 10 次以上用
A/B/C…)。抽不出期次的公告不收,因為掛不到特定一檔 CB。
海外(ECB)、以及掛牌後的**轉換價「調整」/重設/停止轉換**都排除 — 那是既有 CB
的事件,不是發行流程的一站,收進來會把發行時的公告日蓋掉。

流向:`mops_news.py` → `data/mops_news.json` 的 `cbEvents` →
`parse_and_export.py` Phase 4.75 併進 `cbasCalendar.events` → 前端 `fill.collection`
/ `fill.auctionNotice` 直接 `evOf()` 讀。同 (cbCode, type) 只留最早那筆,重跑不重複。

⚠️ 是**往後累積**:OpenAPI 只給最近一個發言日,MOPS 逐檔查詢也只回最近數則
→ 2026-08-20 之前的公告程式抓不回來。這段歷史改由人工彙整補:
`scripts/import_cb_announcements.py` 讀 `CB重大訊息彙整.xlsx`(從 MOPS「歷史
重大訊息」114/115 年度逐檔查出來的),把 board / auctionNotice / collection
三欄寫進 `mops_news.json` 的 cbEvents(`src: "xlsx"`),之後每次 merge 都會沿用。
2026-08-20 匯入 122 筆 → 併進日曆 118 筆,**連董事會決議日也一起補回來**
(就是 §8.2.1 說 CBAS 掛牌後查不到的那一欄)。CB 代碼直接取表上的欄位,不從
主旨反推期次 — 主旨常一次公告兩檔(「第二次暨第三次」),反推會錯。

匯入後開標清單 55 檔 CB 的填充率:董事會 55/55、代收價款 54/55
(4113 聯上六 MOPS 查無)、轉換價公告 13/55(多數公司沒單獨發重訊,只在公開
說明書揭露)、上市櫃日 55/55、拆解日 55/55。

### 8.2.3 怎麼做到不漏抓

| 層 | 來源 | 覆蓋 |
|---|---|---|
| 主 | `openapi.twse.com.tw/v1/opendata/t187ap04_L` | 全上市當日重大訊息(含說明全文) |
| 主 | `www.tpex.org.tw/openapi/v1/mopsfin_t187ap04_O` | 全上櫃當日重大訊息(含說明全文) |
| 補 | `mopsov.twse.com.tw/mops/web/ajax_t05st01` | 單一公司最近數則(無說明全文) |

- 兩個 OpenAPI 都只是**當日快照**,漏跑一天就永久缺 → `mops-news.yml` 一天跑三次
  (14:00 / 18:00 / 23:00 TPE),盤後公告最多延遲幾小時就進檔。
- `--catchup` 對白名單個股逐檔打 MOPS 查詢頁,把 API 沒收到 / 那天沒跑到的補回來;
  週六晚班自動跑一次。手動:`python scripts/mops_news.py --catchup`
  或只補幾檔 `--codes 3149,2330`。
- 比對一律用**股票代號**,不用股名 — 舊的 Google Sheet 新聞是用股名對 code,
  遇到更名/簡稱不一致就整檔漏掉,這是原本「常錯過」的主因之一。
- `items` 只留白名單個股(否則 JSON 太大瀏覽器扛不動)、保留 180 天,45 天以上
  只留標題丟掉說明全文;`cbEvents` 不看白名單、永久保留。

### 8.3 資料補充 (2026-08-16)

`scripts/twsa_scraper.py` 原本只解析 info + priceRows,漏了 PDF 裡的兩張統計表
(GAS 版有)。已補 `_parse_stats_after()`:

| 欄位 | 內容 |
|---|---|
| `pdf.totalStats` (5 欄) | 合格投標筆數 / 合格投標數量(張) / 得標筆數 / 得標數量(張) / 得標總金額(仟元) |
| `pdf.legalStats` (6 欄) | 法人:合格投標筆數 / 數量 / 投標數量比率% / 得標筆數 / 得標數量 / 得標數量比率% |

scraper 每次都全量重跑,所以改完重跑一次就把 2026 年 58 筆全部補齊。
前端對缺這兩欄的舊資料會降級顯示(需求倍數顯示 `-`、法人足跡出提示)。

---

## 9. 追蹤清單系統 ([js/watchlist.js](../js/watchlist.js))

- 多清單管理 (建立 / 重新命名 / 刪除)
- 每股可加入多個清單
- ☆ 按鈕在主表第一欄 + 詳情面板標題
- 點 ☆ 開選單 (checkbox 勾選想加入的清單)
- 「預設」清單只在首次使用 / 從舊版遷移時建立,空清單會自動刪除
- 儲存於 `localStorage` (key=`cb_watchlist_v2`)
- 可匯入 CSV (從 CB 篩選結果)

---

## 10. 資料來源 + 標的池邏輯

### 10.1 前端三層載入 ([js/sheetsApi.js loadAll](../js/sheetsApi.js))

1. **靜態 JSON** (最優先): `data/all-data.json` (~14MB)
2. **統一 API** (次優先): GAS endpoint
3. **gviz** (fallback): 直接打 Google Sheets gviz API

### 10.2 `all-data.json` keys

```
cbDailyTrading       CB 自身 OHLCV
cbBondInstitutional  CB 自身三大法人
stockTrading         CB 對應股每日交易 (★ 白名單篩選)
cbInstitutional      CB 對應股三大法人 (★ 白名單篩選)
marginTrading        融資融券 (★ 白名單篩選)
cbDailyReport        CB 交易日報
fubonPrimary         富邦 CB 初級市場
yuantaPrimary        元大 CB 初級案件
stockNews            新聞
stockIndustry        台股公司主檔 (產業)
cbIssuance           CB 發行資訊
yuantaReport         元大選擇權 (basicInfo, 競拍, 流通餘額...)
stockStatus          新高 / 強勢 / 三線開花 / 量大強漲 `volsurge` (來源 glaciercapitaltw-tech.github.io/glacier, 月檔 t='vol'; CB 頁欄名「量價」, 2026-10-04 加入)
cbasCalendar         CBAS 日曆 (events, issuedInfo, plannedPrimary, yuantaCrosscheck)
_meta                pipeline 時間戳
```

### 10.3 「標的池」(白名單) 來源 ([parse_and_export.py:361-380](../scripts/parse_and_export.py#L361-L380))

白名單 = 以下兩個來源聯集：

1. **既有 CB-linked**: `stockTrading` / `cbInstitutional` / `marginTrading` 已存在的 stock_id (歷史累積,一旦有 CB 就永久追蹤)
2. **即將發 CB**: cbCode 前 4 碼,來自：
   - 富邦 CB 初級市場 sheet
   - 元大 CB 初級案件 sheet
   - 統一 CBAS 已發行 + 預計發行 xlsx (events + issuedInfo)

新 CB 公司公告董事會 → 出現在 3 個源 → 自動進白名單。

**前端個股清單再過濾 (dataProcessor.js mergeAllData)**:白名單只增不減,網頁顯示時另外剔除「沒有 CB」的個股——只保留 (1) 有 CB 流通 (CB 交易日報有,或 cbDailyTrading 最近 10 個交易日有成交) 或 (2) 有初級市場資訊 (富邦/元大/CBAS 預計發行) 者。CB 到期/下市約兩週後自動消失,又有成交或新案件會自動回來。`all-data.json` 本身不動;CB 日報的標題/分段列(如「櫃檯買賣」)因代號非 4 碼數字開頭而被 parseCBDailyReport 排除。

### 10.4 白名單歷史軌跡 (Google Sheet)

每天 pipeline 跑完 (Phase 4.8) 會把當日白名單聯集寫入這份 sheet:
- URL: https://docs.google.com/spreadsheets/d/1Ia3noTeXnZFl2N6D-z5itUlqyAYHkYAtLl-ESFUn7bc/
- worksheet: `Stock`
- 欄位: `日期 | 標的數 | 完整清單`(逗號分隔)
- 同日重跑會 update,新一天會 append
- SA 必須先被加為「編輯者」才能寫
  → `stocks-backup@cb-analysis-494501.iam.gserviceaccount.com`
- 失敗 log warning 但不擋主流程
- 實作: [scripts/lib/whitelist_log.py](../scripts/lib/whitelist_log.py)

### 10.5 額外資料

- `data/twsa.json` — 競拍資料 (`scripts/twsa_scraper.py`)
- `data/etf-holdings.json` — ETF 持股 (`scripts/parse_etf.py`)
- `data/vcp.json` — VCP 選股 (`scripts/vcp_scanner.py`)
- `data/mops_news.json` — MOPS 重大訊息 + CB 發行事件 (`scripts/mops_news.py`)
- Supabase — 公用追蹤清單 (`SUPABASE_URL` in config.js)

---

## 10.5 集保股權分散表 (大戶明細) pipeline

```
        GAS TdccShareholding.gs (每週五 20:00 TPE)      GitHub Actions tdcc-shareholding.yml
        runWeeklyTdccPlaceholder                        (每週六 09:10 TPE)
                │                                                │
                │ 檔名 = 執行**當天**日期 (= 當週週五)            │ 抓 opendata 1-5 CSV
                ▼                                                ▼
   Drive 股權分散表/TDCC_OD_1-5_YYYYMMDD.csv  ◀── SA 改名+覆蓋 ──┤ (fetch_tdcc.py --cloud)
                (空檔,0 bytes)                                   │
                                                                 ▼
                              build_shareholding.py --merge (現有 JSON 當歷史基底)
                                                                 ▼
data/shareholding.json ─commit─▶ 前端 sheetsApi.loadAll → dataProcessor §6c-3 → stock.holders
```

**為什麼要 GAS 先建空檔**:Service Account 沒有 Drive 儲存配額,**建新檔會 403**,
但對已存在、owner 是使用者的檔案 **可以覆蓋內容也可以改名** (實測
`capabilities: {canEdit:true, canRename:true}`) → 同 `CreatePlaceholders.gs` 的作法,
GAS 先建 0 bytes 空檔,SA 再覆蓋。空檔沒建成只是少一份 Drive 備份,
`--cloud` 會警告但照樣更新 JSON。

⚠️ **集保是週五深夜~週六清晨才發布當週那筆**:實測 2026-08-28(五) 20:44 抓到的
還是 08/21,隔天清晨才變 08/28 → 所以 GAS(建空檔) 排週五晚、GHA(抓內容) 排週六早。

⚠️ **空檔日期 vs 資料日期可能差一兩天**:GAS 用執行當天命名 (= 週五),但週五碰到
假日時集保會提前到當週最後一個交易日 (看過 20260709(四)、20260618(四))。
`fetch_tdcc._rename_stale_placeholder` 會在找不到同名檔時,把同一週 (±3 天) 的
**0 bytes 空殼改名**成正確日期再覆蓋 (有內容的舊檔不碰)。

**本機備援** (原本的做法,仍保留):Windows 工作排程 `TDCC-Shareholding-Weekly`
每週六 10:00 跑 `scripts/run_tdcc_weekly.bat` → `fetch_tdcc.py` 寫本機 Drive 同步資料夾
`Y:\我的雲端硬碟\Telegram Bot\股權分散表\` 並重建 JSON (同名檔已存在會跳過,不會打架)。
歷史回補快取 `scripts/cache/tdcc/{code}.json` 只在本機 (gitignore),
所以**全量重建一定要在本機跑**,雲端那班只會做增量。

- **存 Drive 只能走本機同步資料夾**:每週都是新檔名,而 Service Account 沒有儲存配額
  不能在「我的雲端硬碟」建新檔 (§13)。`--drive-api` 只有在 Drive 上已有同名檔時能覆蓋。
  Drive 資料夾 `股權分散表` = `133xYbjvZXpj7cFLMWIjzkRfYBnipe1VE`
- **資料日期是「上一個週五」**:集保 OpenData 每週更新,週五晚上跑抓到的是上週五那筆
- **持股分級**:1-15 級距、16 差異數調整 (通常 0)、17 合計 (總股東人數/總股數)。
  ⚠️ 但 TDCC **網頁版**沒有差異數調整那列時,合計會變成第 16 列 →
  `backfill_tdcc.parse_result` 一律**看分級名稱**判斷合計/差異數,不看序號
- **歷史只能逐檔逐週爬**:OpenData 只給最新一週,TDCC 網站保留約 51 週。
  `backfill_tdcc.py` 一次請求 = 一檔一週 (414 × 51 ≈ 2 萬次),結果寫
  `scripts/cache/tdcc/{code}.json`,**可中斷可續跑**;要加速就開多個視窗跑不同 `--codes`
- **SYNCHRONIZER_TOKEN 是一次性的**:每次 POST 的回應裡會帶新 token,要接著用;
  沿用舊 token 會回一張空表 (不是錯誤碼)
- **TDCC 憑證缺 Subject Key Identifier** → 同 TPEx,要 `verify=False`
- `data/shareholding.json` 雲端那班會自己 commit;本機全量重建後要自己 commit (414 檔 × 51 週 ≈ 0.6MB)

---

## 11. 後端 Pipeline / 腳本

### 11.1 主流程

| Script | 功能 |
|---|---|
| `scripts/fetch_stocks.py` | 每日抓 TWSE/TPEX raw CSV → Drive 備份 (6 來源 + CBAS xlsx) |
| `scripts/parse_and_export.py` | 主合併 pipeline (Phase 1-6),寫 `all-data.json` + Supabase |
| `scripts/lib/cb_alerts.py` | Phase 6 CB 快訊:掃 `cbDailyTrading` / `cbInstitutional`,挑出 ①CB 大量(量≥200張且≥3×20日均量) ②價漲量增(漲≥3%且量≥2×**5日**均量、≥100張) ③個股法人單日大買(**CB 對應個股**=代號前4碼,查 `cbInstitutional` 股數/1000 轉張,單一法人≥500張,且該股任一 CB 當日量≥100張),組一則獨立 Telegram 訊息。門檻是檔案頂端常數。送到專用 bot(`TG_CB_BOT_TOKEN`+`TG_CB_CHAT_ID`,兩個 secret),沒設就 fallback 用 pipeline 摘要那支 `TG_BOT_TOKEN`/`TG_CHAT_ID`。本機驗:`cd scripts && python -m lib.cb_alerts`(加 `--send` 真的送)。只在該輪有重解 CB 日交易時才觸發(margin-late 等 `--only-sources` 跑法會跳過) |
| `scripts/parse_etf.py` | ETF 持股 |
| `scripts/vcp_scanner.py` | VCP 選股 |
| `scripts/twsa_scraper.py` | 競拍資料 |
| `scripts/build_universe.py` | 全市場標的清單 |
| `scripts/mops_news.py` | MOPS 重大訊息 → `data/mops_news.json` (含 CB 發行事件抽取) |
| `scripts/import_cb_announcements.py` | 人工彙整的 `CB重大訊息彙整.xlsx` → cbEvents (補 2026-08 前的歷史) |
| `scripts/fetch_tdcc.py` | **每週五** 抓集保股權分散表 → Drive + 重建 `data/shareholding.json` |
| `scripts/build_shareholding.py` | 週 CSV + 歷史快取 → `data/shareholding.json` (只留網頁 414 檔) |

### 11.2 Backfill 工具

| Script | 用途 |
|---|---|
| `scripts/backfill_day.py` | 補抓特定股某日 (更新現有 cell,不新增 row) |
| `scripts/backfill_primary_market.py` | 補抓初級市場標的:沒列的整段 append;有列但「歷史幾乎全 0」的新進股(`forward_only_stocks`)自動就地 refill |
| `scripts/backfill_margin.py` | 融資融券歷史回填 |
| `scripts/backfill_source.py` | 補抓某天某來源 raw CSV |
| `scripts/backfill_tdcc.py` | 集保股權分散表歷史回補 (逐檔逐週查 TDCC 網站,可中斷續跑) |

### 11.3 GitHub Actions

| Workflow | 排程 |
|---|---|
| `fetch-stocks.yml` | 每日 18:23 TPE 抓 raw → Drive |
| `parse-and-export.yml` | 每日 18:47 TPE 合併 + 寫 all-data.json; **同一 run 內另跑 `build_sector_flow.py` 增量更新 data/sector_flow.json** (`continue-on-error`, 失敗不擋 all-data) |
| `sector-flow.yml` | **僅手動觸發** (`rebuild=true` 全量重建 sector_flow.json); 每日更新已併入 parse-and-export |
| `margin-late.yml` | 21:10 TPE 延遲抓融資融券 |
| `vcp-scan.yml` | 19:35 TPE VCP 選股 → data/vcp.json |
| `strength-scan.yml` | ~~19:40 TPE 強勢股 → data/strength.json~~ **已停用排程 (2026-08-14 封存)**, 只剩手動觸發 |
| `mops-news.yml` | 每日 14:00 / 18:00 / 23:00 TPE 抓重大訊息 → data/mops_news.json (週六晚班加逐檔補漏) |
| `tdcc-shareholding.yml` | **每週六 09:10 TPE** 集保股權分散表 → data/shareholding.json (增量 + 自動 commit) |
| `revenue-fetch.yml` | **每月 1~15 日 20:00 TPE** 個股月營收 + 單季 EPS → data/revenue.json + data/eps.json (TWSE OpenAPI 整批 + FinMind 回補,自動 commit) |
| `target-prices.yml` | **每日 12:30 / 20:30 TPE** 掃 Drive 券商報告 PDF 抽目標價 → data/target_prices.json (增量,自動 commit,見 3.1f) |
| `pages-rebuild.yml` | 手動觸發 Pages 重建 (空 commit) |

### 11.4 環境變數 (`scripts/.env`)

```
GOOGLE_CREDENTIALS={...JSON...}
DRIVE_FOLDERS={
  "STOCK_INST_TWSE": "...",
  "STOCK_INST_TPEX": "...",
  "STOCK_PRICE_TWSE": "...",
  "STOCK_PRICE_TPEX": "...",
  "CB_PRICE": "...",
  "CB_INST": "...",
  "MARGIN_TWSE": "...",
  "MARGIN_TPEX": "...",
  "CBAS_CALENDAR": "1qAauB30BsCZ2_dHMJ_3qlTfr5IhK0Q2s"
}
```

GitHub Actions 對應同名 Secret (改本機 .env 不會影響雲端,反之亦然)。

---

## 12. 本地開發

```powershell
# 啟動本地 server
.\dev.bat
# → 自動開瀏覽器到 http://localhost:8000
```

修改前端任何檔案後,瀏覽器按 `Ctrl+Shift+R` 強制清快取重整。

---

## 13. 重要設計決策 (踩過坑)

- **Service Account 無 Drive 儲存配額** → 可 update 既有檔,不能 create 新檔。CBAS xlsx 走「GAS 先建空殼 → SA 覆蓋」
- **TPEx SSL Subject Key Identifier 缺失** → 強制 `verify=False`
- **`scripts/.env` 多行 JSON dotenv 會截掉** → 手動 regex parse
- **TWSE 量太小那天會把 OHLC 標 `--`** → parser 視為 None,前端 fallback 用前一日 close 畫平頂蠟燭 (`buildOHLCVArray`)
- **CB 法人資料單位是「張」,不是「股」** → `renderCBTechInstChart` 不能除 1000
- **`timeseries_merge.py` 補抓日期會 append 到末尾** (非排序) → 前端 `parseTimeSeries` 回傳前 sort dates 修補
- **集保 TDCC 的 SYNCHRONIZER_TOKEN 一次性** → 每次 POST 都要換成回應裡的新 token,舊的回空表
- **集保網頁版 16/17 列數不固定** → 合計看分級名稱判斷,不能用序號
- **Chart.js v4「Canvas already in use」** → sub-charts 用 Map 管理,`_claimTechSubCanvas` helper 在 `new Chart()` 前 destroy 舊的

---

## 14. 產業族群 tab ([js/sectorView.js](../js/sectorView.js), [css/sector.css](../css/sector.css), 2026-10-03 新增, 10-04 改泡泡圖)

全台股 (1981 檔個股) 的產業分類 × 每日**成交金額 + 三大法人買賣超** → **看資金流向哪個族群**。左側選「全市場資金流向」或某條產業鏈。

### 14.1 兩種分類 (側欄兩區)
- **細分板塊** (10 大類 → 110 小分類, 互不重疊, 占比可加總): 資料 `data/industry_chain/sectors.json`
  (由 `scripts/import_sector_reference.py` 把使用者存在 `參考資料/tide/` 的 `latest.json` + `sector_groups.json` 轉成; **快照式, 不自動更新**;
  `參考資料/` 在 `.gitignore`, 不上傳, 只上傳轉出的 sectors.json (大類/板塊名/成員代號, 不含說明文字))。一檔在同一大類內屬多個小分類時, 角色取檔數最少者, 其餘放細分標籤。
- **上中下游產業鏈** (**14 條**, 一檔可屬多條): PCB／載板、半導體、散熱、網通、電源、自動化、AI 伺服器、記憶體、被動元件、面板／光電、車用／電動車、綠能／重電、低軌衛星／航太、化合物半導體。
  角色 (材料/設備/板廠…) 定義在 `data/industry_chain/taxonomy.json`; 歸屬 = `curated.json` (PCB 58 檔人工+網路查證, 優先) + `xq_mapping.json` (XQ 細分群組名 → 族群/角色)。
- 另有 **大產業 (25) / 細分族群 (762)** 來自 `data/industry_classification.json` (XQ 匯出; 一檔多群組, 不可加總), 只用在資金流向的輔助分類。
- 曾做過「每個大產業一條」的自動鏈, 2026-10-03 因與細分板塊重複而移除; 另有 8 條主題鏈曾被移除又於同日加回。

### 14.2 全市場資金流向 (預設畫面)
- **分類切換**: `細分板塊` / `上中下游產業鏈` (兩者都是 族群 → 小分類 → 個股 三層) / `族群×角色` (所有角色平鋪, 名稱「族群｜角色」, 同名族群加註 (板塊)/(產業鏈)) / `大產業` / `細分族群` (群組 → 個股兩層)。
- **泡泡圖 / 表格** 可切換 (右上)。
- **泡泡圖兩個版本** (`法人買賣超` / `成交金額`):
  | 版本 | X 軸 | Y 軸 | 顏色 |
  |---|---|---|---|
  | 法人買賣超 (預設) | 近 5 日三大法人累計買賣超 (億元) | 近 5 日日均 − 近 20 日日均買賣超 (億/天, 越上越偏買) | 買超紅 / 賣超綠 |
  | 成交金額 | 近 5 日均成交額 − 近 20 日均 (億/天) | 近 5 日累計漲跌 % | 漲紅 / 跌綠 |
  圓大小 = 近 20 日均成交額。軸為對稱對數 (symlog), 只畫 0 軸線不畫格線。滾輪縮放、**按住左鍵拖曳整張圖**、「重設視圖」。
  點泡泡往下一層 (麵包屑可回上層); 個股層下方有圖表 + 個股表 + 「只看有 CB」; 點個股泡泡選取、可跳 CB 詳情。
- **表格模式**: 欄位 檔數 / 今日成交 / **占大盤%** / **較20日均(pt)** / 5日均較20日均(pt) / 漲跌% / 5日累計% / 上漲家數% / 60 日占比走勢; **點欄位標題排序** (再點切換正反序)。
  點族群列 → 下方先出小分類列表 (可排序、選到反白), 再點小分類才列個股 (可排序)。
- **指標定義**: 占大盤% = 群組成交金額 ÷ 全市場成交金額; 較20日均(pt) = 今日占大盤% − 前 20 日平均占大盤% (百分點);
  法人買賣超金額 = 三大法人合計買賣超股數 × 當日收盤價 (未拆外資/投信/自營)。
- 紅漲綠跌 / 紅買綠賣。畫面上不顯示資料廠商名稱。

### 14.3 產業鏈頁 (側欄點某條鏈)
組織圖 (族群 → 角色 → 個股卡片, 依今日成交排序) + 下方成員表; 點角色 → 成員表只顯示該角色 (再點取消); 右側個股摘要可跳 CB 詳情; 「只看有 CB」依網站 stockMap 判斷。
- **個股卡狀態標示 (2026-10-04)**: 卡片「代號 名稱 漲跌%」下方顯示 `新-N` / `強-N` / `三-N` / `量-N` (新高/強勢/三線開花/量大強漲, N=連續上榜天數; 顏色同 CB 頁徽章, 量=紫)。
  **全市場上榜都標, 不限有 CB**: app.js 保留 `rawStockStatus` (all-data.json 的 stockStatus 全市場資料), 經 `opts.statusFlags(code)` 傳給 sectorView。
  CB 頁的徽章/欄位只掛在 stockMap (有 CB) 個股上。

### 14.4 資料與每日更新
```
Drive 上市/上櫃每日成交明細 CSV (STOCK_PRICE_TWSE/TPEX) + 三大法人 T86 (STOCK_INST_TWSE/TPEX), Service Account
  │ parse-and-export.yml 18:47 TPE → scripts/build_sector_flow.py
  │   增量: 讀既有 sector_flow.json, 只抓比最後一日新的交易日附加, 保留 120 日
  │   分類 (群組集合) 變了 / 舊檔缺 net/stk 欄位 / --rebuild → 自動全量重建
  ▼
data/sector_flow.json  ──commit──▶ GH Pages
  dates, market_amt, groups[kind,id,name,n,amt,share,pct,up,net] (kind = main|group|cluster|role, 各 120 日),
  sdates + stk{code: [成交億[20], 漲跌%[20], 法人淨買超億[20]]}  (個股近 20 日, 泡泡圖個股層用)
```
- 前端載入 `sector_flow.json` + `industry_chain.json` (taxonomy + 每檔 memberships) + `industry_classification.json` (XQ 群組/成員)。
- 假日/抓取失敗的空殼 CSV 用列數門檻擋掉 (TWSE ≥800, TPEx ≥500); 法人檔缺 (未發布) 該日淨買超記 0 並印警告。
- 檔案約 3.7MB / 978 群組, gzip 後約 1.1MB; 每個交易日會重寫。repo 目前約 112MB (真正的大戶是 20MB 單行 all-data.json)。若要瘦身: 拿掉 `share`/`up` 欄位, 或降低 `--days`。

### 14.5 更新產業分類 (**分類是固定快照, 不會自動更新**)
1. 有 XQ 的本機: `python scripts/export_xq_industry.py` → `data/industry_classification.json` (唯讀 `C:\SysJust\XQLite\SvrData\SymbolCache\SymbolCache.db`, 不連網)
2. 更新細分板塊: 重新下載參考檔放進 `參考資料/tide/` → `python scripts/import_sector_reference.py`
3. `python scripts/build_industry_chain.py` → `data/industry_chain.json`
4. `python scripts/build_sector_flow.py --rebuild` (走 Drive API, 需 scripts/.env 憑證) → 120 日歷史用新分類重算, **更新前後曲線可能不連續**
5. `git pull --rebase` 後 commit 分類相關檔 (industry_classification.json / industry_chain.json / industry_chain/* / sector_flow.json) 再 push
- 新上市櫃股 Drive 有價量但舊分類沒有 → 每日計算會略過, 直到重新匯出。
- ⚠️ repo 是**公開**的, `industry_classification.json` 含 XQ 的分類/成員 (使用者已於 2026-10-03 決定 commit)。

### 14.6 設計決策 / 踩坑
- 重繪會整個換掉 innerHTML → 先記住可捲動容器位置, 畫完還原; 「捲到詳情」只在點列時 (`st.jump`) 才做, 否則排序一點畫面就往下跳。
- 泡泡圖拖曳時每次 mousemove 都會重畫並重建 handler → 拖曳狀態 (`bdrag`) 必須放在 `drawBubble` 之外, 否則只會動一下。
- 縱軸刻度由上往下 y 遞增, 間距判斷要用 `y - lastPy >= 22` (寫反會只剩第一個標籤)。
- 「族群×角色」平鋪板塊+產業鏈角色, 族群名稱相同時 (「半導體」) 於 `loadData` 加註 (板塊)/(產業鏈), 避免重名。
- 指標是成交金額與法人買賣超金額, 不含融資融券等其他籌碼。

### 14b. 產業族群 v2 tab ([js/sectorV2View.js](../js/sectorV2View.js), 2026-10-07 本機實作, 2026-12-04 上線)
獨立分頁「產業族群 v2」(`#sv2?...`), 原「產業族群」保留。詳細規格/統計口徑/驗收見 [docs/SECTOR_V2.md](SECTOR_V2.md)。
- 資料 `data/sector_v2/`: `taxonomy.json` (分類, Google Sheet「CB對應個股產業分類」→ `scripts/build_sector_v2.py --fetch`) + `market.json` (近 61 交易日行情, Drive CSV → `scripts/build_sector_v2_market.py`)。
- **行情每日自動更新** (2026-12-04 起): `build_sector_v2_market.py` 併入 `parse-and-export.yml` (sector flow 之後, `continue-on-error`), 跟 all-data 同一個 commit。
- **分類只手動更新**: 低頻, 使用者通知時才在本機跑 `build_sector_v2.py --fetch` → `build_sector_v2_market.py` → commit。頁面不再標「版本較舊」(原本行情日比分類版本晚 14 天就警告)。
- 分頁名稱帶日期 (`分類總表_20261005`…), `--fetch` 會自動取 Sheet 內同前綴日期最新那張; 在 Sheet 新增日期分頁即生效, 缺欄則中止不發布。
- 踩坑: 10/07 實作後一直只在本機 (未 commit、無排程), 行情停在 10/06 兩個月沒人發現。

---

## 15. 首頁載入效能 (2026-10-04)

- **附加資料並行載入**:[js/sheetsApi.js](../js/sheetsApi.js) `loadAll` 的 twsa / mops_news / stock_capital / shareholding / company_reports 改 `Promise.all`(原本串行 await),各自失敗不影響主流程。
- **localStorage 整包快取已停用**:all-data 序列化約 20MB,遠超 localStorage 約 5MB 上限,寫入必定失敗卻白花主執行緒。`saveToStorage` 現在只清掉舊 key `cb_data_cache`。使用者自選清單 `cb_watchlist_v2` 是獨立 key,**不可動**。
- **一般新聞 (Sheet stockNews) 拆檔、開詳情才載入**:
  - pipeline:[scripts/parse_and_export.py](../scripts/parse_and_export.py) Phase 5 把 stockNews 另存 `data/stock_news.json`(格式同原本的 rows),並從 all-data.json 排除;本輪沒抓到新聞(如 `--only-sources`)時不覆寫舊檔。`parse-and-export.yml`、`margin-late.yml` 的 `git add` 都要含 `data/stock_news.json`(workflow 是明列檔名,漏了就不會 commit)。
  - 前端:`DataProcessor.attachSheetNews`(可重複呼叫,保留 MOPS 重訊、依日期混排);app.js `renderDetailNews` 開詳情才 `SheetsAPI.fetchStockNews()`(失敗退回 Google Sheet);`silentRefresh` 重建 stockMap 後用 `reattachSheetNews` 重新套用。仍相容舊格式(all-data 內含 stockNews 時直接用)。
  - MOPS 重訊 (`mops_news.json`) 不變,仍在首頁載入(`capitalRaise` 也靠它)。
- **實測(線上,gzip)**:首頁 all-data 6.0MB → 4.18MB;首頁不再請求 stock_news.json,開詳情才載入 2.0MB。
- **評估過、暫不做**:五個時間序列矩陣(stockTrading/cbInstitutional/marginTrading/cbDailyTrading/cbBondInstitutional,約 14MB 序列化,占 70%)改成「首頁 lite 版 ~130 天 + 完整歷史按需載入」。構想:pipeline 另產 `all-data-lite.json`,all-data.json 維持完整(它是 GHA 增量資料庫,且 CB 快訊/持股體檢/券商標的等腳本都讀它)。需先用 node 對 lite/full 各跑 `mergeAllData` 逐檔比對列表欄位;補載完整歷史要避免洗掉 stockMap 選取狀態;競拍報告 (auctionView) 用完整 `stock.ohlcv`。
- **相依提醒**:`scripts/web_stock_list.js`(券商進出標的清單)直接用 node 載入 dataProcessor.js 跑 `mergeAllData`,改 dataProcessor 後要跑 `gen_broker_targets.py` 確認標的數仍一致(目前 188+174=362)。

## 16. 資訊整合系統 ([info.html](../info.html), 2026-12-02 新增)

獨立的第二個平台 (全台股 1,550 檔分類個股,不限 CB 標的)。兩邊用左上角標題切換:
`index.html`「可轉債分析平台 ▾」選單 ⇄ `info.html`「資訊整合系統 ▾」選單。
規格來源: `藏鋒資訊整合系統_建置規格與清單.md` (版面/配色依參考站截圖: navy 標題列、米色底、金色強調、襯線字 Noto Serif TC)。

### 16.1 前端 (純 JS,無框架、無 Chart.js)
| 檔案 | 內容 |
|---|---|
| `css/info.css` | 全部樣式 |
| `js/info/core.js` | 資料載入 (月分片 → 每檔平行陣列 `D.S[code]`)、狀態、自選清單 (localStorage `is_watchlists_v1`)、搜尋、modal、可排序表格 |
| `js/info/metrics.js` | 所有指標: N 日漲跌、法人買賣超(億)、力道變化、連買賣天數、子產業聚合、領先期數、集保大戶標籤、個股融資維持率、財報指標 (單季=累計相減) |
| `js/info/charts.js` | SVG 面積走勢 (大盤卡)、canvas 組合圖 (柱+線、雙軸、tooltip) |
| `js/info/kline.js` | K 線: 日/週/月K、MA、均量、價格/百分比/基準100、趨勢線/水平線/測量/磁鐵、比較 (最多 5 檔)、滾輪縮放、右軸滾輪調 K 棒高度;畫線存 localStorage `is_lines_<code>` |
| `js/info/stock.js` | 個股頁彈窗: 資金心理 (量價/法人/大戶/融資/新聞)、基本資訊 (營收/利潤率/費用率/EPS/ROE/現金流/盈餘品質/資本支出/資產負債/負債比)、企業價值 (法說 PDF、重訊) |
| `js/info/page*.js` | 六頁: 自選清單 / 指標篩選 / 大盤觀測 / 產業觀測 / 產業動態+個股動態 (pageFlow 共用) |

- **所有指標都在前端即時算** → 日期 ◀ ▶ 可回看歷史;回看超過已載入範圍會自動多載一個月。
- 預設載入最近 3 個月分片;個股頁 / 技術面選股會載到 14 個月 (首次較慢,之後瀏覽器快取舊月份)。
- ⚠ 載入更多月份後 `D.rebuild` 必須把 `IS.state.i` 依日期重新對回 (曾經跳到一年前的日期)。
- 已驗證與參考站一致: 產業觀測領先期數/四期漲跌、產業動態法人 5 日排行、聯發科 力道「由賣轉買 5 日買 6.3 億/20 日賣 22.8 億」、融資維持率 191%/再跌 32%、大戶「400 張連續 9 週減持」、MMTH 17.6% (原站 17.7%)、S5TH 286/499 (原站 289/502)、當日漲幅>3% 543 檔 (原站 538)。

### 16.2 資料 (`data/info/`,全部由 pipeline 產生,本身就是增量資料庫)
| 檔案 | 產生 | 內容 |
|---|---|---|
| `industry.json` | `build_info_industry.py` | Google Sheet「產業範圍」+「成分股」(公開 CSV 匯出) → 13+1 主產業 / 120 子產業 / 1,550 檔 |
| `hist/px_YYYYMM.json` `hist/ch_YYYYMM.json` `hist/index.json` | `build_info_hist.py` | Drive 每日 CSV → 月分片: 價量 [開高低收,量(張),金額(萬)];籌碼 [外資,投信,自營(張),資買,資賣,現償,資餘,券餘];另存 `agg` (Σ融資餘額×收盤) 給大盤融資維持率。2025-01 起,~2MB/月 |
| `market.json` | `build_info_market.py` | 加權/櫃買指數 (TWSE MI_5MINS_HIST / TPEx indexInfo/inx)、上市/上櫃融資金額 (MI_MARGN MS / TPEx margin/balance「融資金(仟元)」)、MMTH |
| `margin_cost.json` | 同上 | 個股融資維持率 (逐日重播平均成本 + 校正到官方融資金額,融資成數 60%),近 70 日 |
| `us.json` `us_members.json` | `build_info_us.py` | DIA/SPY/QQQ/SOXX + 指數 + 期貨 + 5 分 K;S5TH/NDTH/費半/MMTH(聯集) 寬度。Yahoo chart/spark API;成分股: 英文 Wiki S&P500、**德文 Wiki NASDAQ-100** (英文版已移除成分表;nasdaq.com API 擋自動化不要用)、英文 Wiki PHLX |
| `holders.json` | `build_info_holders.py` | 集保 400/1000 張比例、股東人數、總張數 (60 週)。全市場只有 2026-08-21 起的週檔,更早只有 CB 標的 444 檔 |
| `fundamentals.json` `revenue.json` | `build_info_fundamentals.py` | MOPS 彙總報表 t163sb04/05/20 (2021 起累計值,仟元) + t21sc03 月營收 (2023 起) |
| `company.json` `profile.json` | `build_info_company.py` | 重訊 (TWSE/TPEx OpenAPI,每檔最新 8 則)、法說會 (MOPS t100sb02_1,PDF 在 mopsov /nas/STR/)、上市櫃日 |

### 16.3 每日自動更新 ([.github/workflows/info-system.yml](../.github/workflows/info-system.yml))
| 台灣時間 | mode | 做什麼 |
|---|---|---|
| GAS cbCloudTick:main 鏈最後一棒 (sync-board-watchlist 之後) | close | 產業分類 + 價量/法人分片 + 大盤 + 重訊;每月 1~15 日加月營收 |
| GAS cbCloudTick:接在 margin-late 之後 | margin | 分片補融資 + 大盤/個股融資維持率 + 美股盤前報價 |
| 週二~六 06:40 | us | 美股收盤、寬度 |
| 週六 10:20 | weekly | 集保 (TDCC 週五深夜發布)、法說會清單、財報補洞 |
| 每日 20:30 | fin | 財報 (只在公布期: 3/15~4/5、5 月、8 月、11 月) |
只 commit `data/info/`,push 前 `pull --rebase` (main 每天有 all-data 等在推)。手動: workflow_dispatch `mode=all`。

### 16.4 踩坑 / 限制
- **mopsov.twse.com.tw 的 SSL**: 部分後端只支援舊 cipher,Python/OpenSSL 3 預設會 `SSLV3_ALERT_HANDSHAKE_FAILURE` (實測預設 0/6 成功) → `ctx.set_ciphers("DEFAULT:@SECLEVEL=1")` + `OP_LEGACY_SERVER_CONNECT` (6/6)。fundamentals / company 兩支都已加。
- MOPS 彙總報表一次 15 秒~3 分鐘 (timeout 400s),單程序、間隔 5 秒;漏抓的季/月例行執行自動補洞 (過申報期的季寫本機快取 `scripts/cache/info/mops/`)。
- 彙總報表**沒有資本支出、合約負債** → `scripts/build_info_capex.py` 走 FinMind 逐檔 (`PropertyAndPlantAndEquipment`、`Current/NoncurrentContractLiabilities`,年初累計口徑與 MOPS 一致) → `data/info/capex.json`,匿名額度 ~300 次/時,每次輪替抓最舊的;全市場 XBRL zip 下載只有 ~30KB/s 不可行。台積電等少數公司 FinMind 沒有合約負債欄位 → 顯示「—」。
- **加權融資維持率要含 ETF**: Drive 的 `MI_MARGN_STOCK` 只有個股 → 另抓 TWSE `MI_MARGN selectType=0099P` (ETF 融資餘額) + `MI_INDEX type=0099P` (ETF 收盤) 加進分子,修正後 12/01 = 172.9%、11/30 = 168.1%,與參考站完全一致 (櫃買 167.8% 也一致)。
- **全市場擔保維持率（官方）** = 證交所「臺股儀表板」(2026-09-23 上線) API `twse.com.tw/rwd/zh/marginTrading/BFIJ3U_TREND?response=json&days=60&date=YYYYMMDD` 的 `keepRate` (上市+上櫃、融資+融券整戶),一次最多 60 個交易日、資料自 2026-08-03 起;`build_info_market.py fetch_keep_rate()` 往回分段抓 → market.json `keep`。12/01 184.81%、11/30 178.33%,與參考站一致。
- **MMTH 定義** (對齊參考站 加權 16.2/17.7、櫃買 13.0/15.2): 當天有成交 + 上市滿 200 個交易日 + 200 日均線＝視窗內「有成交日」收盤平均。舊版要求連續 200 日都有收盤 → 冷門上櫃股被排除,櫃買低估約 2 個百分點。
- **法人金額用股數**: 參考站「法人當日 -6,350 萬」= -22,164 股 × 2865;ch 分片的外資/投信/自營改存「股數/1000」(小數 3 位) 才對得上 (`build_info_hist.py --redo-all` 重建)。個股頁不到 1 億改顯示「萬」。
- **月營收補洞要看兩個市場**: 舊版只補「整月缺」,上市或上櫃其中一邊 SSL 失敗的月份 (~860~1,000 家) 不會重抓 → 個股營收出現空月;現在 < 1,500 家就重抓,且合併不覆蓋。
- TPEx 融資總額列名是「融資金(仟元)」;TPEx 公司基本資料 OpenAPI 是英文欄位 (`DateOfListing`)。
- Drive 有 2 天上市融資檔是壞的 (20260319 回 2017 資料、20260512 空檔),那兩天融資顯示「—」。
- **與參考站實機比對 (Chrome, 2026-12-02) 確認的定義**:
  - 營運槓桿 = 營業毛利 ÷ 營業利益 (以 % 顯示;6683 50.8%/30.4% → 167%)
  - 大戶標籤: 實心「400 張大戶⬇/⬆」= 本週比例變動 ≥ 1 個百分點;外框「連續 N 週減持/增持」= N ≥ 3 (晶豪科、鈺創、愛普與參考站一致)
  - 子產業當日漲跌: 個股先四捨五入到 0.01% 再平均;N 日漲跌不四捨五入 (各自最貼近,仍可能有 ±0.01% 差)
  - 法人金額、力道、連買、融資餘額/追繳、集保表格、產業明細 8 格: 抽查全部相同
- 仍待確認: 條件組之間用 OR、📌=釘選置頂、上櫃也比加權指數、「三盤」(推定: 收盤站上前 3 日最高且量>均量 ▲ / 跌破前 3 日最低 ▼)、盈餘品質=營業現金流÷淨利。
- 個股頁版型 (css/info2.css `.sk-*`): 米色抬頭、主分頁膠囊、子分頁=錨點 (同頁堆疊、捲動自動標示)、區塊 navy 標題列放控制項、財報表格期間為欄 (最新一欄淺藍底)。
- 全市場個股新聞: `scripts/build_info_news.py` 讀 Yahoo 股市公開 RSS (`tw.stock.yahoo.com/rss?s=<代號>`),只留提到該股的則數 → `data/info/news.json`。
- 集保歷史: `backfill_tdcc.py` 逐檔回補 (網站保留 ~51 週) → `build_info_holders.py --tdcc-cache` 併入。
- **第二輪介面對齊 (2026-12-02, 同 1920 寬視窗實測)**: 頁首 62px/品牌 29px/選單 18px、內容寬 1654px;大盤卡片點開「可縮放大圖」(`C.zoom`: 近 20/60/120 天/全部、滾輪縮放、拖曳、最新值氣泡),小圖只提示「點一下看大圖（可縮放）」;「說明」改成貼按鈕的小框 (定義/計算公式/來源);子產業彈窗「選擇指標」2×2 分組框 + 全選/恢復預設,表格灰表頭、斑馬列、⇅,籌碼表跟基本面同順序 (營收由小到大),拿掉橘底;K 線「大盤族群比較」改成彈窗 (個股 vs 同子產業成員、族群平均＝含本檔所有成員累積報酬平均、所屬市場指數),「比較」改成小框 (輸入代號加入、◉ 顯示/隱藏、× 移除,加入後刻度自動換百分比,清單跨個股共用 `is_kline_cmp`);紅 K 實心、價格不加千分位、成交量獨立刻度;法人/大戶趨勢圖可滾輪縮放 + 復原。
- **美股寬度 (對齊參考站說明)**: MMTH 母體＝Nasdaq Trader 公布的全美上市清單 (`nasdaqlisted.txt`+`otherlisted.txt`,要用 curl 類 UA,瀏覽器 UA 會 406) 中證券名稱寫明 Common Stock/Shares、非 ETF/測試代號、收盤 > 2 美元、上市滿 200 個交易日 (~3,570 檔);費半分母固定 30。實測 11/30 40.8% (參考站 42.4%)、12/01 40.6% (參考站盤中 41.0%)。指數卡主數字＝指數 (^DJI…),分時取指數 5 分線、x 軸＝正規盤 (台灣時間冬令 22:30～05:00),下列 ETF、期貨。
- 參考站「測試介面｜探針卡」的族群比較多列了尖點 (8021),使用者 Sheet 把尖點放在 PCB 設備與耗材 → 以 Sheet 為準,族群平均因此不同 (-1.6% vs -4.5%)。
- 參考站子產業彈窗「當季」仍顯示 2026Q2 (資料未更新),本站已有 2026Q3。
- **自選清單改版 (2026-12-03, 對照參考站 + 介紹影片)** ([js/info/pageWatchlist.js](../js/info/pageWatchlist.js)): 三段表頭 股價 | 漲跌幅 (當日/5/10/20 日切換,個股・子產業・大盤) | 觀測項目 (「＋ 觀測項目」4 組:營收 年/月增率、法人 天數/近 1・5・20 日/外資・投信・自營 5 日、大戶 400/1000 週增減・趨勢・持股比例、融資餘額/融資 5 日增減 (張,增加綠)/融券餘額/券資比;預設 天數 + 400/1000 週增減,新勾的接在最後)。左半固定、觀測項目可橫捲。點格子: 漲跌幅 → 子產業走勢比較 (`IS.openGroupCompare(code,{span,idx:'taiex',title:'sub'})`,一律加權);觀測項目 → 個股頁對應區塊 (`IS.openStock(code,{tab,grp,sec})`);子產業 → 產業觀測展開並捲到該組;★ → 從這張清單移除。月營收成長率先四捨五入到 0.1% 再顯示兩位 (同參考站 +127.00%);大戶趨勢 ≥ 3 週才顯示「連續 N 週增持/減持」。抽查 3661/3443/2454/3105/3491 全部數字與參考站相同。
- ☆ 小選單 `IS.WL.pop` (產業觀測成員列、個股頁、指標篩選): 「加入自選清單」勾選要放進哪幾張 + 新增清單。產業觀測成員第一列加「全選」(比較圖勾整組)。
- 已知差異: 參考站自選清單/走勢比較的子產業用「含跨類股」的擴充名單 (例 衛星零組件 11 家,含華通、新復興、同欣電、環德),產業觀測頁才是 7 家;本站分類一檔只歸一個子產業 → 子產業漲跌與參考站自選清單可能不同 (太空經濟 20 日 +12.24% vs +11.98%)。
- **最新資訊 (2026-12-03 新增)** ([js/info/pageLatest.js](../js/info/pageLatest.js) ← `scripts/build_info_latest.py` → `data/info/latest.json`,close/margin/us 三班都跑): 範圍＝頁首日期往前 5 個交易日。
  - 政策專區: 白宮 (news/releases/fact-sheets/briefings-statements/articles feed;Releases/Articles→新聞稿、Fact Sheets→重點說明、Briefings & Statements→聲明,Presidential Actions 不收)、IEA (無 RSS:解析 /news、/reports 列表卡片 + sitemap-other 的 /commentaries/ 讀原文取標題日期;只有日期,記 08:00)、BIS (press/cbspeeches/wppubls/FSI/reshub/bisbull RSS → 新聞稿/央行演講/研究/分析)。
  - 重大新聞: Seeking Alpha (feed.xml + market_currents.xml;category 有代號且非 ETF/基金/配息 → 個股)、工商時報 (rss_web/livenews/ 7 個分類,同標題去重)、科技新報 (technews.tw/feed)。台股標題比對資訊整合系統分類公司名 (最長優先、常用詞公司名要同時有代號、燿→耀 等異體字) → 相關股票 + 主產業,有對到＝個股。
  - 英文標題用 Google 翻譯公開端點 (`translate.googleapis.com … client=gtx`),偶爾 500 → 退後重試,失敗留給下次;翻好的存檔不重翻。RSS 只給最新幾十則,靠每天三班累積,保留 21 天。
  - 與參考站差異: IEA 參考站同期 10 則 (含有時間戳的頁面更新,來源不明),本站約 2 則;白宮/BIS 則數相近。
- **跟進參考站 12/03～12/14 更新 (2026-12-14)**:
  - 產業觀測 ([js/info/pageIndustry.js](../js/info/pageIndustry.js)) 標題列「相對強弱｜資金流向」一鍵切換 (`IS._ind.view`)。資金流向: 子產業＝成分股三大法人買賣超加總 (億),「買賣天數」排序/漏斗 (連買/連賣),點表頭期間或格子切換所看期間 (藍底);大盤列＝產業分類內全部個股加總 (1,550 檔;參考站 1,586 檔,當日 +315.04 完全相同、5~20 日差 2~5 億)。展開: 期間法人買賣超摘要 (買超/賣超企業合計＝各家先四捨五入到萬再加、產業淨買超) + 企業法人動向表 (買賣比例＝佔同組買超或賣超合計、股份買賣超比＝期間法人淨買賣股數 ÷ (股本 ÷ 面額 10 元)、連續天數、400/1,000 張大戶持股比與近 4 週 5 點小柱圖)。力旺 3529 12/14 全部欄位與參考站相同。
  - 相對強弱: 領先期數相同時依各期 (子產業−大盤) 平均排序;子產業只有一家時公司只跟大盤比;比較圖按鈕顯示已勾數 + ✕ 清除;排序/篩選/換主產業後捲回表格頂;在產業觀測頁搜尋股票 → 展開所屬子產業並標出那一列 (`IS.go('industry',{sub,focus,mark})`)。
  - 比較圖改用共用 [js/info/trend.js](../js/info/trend.js) (`IS.trendDraw`,右側標籤可點關線);「產生影片」`IS.trendVideo`: 滾動區間/從起點累積、起點 最早 (往前 140 交易日)/目前/指定、每日 1/0.5/0.25 秒,1920×1080 canvas + MediaRecorder (Chrome 出 mp4,不支援出 webm),播放影片大視窗 + 下載。按下前先 `D.ensureFor` 載完月份 (載入較早月份會讓日期索引位移)。
  - 個股頁: 法人「億｜張」切換、摘要卡列外資/投信、趨勢圖下多外資/投信兩張;新區塊「條件符合紀錄」(`IS.scrCheck` 共用指標篩選的 evalCond,基本面略過,近 60 交易日,預設前 3 組,點列換日期)。外資金額與參考站偶有 ±0.02 億 (外資自營商歸類/四捨五入)。
  - 量價圖: 價量分隔線可拖拉 (`cfg.pr` 記在 is_kline_cfg)、右側「置中」(只重置價格縮放)、全螢幕鈕移到工具列且高度隨視窗。
  - 其他: 每頁日期列右邊「資料更新：MM/DD HH:MM」(market.json `_meta.generatedAt`);自選清單拖拉排序 (排序鍵 order);指標篩選「我的條件」可收合。
  - 參考站「個股頁同子產業清單」(12-01) 找不到入口,未做。
- 未做: 盤中分時/即時觸線通知、會員雲端同步 (自選/條件/畫線存瀏覽器 localStorage)。

## 修改本檔的時機

加新功能 / 改變現有功能行為時,**順手** 更新對應段落。檔案位置:
`docs/FEATURES.md`

## 券商進出(上市 + 上櫃 當日分點買賣)

- **一鍵執行**:雙擊專案根目錄 `券商進出.exe`(啟動時自動 git 同步 data/ 並重產標的清單;原始碼 `scripts/broker_daily_launcher.py`,用 PyInstaller 打包;exe 只是啟動器,實際呼叫 scripts/ 內的 Python,所以 exe 必須留在專案根目錄)。
- **資料日期**:16:10 前或假日執行 → 自動取上一個交易日。
- **標的**:= 網頁個股清單(約 365 檔)。`scripts/gen_broker_targets.py` 呼叫 `scripts/web_stock_list.js`(node 載入前端 dataProcessor.js 跑 mergeAllData,結果與網頁一致,含「無 CB 剔除」),市場別取 `scripts/cache/universe/` 最新快照,輸出 `scripts/cache/broker_targets.json`;上市 `broker_scan_twse.py` 與上櫃 console 腳本都讀這份。node 不可用時退回 `cbIssuance` 並印警告。exe 每次啟動都會重產。
- **上市** `scripts/broker_scan_twse.py`:bsr.twse.com.tw,Playwright Chromium + ddddocr 破 5 碼驗證碼。純 requests 會被回空白頁(疑似指紋檢查),一定要用瀏覽器。CSV 內 `股票代碼` 必須與查詢代號一致,否則視為站方 session 卡住(會回傳別檔舊資料),換全新 context 重抓。失敗檔自動第二輪補跑。
- **上櫃** `scripts/broker_scan_tpex_auto.py`:TPEx 用 Cloudflare Turnstile。Playwright 直接啟動的瀏覽器會「驗證失敗」;改成用 subprocess 正常啟動 chrome.exe(帶 `--remote-debugging-port`,獨立 profile),等驗證自己過,再 `connect_over_cdp` 注入 `broker_scan_tpex_console.js`。會跳出 Chrome 視窗,執行中請勿操作。回應含兩張表,券商明細是欄位含「券商」的那張。
- **輸出**:`Y:\我的雲端硬碟\Telegram Bot\上市券商進出\BrokerBS_TWSE_YYYYMMDD.csv`、`上櫃券商進出\BrokerBS_TPEX_YYYYMMDD.csv`;欄位 date,stock_code,broker_code,broker_name,price,buy_shares,sell_shares。上市有失敗檔時另存 `_failed.json`。
- **自動更新網頁**:兩邊抓完後 exe 最後一步呼叫 `scripts/publish_broker_daily.py`:build_broker_daily → fetch + `merge --ff-only` origin/main(不用 stash/rebase,撞到本機未提交檔會乾淨中止)→ 只 commit/push `data/broker_daily/`(被搶先推最多重試 3 次)。所以雙擊 exe 跑完網頁就更新,不需手動。
- **踩坑**:上櫃走 VPN/國外 IP 時 Cloudflare 驗證易失敗,關 VPN 或用台灣節點再試;短時間大量測試 TWSE 會被擋;1589、6806、3591 這類代號兩邊都查無資料(下市/更名/無成交),屬正常。
