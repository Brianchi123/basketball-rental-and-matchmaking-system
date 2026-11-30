# 球場籃球租借與揪團系統 — 系統規格書（spec.md）

> 本文件是給 Claude Code 生成系統用的唯一規格來源（single source of truth）。
> 專案性質：系統分析課期末專案 prototype，**不正式上線**。所有需要花錢的部分（硬體、金流商家帳號、付費 API）一律以**模擬**取代。
> 來源：`draft.md`（專案企劃書草案，1126 更新）＋小組討論後的決策。若本文件與 `draft.md` 衝突，以本文件為準。

---

## 0. 給 Claude Code 的開發守則

1. **依第 12 節的 Phase 順序開發**，每個 Phase 結束時：`npm run build`、`npm run lint`、`npm test` 全部通過，並可手動操作該 Phase 的功能。
2. 所有可調整的業務數字（費率、分數、時間窗）集中在 `src/config/rules.ts`，**不可寫死在各處**。
3. 所有「現在時間」一律透過 `src/lib/clock.ts` 的 `now()` 取得，**禁止直接呼叫 `new Date()` / `Date.now()` 做業務判斷**（為了測試與 demo 的時間快轉）。
4. 業務邏輯寫在 `src/server/services/*`（純函式或接受 `prisma` 參數），頁面與 API 只做輸入驗證與呼叫 service，方便單元測試。
5. 介面語言：繁體中文；時區：`Asia/Taipei`；金額單位：新台幣整數元。
6. 手機優先（mobile-first）RWD；寬度 375px 必須可完整操作。
7. 每個 Phase 完成時更新 `README.md` 的啟動方式與 demo 帳號。

### 0.1 開發工具使用時機

本專案已安裝以下工具（專案層級：`.claude/skills/`、`.claude/agents/`、`.mcp.json`）：

| 工具 | 類型 | 規則 |
|---|---|---|
| **Context7** | MCP | 撰寫或修改使用 Next.js 15、Prisma、react-leaflet／Leaflet、shadcn/ui、SWR、zod、Vitest、Playwright 等套件 API 的程式前，**先用 Context7 查該套件目前版本的文件**，不要憑記憶使用可能過時的 API |
| **Playwright MCP** | MCP | 每個 Phase 完成時，啟動 dev server，用 Playwright MCP 實際操作該 Phase 的功能（手機 viewport 390×844；Kiosk 頁 1280×800）並截圖確認；發現問題先修正再回報完成 |
| **impeccable** | Skill（`/impeccable`） | 介面設計與審查，時機見下表 |
| `/code-review` | 內建 | 每個 Phase 結束時檢查本 Phase 的變更 |
| `/security-review` | 內建 | Phase 2（帳號）與 Phase 4（Kiosk token、付款）完成後各執行一次 |

**各 Phase 的工具檢查點：**

| 時機 | 要做的事 |
|---|---|
| Phase 0 結束 | `/impeccable init`：依本 spec 產生 `PRODUCT.md`（產品對象：一般民眾＋政大學生；主要情境：在球場用手機操作）。介面屬 **Operate** 模式：清楚、好掃讀、手機好按，優先於視覺表現 |
| Phase 3 地圖首頁完成 | `/impeccable critique 地圖首頁與球場卡片`、`/impeccable adapt 地圖首頁`（375px 手機寬） |
| Phase 4 Kiosk 與借還頁完成 | `/impeccable critique Kiosk 畫面`、`/impeccable critique 掃碼借球到付款流程` |
| Phase 6–8 主要頁面完成 | `/impeccable critique 揪團列表與詳情`；確認風格與前面頁面一致 |
| 第一批頁面定型後 | `/impeccable document`：產生 `DESIGN.md`，之後頁面沿用同一套設計 |
| Phase 10 打磨 | `/impeccable harden`（錯誤、空狀態、長文字溢出）、`/impeccable polish`（最後修飾）、`/impeccable audit`（無障礙、效能、RWD） |

審查類指令（critique／audit）的結果先列出問題清單，P0／P1 等級的問題在進入下一個 Phase 前修正，P2／P3 可記錄到 Phase 10 再處理。

---

## 1. 專案概述

### 1.1 問題
- 臨時想打球卻沒帶球，回去拿很麻煩。
- 揪團靠 LINE／IG，訊息容易被洗掉，看不出誰確定會來。
- 公用球缺乏「球在誰手上、何時要還」的追蹤，容易遺失或損壞。

### 1.2 目標
1. 到場用手機掃描**智慧置物櫃螢幕上的動態 QR Code** 就能借還球。
2. 想打球但人不夠的人，能依時間、地點、程度找到隊友並揪團。
3. 揪團成團後可替團隊**保留一顆球**（本專案主要特點）。
4. 管理者清楚掌握每顆球的狀態與借用紀錄，處理遺失與損壞。

### 1.3 範圍定義（1126 更新）
- **目標使用者（TA）**：一般民眾＋政大學生。
- **場地**：政大周邊 **10 個籃球場**（以編號 `C01`～`C10` 代表），每個場地有一座智慧置物櫃（借球點），各自有球的庫存。
- **球種**：**只有籃球**（系統中不存在「球種」欄位）。

### 1.4 本學期做／不做

| 項目 | 本專案實作 | 不做（未來發展） |
|---|---|---|
| 借還方式 | 手機掃描置物櫃螢幕的動態 QR Code；**置物櫃以網頁「Kiosk 模擬畫面」呈現** | 實體智慧置物櫃、電子鎖、RFID 辨識球 |
| 平台 | 手機優先的響應式網頁 | 原生 App、App 上架 |
| 通知 | 站內通知中心；email 走可替換的 adapter，開發環境只印到 console／Mailpit | 手機推播、真實寄信服務 |
| 場地 | 政大周邊 10 個籃球場（座標為示意資料） | 校內其他場地、外部付費場館、其他球種 |
| 金流 | **模擬付款頁**（選 LinePay／悠遊卡 → 付款成功／失敗） | 真實金流串接、押金預授權 |
| 地圖 | Leaflet + OpenStreetMap（免費、免金鑰） | Google Maps（需綁信用卡） |
| 人潮 | 使用者到場回報 | Google 熱門時段（無公開 API） |

---

## 2. 使用者角色

| 角色 | 說明 | 主要權限 |
|---|---|---|
| 訪客 | 未登入 | 瀏覽地圖、各球場剩餘球數與人潮、揪團列表（唯讀） |
| 一般會員 | 任意 email 註冊 | 借還球（一般費率）、揪團、人潮回報、集點兌換 |
| 政大會員 | 一般會員＋完成 `@nccu.edu.tw` 驗證 | 同上，借球**半價**；顯示「政大」標記 |
| 管理者 | 種子資料建立（體育室／系學會） | 後台：球況、借用紀錄、損壞判定、信用調整、時間快轉 |
| Kiosk（置物櫃） | 非人類角色，以 `kioskKey` 驗證 | 顯示動態 QR、顯示開格／取球狀態 |

隱私：揪團與公開頁面**只顯示暱稱**（與政大標記），不顯示 email、學號、真實姓名。

---

## 3. 技術架構

| 部分 | 選用 | 說明 |
|---|---|---|
| 框架 | **Next.js 15（App Router）＋ TypeScript** | 前後端同一專案；Server Actions＋Route Handlers |
| UI | Tailwind CSS ＋ shadcn/ui ＋ lucide-react | 手機優先 |
| 資料庫 | **SQLite ＋ Prisma ORM** | 本機零設定；要部署時把 provider 改為 `postgresql`（Neon／Supabase 免費方案）即可 |
| 認證 | 自行實作：bcrypt 雜湊密碼 ＋ DB `Session` 表 ＋ HTTP-only cookie | 需支援政大 email 驗證碼流程，自行實作最單純 |
| 地圖 | `leaflet` ＋ `react-leaflet` ＋ OpenStreetMap 圖磚 | 需顯示 OSM attribution；元件以 `dynamic(..., { ssr: false })` 載入 |
| QR 產生 | `qrcode` | Kiosk 畫面產生 QR |
| QR 掃描 | **手機原生相機**掃描 → 開啟 QR 內的網址 | 不需網頁內掃碼，避開 HTTPS／鏡頭權限問題；另提供「手動輸入代碼」備案 |
| 即時更新 | SWR `refreshInterval: 5000` 輪詢 | 剩餘球數、揪團人數、Kiosk 狀態數秒內更新 |
| 表單驗證 | `zod` | 前後端共用 schema |
| 排程 | `runScheduledTasks(now)` 冪等函式（見 §9） | 不依賴外部 cron |
| Email | `EmailAdapter` 介面：`ConsoleEmailAdapter`（預設）／`SmtpEmailAdapter`（可選，接 Mailpit 或 Gmail） | 由環境變數 `EMAIL_ADAPTER` 切換 |
| 天氣（加分） | `WeatherProvider` 介面：`MockWeatherProvider`（預設）／`CwaWeatherProvider`（中央氣象署，需免費金鑰） | `CWA_API_KEY` 未設定時自動用 mock |
| 測試 | Vitest（unit／integration）＋ Playwright（E2E） | |
| 執行環境 | Node.js 20+ | |

### 3.1 目錄結構（建議）
```
prisma/
  schema.prisma
  seed.ts
src/
  app/                  # 頁面與 route handlers
    (public)/ (auth)/ (member)/ admin/ kiosk/ k/[token]/ api/
  components/
  config/rules.ts       # 所有業務參數
  lib/clock.ts  lib/auth.ts  lib/prisma.ts  lib/email/  lib/weather/
  server/services/      # borrow, pricing, credit, group, reservation, crowd, points, notification, kiosk, scheduler
tests/
  unit/  integration/  e2e/
```

### 3.2 環境變數（`.env.example`）
```
DATABASE_URL="file:./dev.db"
BASE_URL="http://localhost:3000"     # demo 時改成筆電區網 IP，例如 http://192.168.0.10:3000
SESSION_SECRET="change-me"
EMAIL_ADAPTER="console"              # console | smtp
SMTP_HOST="localhost"  SMTP_PORT="1025"
CWA_API_KEY=""                       # 留空則使用 mock 天氣
ENABLE_DEV_TOOLS="true"              # 時間快轉、手動執行排程
```

---

## 4. 業務規則（`src/config/rules.ts`）

所有數字皆為預設值，集中定義、可調整。

### 4.1 借球與計費
| 參數 | 值 | 說明 |
|---|---|---|
| `MAX_ACTIVE_BORROWS` | 1 | 每人同時最多借 1 顆 |
| `BILLING_UNIT_MIN` | 30 | 每 30 分鐘為一個計費單位，未滿一單位以一單位計，最少 1 單位 |
| `RATE_GENERAL` | 20 | 一般會員每單位 NT$20 |
| `RATE_NCCU` | 10 | 政大會員每單位 NT$10（半價） |
| `MAX_BORROW_MIN` | 180 | 借用上限 3 小時，超過即為「逾期」（仍持續計費） |
| `PROBLEM_REPORT_GRACE_MIN` | 5 | 借出後 5 分鐘內回報「球有問題」可免費取消並換球 |
| `LOST_AFTER_OVERDUE_HOURS` | 24 | 逾期超過 24 小時未還 → 判定遺失 |
| `LOST_COMPENSATION` | 500 | 遺失賠償（模擬收費） |
| 借還地點 | 同一場地 | 必須在借出的場地歸還（跨場歸還列為未來發展） |

費用計算：`fee = max(1, ceil(借用分鐘 / 30)) × 費率 − 折價券`，最低為 0。

### 4.2 揪團
| 參數 | 值 | 說明 |
|---|---|---|
| `GROUP_MIN_PLAYERS` / `MAX` | 2 / 20 | 「成團人數」與「人數上限」的範圍，皆含發起人；需 成團人數 ≤ 人數上限 |
| 程度選項 | `CASUAL` 隨便打、`BEGINNER` 新手、`INTERMEDIATE` 中等、`ADVANCED` 強度高 | |
| `WAITLIST_MAX` | 10 | 額滿後可「場邊報隊」的人數（系統內部稱候補 `WAITLISTED`） |
| `GROUP_EXTRA_MAX` | 5 | 發起後每團最多再多收 5 人（「多收 1 人」與「讓他加入」合併計算），且總人數上限仍不超過 20 |
| `RECOMMEND_WINDOW_HOURS` | 2 | 額滿時推薦「開始時間相差 2 小時內」的其他揪團 |
| `RECOMMEND_MAX` | 3 | 額滿時最多推薦 3 個其他揪團 |
| `JOIN_REQUEST_NOTE_MAX` | 50 | 「請求加入」附言字數上限（Phase 8） |
| `LATE_WITHDRAW_HOURS` | 2 | 開打前 2 小時內退出記為「臨時退出」，**只顯示在個人頁的次數上，不扣信用分** |
| `GROUP_AUTO_CLOSE_AFTER_MIN` | 120 | 開打 2 小時後自動結束 |

### 4.3 保留球
| 參數 | 值 | 說明 |
|---|---|---|
| `RESERVE_OPEN_BEFORE_MIN` | 15 | 開打前 15 分鐘起可保留 |
| `RESERVE_HOLD_AFTER_MIN` | 15 | 保留至開打後 15 分鐘（合計約 30 分鐘） |
| `RESERVE_MIN_CREDIT` | 80 | 信用分數 ≥ 80 才可替團隊保留球 |

### 4.4 信用分數（只用於「球具」相關行為：逾期、不還、損壞）
| 參數 | 值 | 說明 |
|---|---|---|
| `CREDIT_INITIAL` / `CREDIT_MAX` | 100 / 100 | |
| `CREDIT_ON_TIME_RETURN` | +2 | 準時且無損壞歸還 |
| `CREDIT_OVERDUE_PER_UNIT` | −5 | 逾期每滿／未滿 30 分鐘扣 5 分 |
| `CREDIT_OVERDUE_CAP` | −30 | 單次借用逾期扣分上限 |
| `CREDIT_LOST` | −40 | 判定遺失 |
| `CREDIT_DAMAGE_MINOR` | −10 | 管理者判定：人為輕微損壞 |
| `CREDIT_DAMAGE_SEVERE` | −30 | 管理者判定：人為嚴重損壞（無法再使用），另收 `DAMAGE_COMPENSATION` = 300 |
| `CREDIT_WARNING_BELOW` | 80 | 60–79：「警示」，不可保留球，可正常借球 |
| `CREDIT_SUSPEND_BELOW` | 60 | < 60：「停權」，不可借球（仍可揪團、回報人潮） |
| `SUSPEND_AUTO_RESTORE_DAYS` | 14 | 停權滿 14 天且**無欠款**時，自動恢復為 60 分 |

其他規則：
- 有未付款項（借用費、賠償）時一律**不可借球**。
- 「正常耗損」由管理者判定，不扣分。
- 管理者可手動調整分數，須填寫原因並寫入 `CreditEvent`。

### 4.5 點數與優惠券（與信用分數分開）
| 行為 | 點數 | 限制 |
|---|---|---|
| 人潮回報（符合資格） | +5 | 同一場地 60 分鐘內 1 次；每日最多 3 次計點 |
| 準時歸還 | +3 | |
| 完成政大驗證 | +20 | 一次性 |

人潮回報**計點資格**（任一成立即可；不成立仍可回報，但不給點）：
1. 該使用者在 3 小時內於該場地有借還紀錄；或
2. 瀏覽器定位在該球場 300 公尺內（定位失敗或拒絕授權則視為不成立）。

| 兌換項目 | 點數 | 效果 | 有效期 |
|---|---|---|---|
| NT$10 折價券 | 50 | 結帳折抵 10 元 | 30 天 |
| 免費 30 分鐘券 | 100 | 折抵一個計費單位（依會員費率） | 30 天 |

每次結帳最多使用 1 張優惠券。

---

## 5. 功能需求與驗收條件

格式：`FR-x.y` 為需求，**AC** 為驗收條件（測試依據）。

### 5.1 帳號（FR-1）
- **FR-1.1 註冊**：email＋密碼（≥ 8 碼）＋暱稱（2–20 字，唯一）。
  - AC：重複 email／暱稱會顯示錯誤；密碼以 bcrypt 儲存。
- **FR-1.2 登入／登出**：session cookie 有效 7 天。
- **FR-1.3 政大驗證**：會員在個人頁輸入 `xxx@nccu.edu.tw` → 系統產生 6 位數驗證碼（10 分鐘有效、最多錯 5 次）並透過 EmailAdapter 寄出 → 輸入正確後 `isNccuVerified = true`，獲得 20 點。
  - AC：非 `@nccu.edu.tw` 網域會被拒絕；同一政大信箱只能綁定一個帳號；過期或錯誤次數超過上限需重新申請。
  - 開發模式（`ENABLE_DEV_TOOLS`）下，驗證碼同時顯示在 console，方便 demo。
- **FR-1.4 個人頁**：暱稱、政大標記、信用分數與等級、點數、優惠券、借用紀錄、欠款、揪團紀錄、臨時退出次數。

### 5.2 球場地圖與即時資訊（FR-2）
- **FR-2.1 地圖首頁**：中央為政大周邊地圖，10 個球場標記；標記顏色依「可借球數」：綠（≥3）、黃（1–2）、紅（0）。
- **FR-2.2 球場卡片**：點選標記顯示底部抽屜（bottom sheet）：場地名稱、**可借球數／總球數**、最新人潮等級與回報時間、進行中與即將開始（2 小時內）的揪團數、「看揪團」「發起揪團」「回報人潮」按鈕。
- **FR-2.3 列表模式**：可切換為列表，依距離（有定位時）或編號排序。
- **FR-2.4 即時更新**：每 5 秒更新可借球數與人潮。
  - AC：另一個使用者借出一顆球後，5 秒內地圖上的數字減 1。
- **FR-2.5 推薦其他球場**：當球場人潮為「擁擠／滿場」或可借球數為 0 時，卡片顯示「附近推薦」：依距離列出最近 3 個人潮 ≤「普通」且可借球數 > 0 的球場。

**可借球數定義**：`該球場狀態為 AVAILABLE 的球數 − 該球場有效保留數（ACTIVE Reservation）`，最低為 0。

### 5.3 智慧置物櫃 Kiosk 與動態 QR（FR-3）
- **FR-3.1 Kiosk 畫面** `/kiosk/[courtCode]?key=<kioskKey>`：在電腦上全螢幕顯示，模擬置物櫃螢幕。內容：場地名稱、可借球數、**動態 QR Code**、倒數秒數、狀態訊息區。
- **FR-3.2 動態 Token**：每 30 秒產生新 token（隨機 32 bytes，base64url），有效 60 秒，**單次使用**；QR 內容為 `${BASE_URL}/k/${token}`。
  - AC：過期或已使用的 token 開啟時顯示「QR Code 已失效，請重新掃描」；使用後 Kiosk 立即換新 QR。
- **FR-3.3 手機掃碼**：使用者以手機相機掃 QR → 開啟 `/k/[token]` → 未登入則先登入，登入後回到此頁（token 仍需在有效期內，否則請重掃）。
- **FR-3.4 動作判斷**：
  1. 使用者在**此場地**有借用中的球 → 進入「還球」流程。
  2. 使用者在**其他場地**有借用中的球 → 顯示「請至 Cxx 歸還」。
  3. 使用者所屬揪團在此場地有有效保留 → 「領取保留球」流程。
  4. 否則 → 「借球」流程。
- **FR-3.5 Kiosk 狀態回饋**：手機確認動作後，Kiosk 畫面（輪詢）顯示「第 N 格已開啟，請取球／請放入球」，10 秒後回到 QR 畫面。
- **FR-3.6 手動代碼備案**：Kiosk 同時顯示 6 碼短代碼（與 token 綁定），手機可在 `/scan` 頁輸入代碼。

### 5.4 借球（FR-4）
- **FR-4.1 借球前檢查**（依序，失敗顯示原因）：已登入 → 無借用中的球 → 無欠款 → 信用分數 ≥ 60 → 該場地可借球數 > 0（領保留球除外）。
- **FR-4.2 確認頁**：顯示費率（一般 20／政大 10 元每 30 分鐘）、借用上限 3 小時、預計到期時間、需在本場地歸還。按「確認借球」→ 系統指派一顆 AVAILABLE 的球（記錄球編號與格號）→ 建立 `Borrow(ACTIVE)` → 球狀態改為 `BORROWED`。
- **FR-4.3 借用中頁面**：球編號、已借時間、目前累計費用、到期倒數；**借出 5 分鐘內**顯示「這顆球有問題」按鈕。
- **FR-4.4 回報球有問題**：填寫問題（漏氣／破損／其他＋描述）→ 本次借用以 `CANCELLED_PROBLEM` 結束、費用 0 → 該球狀態改為 `PENDING_INSPECTION` 並建立 `DamageReport(source=PRE_BORROW)` → 系統詢問是否改借另一顆。
  - AC：回報者不被扣分；系統把「上一位借用者」記錄在 DamageReport，供管理者判定。

### 5.5 還球與付款（FR-5）
- **FR-5.1 還球**：掃 Kiosk → 選擇球況「正常」或「有損壞（必填描述）」→ Kiosk 顯示開格 → `Borrow` 記錄 `returnedAt`。
  - 正常：球改回 `AVAILABLE`。
  - 有損壞：球改為 `PENDING_INSPECTION`，建立 `DamageReport(source=RETURN)`。
- **FR-5.2 計費**：依 §4.1 計算；若逾期，同時依 §4.4 扣信用分數（上限 −30）。準時且回報正常 → +2 信用分、+3 點。
- **FR-5.3 模擬付款頁** `/pay/[paymentId]`：顯示明細（借用時間、單位數、費率、折價券、應付金額）→ 選擇付款方式（LinePay／悠遊卡，純 UI）→ 選擇優惠券（可不選）→ 兩個按鈕：「模擬付款成功」「模擬付款失敗」。
  - 成功：`Payment(PAID)`，優惠券標記已使用。
  - 失敗：`Payment(FAILED)`，金額列入欠款，可從個人頁重新付款。
  - AC：應付 0 元時跳過付款頁，直接完成。
- **FR-5.4 欠款**：個人頁顯示所有未付款項（借用費、遺失賠償、損壞賠償），可逐筆付款。

### 5.6 逾期與遺失（FR-6，排程處理）
- **FR-6.1 逾期**：超過到期時間仍未還 → `Borrow.isOverdue = true`，通知借用者（逾期當下＋每 30 分鐘一次，最多 3 次）。
- **FR-6.2 遺失**：逾期超過 24 小時 → `Borrow(LOST)`、球改為 `LOST`、信用 −40、建立 NT$500 賠償欠款、通知借用者與管理者。
- **FR-6.3 遺失後尋回**：管理者可把球標回 `AVAILABLE` 並選擇是否退還賠償（模擬）與回補分數。

### 5.7 揪團（FR-7）
> 1130 更新：「目標人數」拆成「成團人數」與「人數上限」；滿團候補改稱「場邊報隊」，並加入推薦其他揪團、發起人多收 1 人、請求加入（Phase 8）。

- **FR-7.1 發起揪團**：欄位：球場（C01–C10）、開始時間（需為未來時間，最遠 14 天）、預計時長（1／1.5／2／3 小時）、**成團人數**（含自己，2–20，到這個人數就算成團）、**人數上限**（含自己，成團人數～20，到這個人數就額滿；預設等於成團人數）、程度、備註（≤ 200 字）、「希望保留球」勾選框。
  - 例：想打 3v3、4 人就先開打 → 成團人數 4、人數上限 6。
  - 勾選框旁必須顯示說明：「**系統會在開打前 15 分鐘嘗試替團隊保留 1 顆球，保留到開打後 15 分鐘。需已成團、發起人信用 ≥ 80，且屆時該場地仍有球；提早很多天揪的團無法事先保留，不保證成功。**」
- **FR-7.2 揪團列表**：可依日期、球場、程度篩選；顯示目前人數／人數上限、成團人數、狀態（招募中／已成團／額滿）、場邊報隊人數；每 5 秒更新。
- **FR-7.3 揪團詳情**：成員暱稱列表（含政大標記）、狀態、保留球狀態、加入／退出／場邊報隊按鈕。
- **FR-7.4 狀態機**：
  ```
  RECRUITING(招募中) --成員數 ≥ 成團人數--> FULL(已成團) --成員數 < 成團人數--> RECRUITING
  RECRUITING/FULL --發起人取消--> CANCELLED
  RECRUITING/FULL --開打+120 分鐘--> ENDED
  ```
- **FR-7.5 加入／退出**：開打前可加入或退出；同一時段（時間重疊）不可同時參加兩團。開打前 2 小時內退出 → 「臨時退出次數 +1」（不扣信用分）。
  - 「額滿」不是獨立狀態：`FULL` 且成員數 = 人數上限時，畫面顯示「額滿」。
  - 已成團、未額滿時，新加入者直接成為成員。
- **FR-7.6 場邊報隊（候補）**：額滿後可「場邊報隊」（依時間排序，最多 10 人）；成員退出、成員數低於人數上限時，**第一順位自動遞補**並收到通知；報隊者可隨時退出報隊。
  - 額滿時詳情頁顯示：「**這團滿了，不過球場是公共的，歡迎到場報隊**」。（揪團名單只決定團隊成員與保留球，不限制任何人使用公共球場。）
  - AC：額滿 4/4，A 退出 → 報隊第 1 位 B 自動成為成員，人數維持 4/4，B 收到通知。
- **FR-7.7 發起人**：可編輯備註、取消揪團（通知全體）；發起人退出時，由最早加入的成員接任；沒有其他成員則揪團取消。
- **FR-7.8 推薦其他揪團**：額滿時，詳情頁列出最多 3 個其他揪團：狀態為招募中或已成團未額滿、尚未開打、開始時間與本團相差 2 小時內；依開始時間差排序，同時間差時同球場優先。沒有符合的則不顯示此區塊。
- **FR-7.9 發起人多收 1 人**：開打前，發起人可把人數上限 +1；每團發起後最多多收 5 人（與 FR-7.10「讓他加入」合併計算），且上限不超過 20；若有人在場邊報隊，第一順位立即遞補並收到通知。
- **FR-7.10 請求加入（Phase 8）**：場邊報隊中的使用者可對該團送出一次「請求加入」，附一句話（≤ 50 字，例如「我一個人，打後衛，可以補位」）。
  - 發起人在通知中心收到，可選「讓他加入」（人數上限 +1，計入每團多收 5 人的額度、上限不超過 20；該使用者直接成為成員，不論報隊順位；額度用完時按鈕不可按）或「婉拒」（維持報隊）；結果通知請求者。
  - 每人每團只能請求一次；開打或揪團取消／結束時，未處理的請求自動失效。
  - 不提供自由私訊；雙方不交換聯絡方式，只透過系統通知互動。

### 5.8 保留球（FR-8）
- **FR-8.1 自動保留**：揪團勾選「希望保留球」，且在 `開打前 15 分鐘` 時為 `FULL` → 排程嘗試建立 `Reservation(ACTIVE)`，有效至開打後 15 分鐘。
  - 成功：通知全體成員「已保留 1 顆球於 Cxx，請在 HH:mm 前領取」。
  - 失敗（無球或發起人信用 < 80）：通知全體成員原因與目前剩餘球數。
- **FR-8.2 手動保留**：在保留時間窗內（開打前 15 分鐘～開打時間），`FULL` 狀態揪團的**任何成員**都可按「立即保留」（未勾選自動保留、或自動保留失敗後球又被歸還時都可用）。按下者的信用需 ≥ 80。
- **FR-8.3 限制**：每團同時最多 1 筆有效保留；保留期間該球場「可借球數」扣 1。
- **FR-8.4 領取**：任一成員在該場地掃 Kiosk → 走「領取保留球」流程（同借球檢查，但不受可借球數限制）→ `Reservation(FULFILLED)`，領取者成為該次 `Borrow` 的負責人，以領取者的費率計費。
- **FR-8.5 釋出**：以下情況自動 `Reservation(RELEASED / EXPIRED)` 並通知成員：揪團人數掉到成團人數以下（未領取前）、保留的建立者退出揪團（即使有人遞補、仍已成團，避免過期記到已離團的人）、揪團取消、超過開打後 15 分鐘未領取。
  - 保留的球被領取（FULFILLED）後，該團不能再保留第二顆。
- **FR-8.6 濫用記錄**：保留過期未領取時，記錄在建立者的個人資料上（`reservationNoShowCount`），30 天內累積 3 次 → 14 天內不可保留（不扣信用分）。

### 5.9 人潮回報與推薦（FR-9）
- **FR-9.1 回報**：在球場卡片按「回報人潮」→ 選擇 `EMPTY` 空曠／`NORMAL` 普通／`CROWDED` 擁擠／`FULL` 滿場 → 送出。依 §4.5 判斷是否給點，並在畫面告知「+5 點」或「本次不計點（原因）」。
- **FR-9.2 顯示**：球場人潮採**60 分鐘內最新一筆回報**；無回報顯示「暫無回報」。卡片顯示「x 分鐘前回報」。
- **FR-9.3** 推薦邏輯見 FR-2.5。

### 5.10 點數與優惠券（FR-10）
- **FR-10.1** 點數異動一律寫入 `PointTransaction`（類型、數量、原因、時間）。
- **FR-10.2 兌換頁**：列出兌換項目（§4.5），點數不足時按鈕不可按；兌換後產生 `Coupon`。
- **FR-10.3** 付款時可選用未過期、未使用的優惠券。

### 5.11 通知（FR-11）
- **FR-11.1 站內通知**：右上角鈴鐺＋未讀數，通知列表可標示已讀；每 15 秒輪詢。
- **FR-11.2 Email**：同一事件同時呼叫 `EmailAdapter.send()`；預設 `console` adapter 只印出內容。
- **觸發事件**：政大驗證碼、借球成功、即將到期（到期前 15 分鐘）、逾期、判定遺失、付款成功／失敗、揪團成團、有人加入或退出（通知發起人）、場邊報隊遞補、請求加入（通知發起人）與回覆（通知請求者）、揪團取消、保留成功／失敗／釋出、損壞判定結果、信用等級變動、停權／恢復、優惠券即將到期（3 天前）、（加分）降雨提醒。

### 5.12 管理後台（FR-12）`/admin`
- **FR-12.1 總覽**：各球場球數統計（可借／借出／待檢查／損壞／維修／遺失）、今日借用次數、逾期中清單。
- **FR-12.2 球列表**：依球場與狀態篩選；可把球改為 `MAINTENANCE`／`DAMAGED`／`LOST`／`AVAILABLE`（需填寫原因，寫入 `BallEvent`）。
- **FR-12.3 損壞判定**：待處理的 `DamageReport` 列表，顯示球、回報來源、描述、相關借用者（RETURN：本次借用者；PRE_BORROW：上一位借用者）。判定選項：`NORMAL_WEAR` 正常耗損（不扣分）、`MINOR` 人為輕微（−10）、`SEVERE` 人為嚴重（−30＋NT$300 賠償）、`NO_ISSUE` 查無損壞（球回到 AVAILABLE）。判定後通知當事人。
- **FR-12.4 借用紀錄**：可搜尋使用者暱稱、球編號、日期。
- **FR-12.5 使用者管理**：查看信用分數與事件、手動調整（需填原因）、解除停權。
- **FR-12.6 開發工具**（`ENABLE_DEV_TOOLS=true` 才顯示）：時間快轉（+15 分／+1 小時／+1 天／自訂／重設）、「立即執行排程」、重設 demo 資料。

### 5.13 加分功能（FR-13，必做完成後才開始）
- **FR-13.1 降雨提醒**：開打前 3 小時，若降雨機率 ≥ 60%，通知已報名者並在揪團頁顯示提示。預設使用 `MockWeatherProvider`（可在開發工具設定假降雨機率）。
- **FR-13.2 徽章**：首次借球、累積準時還球 10 次、人潮回報 10 次、發起 5 個成團揪團等，顯示於個人頁。
  - （1130 決定）「人潮回報 10 次」只算有拿到點數的回報（避免連續回報洗次數）。
  - （1130 決定）「發起 5 個成團揪團」算目前擔任發起人、曾經成團且未取消的團；發起人退出由他人接任時，該團算在接任者身上。

---

## 6. 非功能需求

| 類別 | 需求 |
|---|---|
| 易用性 | 從掃 QR 到完成借球 ≤ 3 個步驟（掃碼 → 確認借球 → 取球） |
| 裝置 | 手機優先；375px 寬可完整操作；Kiosk 頁面以 1280×800 橫式設計 |
| 即時性 | 可借球數、揪團人數、Kiosk 狀態在 5 秒內反映 |
| 隱私 | 公開頁面只顯示暱稱；API 回傳的公開資料不得包含 email |
| 安全 | 密碼 bcrypt；session cookie `HttpOnly`、`SameSite=Lax`；QR token 單次使用＋60 秒過期；管理 API 檢查角色；Kiosk API 檢查 `kioskKey` |
| 一致性 | 借球、保留、候補遞補等可能競爭的操作使用 Prisma transaction，避免同一顆球被借兩次、超額成團 |
| 可測試性 | 時間來源可注入（clock）；業務規則集中設定 |

---

## 7. 資料模型（Prisma 概要）

> 實際欄位可由 Claude Code 補齊；此處列出實體、關鍵欄位與關聯，ERD 以此為準。SQLite 不支援 enum，以 `String` 搭配 TypeScript union／zod 驗證。

| 實體 | 關鍵欄位 | 關聯 |
|---|---|---|
| `User` | id, email(unique), passwordHash, nickname(unique), role(`MEMBER`/`ADMIN`), isNccuVerified, nccuEmail(unique?), creditScore, points, suspendedAt?, lateWithdrawCount, reservationNoShowCount, reserveBannedUntil?, createdAt | 1:N Session, Borrow, GroupMember, CrowdReport, Notification, PointTransaction, CreditEvent, Coupon |
| `Session` | id, userId, expiresAt | N:1 User |
| `EmailVerification` | id, userId, email, codeHash, expiresAt, attempts, consumedAt? | N:1 User |
| `Court` | id, code(`C01`…), name, lat, lng, address, kioskKey, lockerSlots | 1:N Ball, Group, CrowdReport, KioskToken |
| `Ball` | id, code(`B-C01-01`…), courtId, slotNo, status(`AVAILABLE`/`BORROWED`/`PENDING_INSPECTION`/`DAMAGED`/`MAINTENANCE`/`LOST`) | N:1 Court；1:N Borrow, BallEvent, DamageReport |
| `BallEvent` | id, ballId, fromStatus, toStatus, reason, actorId?, createdAt | 稽核紀錄 |
| `KioskToken` | id, courtId, token(unique), shortCode, expiresAt, usedAt?, usedByUserId?, resultAction?, resultSlotNo? | N:1 Court |
| `Borrow` | id, userId, ballId, courtId, reservationId?, borrowedAt, dueAt, returnedAt?, status(`ACTIVE`/`RETURNED`/`CANCELLED_PROBLEM`/`LOST`), isOverdue, overdueNotifyCount, rateApplied, fee? | N:1 User, Ball, Court；1:1 Payment? |
| `Payment` | id, userId, borrowId?, type(`RENTAL`/`LOST_COMPENSATION`/`DAMAGE_COMPENSATION`), amount, discount, couponId?, method(`LINEPAY`/`EASYCARD`)?, status(`PENDING`/`PAID`/`FAILED`), paidAt? | N:1 User |
| `DamageReport` | id, ballId, borrowId?, reporterId, suspectUserId?, source(`PRE_BORROW`/`RETURN`/`ADMIN`), description, status(`PENDING`/`RESOLVED`), verdict?, resolvedById?, resolvedAt? | N:1 Ball |
| `CreditEvent` | id, userId, delta, reason(`ON_TIME`/`OVERDUE`/`LOST`/`DAMAGE_MINOR`/`DAMAGE_SEVERE`/`ADMIN_ADJUST`/`AUTO_RESTORE`), refId?, note, createdAt | N:1 User |
| `Group` | id, organizerId, courtId, startAt, durationMin, minPlayers（成團人數）, maxPlayers（人數上限）, extraAdded（發起後已多收人數，≤ 5）, level, note, wantReserve, status(`RECRUITING`/`FULL`/`CANCELLED`/`ENDED`), autoReserveTriedAt?, createdAt | 1:N GroupMember, Reservation, JoinRequest |
| `GroupMember` | id, groupId, userId, status(`JOINED`/`WAITLISTED`/`LEFT`), joinedAt, leftAt?, isLateWithdraw | unique(groupId, userId) |
| `JoinRequest`（Phase 8） | id, groupId, userId, note, status(`PENDING`/`ACCEPTED`/`DECLINED`/`EXPIRED`), createdAt, decidedAt? | unique(groupId, userId) |
| `Reservation` | id, groupId, courtId, createdById, createdAt, expiresAt, status(`ACTIVE`/`FULFILLED`/`RELEASED`/`EXPIRED`), releaseReason? | N:1 Group, Court |
| `CrowdReport` | id, courtId, userId, level, pointsAwarded, eligibilityReason?, createdAt | |
| `PointTransaction` | id, userId, delta, type(`CROWD_REPORT`/`ON_TIME_RETURN`/`NCCU_VERIFIED`/`REDEEM`), refId?, createdAt | |
| `Coupon` | id, userId, type(`DISCOUNT_10`/`FREE_30MIN`), expiresAt, usedAt?, paymentId? | |
| `Notification` | id, userId, type, title, body, link?, readAt?, createdAt | |
| `AppSetting` | key, value | 存 `clockOffsetMs`、mock 降雨機率等 |

---

## 8. 頁面清單

| 路徑 | 說明 | 權限 |
|---|---|---|
| `/` | 地圖首頁（地圖／列表切換、球場底部抽屜） | 公開 |
| `/courts/[code]` | 球場詳情：球數、人潮、揪團、回報人潮 | 公開（回報需登入） |
| `/groups` | 揪團列表＋篩選 | 公開 |
| `/groups/new` | 發起揪團 | 會員 |
| `/groups/[id]` | 揪團詳情 | 公開（操作需登入） |
| `/k/[token]` | 掃碼落地頁（借／還／領保留球） | 會員 |
| `/scan` | 手動輸入 Kiosk 短代碼 | 會員 |
| `/borrow/current` | 借用中頁面 | 會員 |
| `/pay/[id]` | 模擬付款頁 | 會員（本人） |
| `/me` | 個人頁（信用、點數、優惠券、紀錄、欠款） | 會員 |
| `/me/verify-nccu` | 政大驗證 | 會員 |
| `/rewards` | 點數兌換 | 會員 |
| `/notifications` | 通知列表 | 會員 |
| `/login` `/register` | 登入、註冊 | 公開 |
| `/kiosk/[code]?key=` | 置物櫃模擬畫面 | kioskKey |
| `/admin` `/admin/balls` `/admin/damage` `/admin/borrows` `/admin/users` `/admin/dev` | 管理後台 | ADMIN |

---

## 9. 排程與時間

- `src/lib/clock.ts`：`now() = new Date(Date.now() + clockOffsetMs)`，`clockOffsetMs` 存在 `AppSetting`（有快取）。測試可用 `setTestNow()` 覆寫。
- `runScheduledTasks(now)`（冪等，可重複執行）處理：
  1. 逾期標記與通知（FR-6.1）、到期前 15 分鐘提醒
  2. 遺失判定（FR-6.2）
  3. 自動保留（FR-8.1）
  4. 保留過期與釋出（FR-8.5）
  5. 揪團自動結束（FR-7.4）
  6. 停權自動恢復（§4.4）
  7. 優惠券到期提醒
  8. （加分）降雨提醒
  9. 清除過期 KioskToken
- 觸發方式：
  - 開發／demo：`instrumentation.ts` 啟動 `setInterval` 每 30 秒執行；
  - 時間快轉後立即執行一次；
  - 管理後台「立即執行排程」按鈕；
  - 測試中直接呼叫。

---

## 10. 種子資料（`prisma/seed.ts`）

- **10 個球場**：`C01`～`C10`，依序對應政大旁河堤的「河堤籃球場 A1」～「河堤籃球場 A10」（真實座標，1129 由小組提供；地圖中心為 10 場中心點約 `24.9897, 121.5723`），每場 6 顆球（格號 1–6），各有隨機 `kioskKey`。
- **帳號**（密碼統一寫在 seed 檔與 README 的 demo 帳號表，僅供本機測試）：
  - `admin@demo.test`（管理者）
  - `nccu@demo.test`（已完成政大驗證，信用 100，點數 120）
  - `general@demo.test`（一般會員，信用 100）
  - `warn@demo.test`（信用 70，展示警示等級）
  - `suspended@demo.test`（信用 50，停權中，有一筆欠款）
  - 另有 6 個一般帳號用來填充揪團成員
- **揪團**：3 個招募中（含一個差 1 人成團、一個成團 4 人／上限 6 人的 3v3 團）、1 個已成團且勾選保留球（開打時間在 seed 執行後約 20 分鐘，可直接 demo 自動保留）、1 個額滿並有人場邊報隊。
- **其他**：部分球設為 `BORROWED`／`PENDING_INSPECTION`，讓地圖顏色有綠黃紅變化；數筆人潮回報、1 筆待判定損壞回報。

---

## 11. 測試計畫（Test Plan）

### 11.1 測試策略
| 層級 | 工具 | 範圍 | 目標 |
|---|---|---|---|
| 單元測試 | Vitest | `services/*` 純邏輯：計費、信用計算、等級判定、保留時間窗、候補遞補、點數資格、token 驗證 | 業務規則 100% 有測試案例；service 覆蓋率 ≥ 80% |
| 整合測試 | Vitest＋獨立 SQLite（`test.db`，每個測試檔重設） | service＋Prisma：借還流程、transaction 競爭、排程 | 主要資料流正確 |
| E2E 測試 | Playwright（手機 viewport 390×844） | 使用者完整流程（含 Kiosk 頁＋手機頁兩個 browser context） | 第 11.3 節情境全通過 |
| 手動驗收 | 實機（手機＋筆電 Kiosk） | 掃碼、地圖操作、版面 | demo 前完成檢查清單 |

指令：`npm test`（unit＋integration）、`npm run test:e2e`。

### 11.2 必測案例（節錄，Claude Code 需全部實作）
**計費（pricing）**
- T-P1：借 1 分鐘 → 1 單位；30 分 → 1 單位；31 分 → 2 單位。
- T-P2：一般 75 分鐘 = 3 × 20 = 60；政大 75 分鐘 = 3 × 10 = 30。
- T-P3：NT$10 折價券使總額 10 → 0（不得為負）；免費 30 分鐘券折抵一個單位（依會員費率）。
- T-P4：5 分鐘內回報問題 → 費用 0。

**信用（credit）**
- T-C1：準時還 → +2，上限 100（99 → 100，100 → 100）。
- T-C2：逾期 1 分 → −5；逾期 61 分 → −15；逾期 10 小時 → −30（上限）。
- T-C3：逾期 24 小時 → 遺失 −40＋NT$500 欠款＋球 LOST。
- T-C4：分數 79 → 不可保留；59 → 不可借球；有欠款 → 不可借球。
- T-C5：停權 14 天且無欠款 → 自動恢復 60；有欠款 → 不恢復。
- T-C6：損壞判定 MINOR −10、SEVERE −30＋NT$300、NORMAL_WEAR 0。

**Kiosk／借還**
- T-K1：token 超過 60 秒失效；使用過的 token 再用失敗。
- T-K2：同一顆球被兩人同時借 → 只有一人成功（transaction）。
- T-K3：已借球者在其他場地掃碼 → 顯示「請至 Cxx 歸還」。
- T-K4：可借球數 = AVAILABLE − ACTIVE 保留；剩 1 顆且被保留時，非成員借球失敗、成員領取成功。

**揪團／候補**
- T-G1：成員數達成團人數 → FULL；有人退出、低於成團人數 → RECRUITING（無報隊者時）。
- T-G2：額滿有人報隊，成員退出 → 報隊第 1 位遞補、仍為 FULL、遞補者收到通知。
- T-G3：開打前 2 小時內退出 → `lateWithdrawCount + 1`，信用分不變。
- T-G4：時間重疊的兩團不可同時加入。
- T-G5：發起人退出 → 最早加入者接任；無成員 → CANCELLED。
- T-G6：成團 4／上限 6：第 4 人加入 → FULL；第 5、6 人直接成為成員；第 7 人 → 場邊報隊；成團人數 > 人數上限 → 建立失敗。
- T-G7：發起人多收 1 人 → 上限 +1、報隊第 1 位遞補並收到通知；已多收 5 人 → 失敗；上限已 20 → 失敗；開打後 → 失敗。
- T-G8：額滿時推薦其他揪團：只列招募中／已成團未額滿、未開打、開始時間差 ≤ 2 小時者，最多 3 個，依時間差排序。
- T-G9（Phase 8）：請求加入 → 發起人收到通知；讓他加入 → 上限 +1、請求者成為成員；多收額度（與多收 1 人合計 5 人）用完 → 失敗；婉拒 → 維持報隊；同一人第二次請求 → 失敗；開打後未處理 → EXPIRED。

**保留球**
- T-R1：開打前 16 分鐘按保留 → 失敗（未開放）；前 15 分鐘 → 成功。
- T-R2：勾選自動保留＋FULL＋有球 → 排程於開打前 15 分建立保留；無球 → 失敗通知。
- T-R3：保留中人數掉到不足 → RELEASED，可借球數 +1。
- T-R4：開打後 15 分鐘未領 → EXPIRED，`reservationNoShowCount + 1`；30 天內 3 次 → 14 天不可保留。
- T-R5：每團最多 1 筆有效保留。

**人潮／點數**
- T-X1：3 小時內有借還紀錄 → +5 點；無紀錄且無定位 → 0 點但回報成功。
- T-X2：同場地 60 分鐘內第二次回報 → 不計點；當日第 4 次 → 不計點。
- T-X3：50 點兌換折價券 → 點數 −50、產生 30 天有效券；點數不足 → 拒絕。

**帳號**
- T-A1：非 nccu 網域驗證被拒；錯誤 5 次鎖定；過期失效；成功 +20 點。
- T-A2：公開揪團 API 回應不含 email。

### 11.3 E2E 情境（對應 demo 腳本）
1. **E2E-1 臨時借球（政大學生）**：開地圖 → 點 C01 看到可借 6 顆 → 開 Kiosk 頁 → 手機 context 開啟 QR 網址 → 確認借球 → Kiosk 顯示開格 → 地圖變 5 顆 → 快轉 75 分鐘 → 掃碼還球（正常）→ 付款頁顯示 NT$30 → 模擬成功 → 信用 +2、點數 +3。
2. **E2E-2 揪團＋保留球**：A 發起「C03、30 分鐘後、成團 4 人、上限 4 人、勾選保留」→ B、C、D 加入 → 狀態 FULL → 快轉 15 分鐘＋執行排程 → 全員收到保留通知 → C03 可借數 −1 → B 掃碼領取保留球。
3. **E2E-3 場邊報隊遞補**：額滿 + E 場邊報隊 → C 退出 → E 自動遞補並收到通知。
4. **E2E-4 逾期與停權**：`warn` 帳號借球 → 快轉 4 小時 → 還球 → 信用 70 − 10 = 60 → 再逾期 → 低於 60 → 停權，借球被拒並顯示原因。
5. **E2E-5 損壞處理**：借球後 2 分鐘回報有問題 → 免費取消 → 管理者在後台判定上一位借用者 MINOR → 該使用者信用 −10 並收到通知。
6. **E2E-6 人潮回報與兌換**：剛還球的使用者回報 C01「擁擠」→ +5 點 → C01 卡片顯示擁擠並推薦附近球場 → 兌換折價券 → 下次付款使用。
7. **E2E-7 政大驗證**：一般會員輸入 nccu 信箱 → 從 console／測試 adapter 取得驗證碼 → 驗證成功 → 費率變為 NT$10。

### 11.4 Demo 前手動檢查清單
- [ ] 手機與筆電在同一網路（校園 Wi-Fi 若隔離裝置，改用手機熱點），`BASE_URL` 設為筆電 IP，`npm run dev -- -H 0.0.0.0`
- [ ] 手機相機掃 Kiosk QR 可開啟頁面
- [ ] 鏡頭失敗時可用 `/scan` 手動代碼
- [ ] 地圖圖磚載入正常（需網路）
- [ ] 執行 `npm run db:reset` 重設 demo 資料

---

## 12. 實作計畫（Implementation Plan）

每個 Phase 都要產出可執行的成果並附測試。必做功能（Phase 0–8）完成前不開始 Phase 9。

| Phase | 內容 | 完成標準 |
|---|---|---|
| **0. 專案初始化** | Next.js＋TS＋Tailwind＋shadcn/ui＋Prisma(SQLite)＋Vitest＋Playwright＋ESLint／Prettier；`rules.ts`、`clock.ts`、`.env.example`、npm scripts（`dev`、`test`、`test:e2e`、`db:reset`、`db:seed`） | 空白首頁可跑，`npm test` 有一個範例測試通過 |
| **1. 資料模型與種子** | 完成 §7 schema、§10 seed | `npm run db:reset` 成功，Prisma Studio 可看到資料 |
| **2. 帳號** | 註冊、登入、登出、session、角色保護、政大驗證、EmailAdapter(console)、個人頁骨架 | T-A1、T-A2 通過 |
| **3. 地圖與球場資訊** | Leaflet 地圖、標記顏色、底部抽屜、列表模式、球場詳情、可借球數 API＋輪詢 | FR-2.1–2.4 可操作 |
| **4. Kiosk＋借還球＋計費＋模擬付款** | Kiosk 頁、動態 token、`/k/[token]` 動作判斷、借球檢查、借用中頁、回報問題、還球、計費、付款頁、欠款、`/scan` | T-P*、T-K1–K3 通過；E2E-1 通過 |
| **5. 信用制度＋排程＋管理後台** | `runScheduledTasks`、逾期／遺失、信用事件與等級、停權與恢復、管理後台（總覽、球列表、損壞判定、借用紀錄、使用者、開發工具） | T-C* 通過；E2E-4、E2E-5 通過 |
| **6. 揪團＋候補** | 發起、列表篩選、詳情、加入／退出、狀態機、候補遞補、發起人接任、臨時退出記錄；（1130 追加）成團人數／人數上限、場邊報隊說法、推薦其他揪團、發起人多收 1 人 | T-G1–G8 通過；E2E-3 通過 |
| **7. 保留球** | 自動保留、手動保留、領取、釋出、濫用記錄、可借球數扣除 | T-R*、T-K4 通過；E2E-2 通過 |
| **8. 通知＋人潮回報＋點數兌換** | 通知中心與全部觸發事件、請求加入（FR-7.10）、人潮回報與計點資格、推薦其他球場、點數紀錄、兌換、付款套用優惠券 | T-X*、T-G9 通過；E2E-6、E2E-7 通過 |
| **9. 加分功能** | 降雨提醒（mock／CWA）、徽章 | FR-13 可 demo |
| **10. 打磨與 demo 準備** | 手機版面檢查、空狀態與錯誤訊息、README（啟動、demo 帳號、demo 腳本）、全部測試綠燈 | §11.4 檢查清單完成 |

---

## 13. 未來發展（不實作，簡報用）
- 實體智慧置物櫃、電子鎖與 RFID 自動辨識球況。
- 跨場地借還、真實金流（LinePay／悠遊卡）與押金預授權。
- 手機推播、真實寄信服務。
- 擴展到其他球種（排球、羽球）與校內外更多場地。
- 依過往揪團紀錄推薦程度相近的球友。
- 以 GPS／藍牙簽到統計揪團出席率。

---

## 附錄 A：與 draft.md 的差異說明
| draft.md 原內容 | 本規格決定 | 原因 |
|---|---|---|
| 政大學生、學校信箱註冊 | 一般人任意 email 註冊；政大學生額外驗證取得半價 | 1126 TA 重新定義 |
| 河堤球場單一場地、多球種 | 10 個籃球場、只做籃球 | 1126 scope 重新定義 |
| 掃描球上 QR／置物櫃同時列在做與不做 | 置物櫃螢幕產生動態 QR，置物櫃以網頁模擬 | 避免貼紙磨損、防止翻拍重用 |
| 金流：悠遊卡、LinePay | 模擬付款頁 | 真實金流需商家帳號 |
| 租金每半小時 20 | 一般 20、政大 10（半價） | 回應「為何區分政大學生」 |
| 情境一「3 小時內歸還」 | 按半小時計費，上限 3 小時 | 兩者合併 |
| 情境二「揪團打排球」 | 改為籃球揪團 | 只做籃球 |
| 揪團缺席扣信用分 | 不扣分，只記錄「臨時退出次數」；信用分只用於球具 | 簽到機制不符現實、增加使用者負擔 |
| Google Map 人潮 API | 使用者到場回報＋集點 | Google 無公開人潮 API 且需綁卡 |
| Supabase | Next.js＋Prisma＋SQLite | 本機可完整測試、零外部帳號、schema 直接對應 ERD |
