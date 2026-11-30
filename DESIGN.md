---
name: 球場籃球租借與揪團
description: 政大周邊 10 個籃球場：掃碼借還球、找人揪團、替團隊保留球（手機優先、戶外使用）
colors:
  basketball-orange: "oklch(0.56 0.17 45)"
  on-orange: "oklch(0.99 0 0)"
  court-white: "oklch(1 0 0)"
  ink: "oklch(0.17 0.01 50)"
  muted-ink: "oklch(0.48 0.01 50)"
  chalk: "oklch(0.97 0 0)"
  line: "oklch(0.9 0.005 50)"
  input-line: "oklch(0.82 0.01 50)"
  status-green: "oklch(0.52 0.13 152)"
  status-green-soft: "oklch(0.95 0.04 152)"
  status-yellow: "oklch(0.8 0.15 85)"
  status-yellow-ink: "oklch(0.38 0.08 70)"
  status-yellow-soft: "oklch(0.96 0.05 90)"
  status-red: "oklch(0.55 0.2 27)"
  status-red-soft: "oklch(0.95 0.03 27)"
  destructive: "oklch(0.577 0.245 27.325)"
  destructive-ink: "oklch(0.48 0.2 27)"
typography:
  headline:
    fontFamily: "system-ui, -apple-system, \"PingFang TC\", \"Noto Sans TC\", \"Microsoft JhengHei\", sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  title:
    fontFamily: "system-ui, -apple-system, \"PingFang TC\", \"Noto Sans TC\", sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: "system-ui, -apple-system, \"PingFang TC\", \"Noto Sans TC\", sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "system-ui, -apple-system, \"PingFang TC\", \"Noto Sans TC\", sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.4
  numeral:
    fontFamily: "system-ui, -apple-system, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    fontFeature: "\"tnum\""
rounded:
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "14px"
  pill: "9999px"
spacing:
  gutter: "16px"
  stack-tight: "8px"
  stack: "12px"
  section: "24px"
  page-bottom: "64px"
components:
  button-primary:
    backgroundColor: "{colors.basketball-orange}"
    textColor: "{colors.on-orange}"
    rounded: "{rounded.lg}"
    height: "44px"
    padding: "0 16px"
  button-outline:
    backgroundColor: "{colors.court-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    height: "44px"
  button-destructive:
    backgroundColor: "{colors.status-red-soft}"
    textColor: "{colors.destructive-ink}"
    rounded: "{rounded.lg}"
    height: "44px"
  input:
    backgroundColor: "{colors.court-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    height: "44px"
    padding: "0 12px"
  card:
    backgroundColor: "{colors.court-white}"
    rounded: "{rounded.xl}"
    padding: "16px"
  status-badge-full:
    backgroundColor: "{colors.status-green-soft}"
    textColor: "{colors.status-green}"
    rounded: "{rounded.md}"
    padding: "2px 8px"
  court-marker:
    backgroundColor: "{colors.status-green}"
    textColor: "{colors.on-orange}"
    rounded: "{rounded.pill}"
    size: "44px"
---

# Design System: 球場籃球租借與揪團

## Overview

**Creative North Star: "場邊公告板"**

這套介面像球場邊的告示板：白底、黑字、大數字，一眼看得到「這裡還有幾顆球」「還差幾人成團」「幾點前要還」。使用者人在球場、單手拿手機、戶外強光、注意力在場上，所以介面是 **Operate** 模式：清楚、好掃讀、好按，優先於視覺表現。品牌只活在幾個精準的細節裡：籃球橘只用來指出「下一步」，狀態色永遠搭配數字，文案用球友口吻但一定說清楚原因與下一步。

密度偏低、留白偏多：每個畫面只有一個主要動作，次要資訊退到灰字或折到下方。視覺是平面的，用細邊框與淡色底區隔層次；只有浮在地圖上的東西才有陰影。

**Key Characteristics:**
- 籃球橘＝下一步（主要按鈕、選取中、焦點框），其他地方不用
- 數字是主角：可借球數、人數、點數、信用分數都用 tabular 數字與較大字級
- 狀態色（綠／黃／紅）一律搭配數字或文字，不只靠顏色
- 44px 以上的點擊範圍、手機 375px 可完整操作
- 拒絕與錯誤一律說出原因與怎麼做（「本次不計點（近 3 小時沒有在這裡借還球…）」）
- 模擬功能（付款、Email）在畫面上明白標示「模擬」

## Colors

白底黑字的高對比基調，加上一個籃球橘與一組球數狀態色。

### Primary
- **籃球橘 Basketball Orange** (oklch(0.56 0.17 45))：主要按鈕、選取中的選項（邊框＋淡橘底）、焦點框、「差 1 人成團」這類需要行動的提示、通知未讀數。白字在其上 ≥ 4.5:1。

### Neutral
- **球場白 Court White** (oklch(1 0 0))：頁面與卡片底色。
- **墨黑 Ink** (oklch(0.17 0.01 50))：主要文字、選取中的篩選 chip 底色、地圖選取中的標記框。
- **次要墨 Muted Ink** (oklch(0.48 0.01 50))：次要文字。比 shadcn 預設深一階，因為戶外強光。
- **粉筆灰 Chalk** (oklch(0.97 0 0))：淡色底區塊（提示框、停用底）。
- **場線 Line** (oklch(0.9 0.005 50))：邊框與分隔線；輸入框邊框用較深的 **Input Line** (oklch(0.82 0.01 50))。

### Status（可借球數與狀態）
- **綠 Status Green** (oklch(0.52 0.13 152))／**淡綠** (oklch(0.95 0.04 152))：可借 3 顆以上、已成團／額滿徽章、成功訊息。
- **黃 Status Yellow** (oklch(0.8 0.15 85))＋**黃墨** (oklch(0.38 0.08 70))／**淡黃** (oklch(0.96 0.05 90))：剩 1–2 顆、人多、連線不穩提示。黃底上的字一律用黃墨。
- **紅 Status Red** (oklch(0.55 0.2 27))／**淡紅** (oklch(0.95 0.03 27))：沒球、滿場。
- **Destructive** (oklch(0.577 0.245 27.325)) 與 **Destructive Ink** (oklch(0.48 0.2 27))：危險動作與錯誤。淡紅底上的紅字一律用 Destructive Ink（≥ 4.5:1）。

### 情境色（只用在特定區塊）
- **天藍**（Tailwind sky-50／sky-950）：只給「保留球」卡片。
- **琥珀**（Tailwind amber-50／amber-950）：降雨提示、退出確認等「提醒一下」的框。

### Named Rules
**The 橘色＝下一步 Rule.** 籃球橘只用在使用者下一個該按的東西與選取狀態；不拿來裝飾標題、背景或插圖。

**The 顏色不單獨說話 Rule.** 綠／黃／紅一律搭配數字或文字（「可借 6」「人多」「沒球」），色盲與強光下也讀得懂。

## Typography

**Body Font:** 系統字型（system-ui → PingFang TC → Noto Sans TC → 微軟正黑體）
**Mono Font:** ui-monospace（只用在代碼類資訊，例如 Kiosk 6 碼代碼）

**Character:** 不下載網路字型：demo 現場網路不穩也能立即顯示，中文本來就用系統字型。用字重與字級做層次，不用裝飾字。

### Hierarchy
- **Headline**（600, 1.5rem, 1.3）：頁面 h1（揪團時間、球場名稱、「通知」）。
- **Title**（600, 1.125rem, 1.4）：區塊 h2（保留球、成員、點數紀錄…）；全站統一這個大小。
- **Body**（400, 15px, 1.6）：內文與說明。輸入框用 16px，避免 iOS 聚焦時放大。
- **Label**（500, 0.875rem）：表單欄位標籤、徽章、次要資訊。
- **Numeral**（600, 1.5rem 起, tabular-nums）：球數、人數、點數、信用分數；用 `.tabular` 對齊。

### Named Rules
**The 數字比字大 Rule.** 同一行裡，數字（5 / 6 人、120 點）比它的單位與說明大一級、粗一級。

## Layout

- 單欄、手機優先：內容寬度上限 `max-w-3xl`（768px），左右 16px gutter，底部留 64px。
- 頁面是由上而下的區塊堆疊，區塊間距 24–32px，區塊內 8–12px。
- 揪團詳情的順序：狀態與人數 → 保留球 → 依身分的操作 → 請求加入 → 推薦 → 備註 → 成員名單。
- 地圖首頁例外：全高地圖＋底部抽屜（避開 iPhone home indicator：`env(safe-area-inset-bottom)`）。
- Kiosk 是獨立的全螢幕版面（1280×800），不含頂部列。
- 寬度 ≥ 640px 時，卡片清單與選項可改為 2–4 欄；手機上一律單欄或 2 欄。

## Elevation & Depth

平面為主：卡片與區塊用 1px 場線邊框或粉筆灰底區隔，靜止時沒有陰影。只有浮在地圖上的元素有陰影，用來表示「它在地圖之上」。

### Shadow Vocabulary
- **地圖標記**（`box-shadow: 0 2px 6px oklch(0 0 0 / 0.3)`）：球場數字圓點；選取時加深為 `0 4px 12px oklch(0 0 0 / 0.35)`。
- **地圖標籤**（`box-shadow: 0 1px 3px oklch(0 0 0 / 0.2)`）：A1–A10 小標籤。
- **推薦球場列**（`box-shadow: 0 1px 2px oklch(0 0 0 / 0.08)`）：抽屜裡可點的推薦列。

### Named Rules
**The 浮層才有陰影 Rule.** 頁面上的卡片不加陰影；陰影只給地圖上的標記、標籤與抽屜。

## Shapes

- 基準圓角 10px（`--radius: 0.625rem`）：按鈕、輸入框、選項卡。
- 大容器 14px（`rounded-xl`）：區塊卡片、清單外框、提示框。
- 徽章與小標籤 6–8px；篩選 chip 與地圖標記用全圓。
- 邊框一律 1px 場線；選取狀態改邊框色（籃球橘）並加淡橘底，不加粗邊、不加單側色條。

## Components

### Buttons
結實、好按、不花俏。
- **Shape:** 圓角 10px，高度 44px（`lg` 48px），左右 16px。
- **Primary:** 籃球橘底白字；每個區塊最多一顆。
- **Outline:** 白底、場線邊框、墨黑字；次要動作（退出、多收 1 人）。
- **Ghost:** 透明底；頂部列、編輯、全部標為已讀。
- **Destructive:** 淡紅底＋Destructive Ink 字；只用在確認後才執行的危險動作（確定退出、確定取消揪團）。
- **States:** focus 用 3px 籃球橘 ring；按下時下移 1px；送出中改顯示「…中」文字並停用；停用 50% 不透明並說明原因（例：「你的信用分數 70，未達 80」）。

### Chips（篩選與選項）
- **篩選 chip:** 全圓、44px 高、邊框；選取中墨黑底白字（aria-pressed）。
- **選項卡（radio 外包 label）:** 圓角 10px 邊框，選取中籃球橘邊框＋淡橘底；radio 本身 sr-only，整張卡是點擊目標。用於時長、人潮等級、付款方式、球況。

### Cards / Containers
- **區塊卡片:** 圓角 14px、1px 場線邊框、白底、16px 內距（人數與操作）。
- **情境卡:** 保留球用天藍底；降雨與確認用琥珀底；成功用淡綠；錯誤用淡紅＋Destructive Ink。
- **清單:** 可點或主要的清單（成員、通知、推薦）用圓角外框＋分隔線；紀錄型清單（點數紀錄、借用紀錄、優惠券）用平面分隔線，標題下加一條場線。

### Inputs / Fields
- **Style:** 白底、Input Line 邊框、圓角 10px、44px 高、16px 字。
- **Focus:** 邊框轉籃球橘＋3px 淡橘 ring。
- **Error:** 紅框（aria-invalid）＋欄位下方紅字說明（aria-describedby）；送出失敗時焦點移到第一個錯誤欄位。

### 狀態徽章
- 圓角 6–8px、14px 字：招募中（淡橘底）、已成團／額滿（淡綠底）、進行中（墨黑底白字）、已取消／已結束（灰）。

### 訊息（FormMessage）
- 成功：淡綠底＋勾勾圖示，`role="status"`；錯誤：淡紅底＋Destructive Ink＋驚嘆號圖示，`role="alert"`。
- 顯示在觸發它的按鈕附近（保留球、請求加入、多收 1 人的結果都留在各自區塊）。

### Navigation（頂部列）
- 56px 高、sticky、白底 95% 不透明＋模糊；左側籃球 logo＋「球場籃球」，右側：揪團、輸入代碼、通知鈴鐺（未讀數橘色圓點）、借用中（淡橘外框 pill）、我的。
- 窄螢幕依序收起：暱稱只留圖示、logo 文字收起（有「借用中」時 400px 以下收起）。

### 地圖球場標記（Signature）
- 44px 全圓，白色 3px 外框，中間是可借球數（粗體 18px、tabular）；底色依可借數綠／黃／紅；人多時右上角加「擠」小標；下方 A1–A10 標籤。選取時放大 1.2 倍、外框改墨黑。

### Kiosk 畫面
- 1280×800 全螢幕：左側大 QR＋6 碼代碼（mono、字距加寬），右側 2×3 置物櫃格位圖；開格時顯示「第 N 格已開啟」10 秒。

## Do's and Don'ts

### Do:
- **Do** 讓每個畫面只有一個籃球橘的主要按鈕。
- **Do** 數字用 `.tabular` 並比單位大一級。
- **Do** 每個停用狀態、拒絕與錯誤都寫出原因與下一步。
- **Do** 點擊範圍 ≥ 44px；選項用整張卡當點擊目標。
- **Do** 長文字用 `wrap-anywhere`（不是 `break-words`），避免沒有空白的長字串撐破手機版面。
- **Do** 輪詢失敗時顯示 StaleNotice（「連線不穩，…可能不是最新的，會自動重試」），保留最後一次資料。

### Don't:
- **Don't** 在頁面卡片上加陰影（陰影只給地圖浮層）。
- **Don't** 只用顏色表達狀態。
- **Don't** 用單側色條、漸層文字、玻璃模糊當裝飾。
- **Don't** 下載網路字型。
- **Don't** 把模擬功能（付款、Email）寫得像真的。
- **Don't** 用天藍表達保留球以外的意思。
