# 球場籃球租借與揪團系統

系統分析課期末專案 prototype（不正式上線）。規格見 [spec.md](spec.md)。

目前進度：**Phase 9 — 加分功能（降雨提醒、徽章）**（Phase 0–8 已完成）

## 技術

Next.js 15（App Router）＋ TypeScript ＋ Tailwind CSS v4 ＋ shadcn/ui ＋ Prisma 7（SQLite，better-sqlite3 adapter）＋ Vitest ＋ Playwright。

## 啟動

需要 Node.js 20 以上。

```bash
npm install                 # 會自動執行 prisma generate
cp .env.example .env        # 第一次才需要
npm run db:reset            # 建立 dev.db、套用 migration、載入種子資料
npm run dev                 # http://localhost:3000
```

Demo 時讓手機連得到筆電：把 `.env` 的 `BASE_URL` 改成筆電區網 IP，然後執行 `npm run dev -- -H 0.0.0.0`。

## 常用指令

| 指令 | 說明 |
|---|---|
| `npm run dev` | 開發伺服器 |
| `npm run build` | 正式建置 |
| `npm run lint` / `npm run typecheck` | ESLint／TypeScript 檢查 |
| `npm run format` | Prettier 排版 |
| `npm test` | 單元＋整合測試（Vitest；整合測試使用獨立的 `test.db`） |
| `npm run test:e2e` | E2E 測試（Playwright，手機 viewport 390×844；使用獨立的 `e2e.db` 與 port 3100，不影響 demo 資料；第一次先執行 `npx playwright install chromium`）；建置輸出在 `.next-e2e`，可與 `npm run dev` 同時執行） |
| `npm run db:migrate` | 修改 schema 後建立 migration |
| `npm run db:seed` | 載入種子資料 |
| `npm run db:reset` | 重設資料庫並載入種子資料 |
| `npm run db:studio` | Prisma Studio 檢視資料 |

## Demo 帳號

執行 `npm run db:reset`（或 `npm run db:seed`）後可用，**密碼皆為 `demo1234`**（僅供本機測試）。

| 帳號 | 暱稱 | 狀態 |
|---|---|---|
| `admin@demo.test` | 管理員 | 管理者，可進 `/admin` |
| `nccu@demo.test` | 政大阿傑 | 已完成政大驗證（半價）、信用 100、點數 120；發起一個約 20 分鐘後開打、勾選保留球的已成團揪團 |
| `general@demo.test` | 路過小明 | 一般會員、信用 100，可用來 demo 政大驗證 |
| `warn@demo.test` | 常遲還的阿凱 | 信用 70（警示：不可保留球） |
| `suspended@demo.test` | 停權中的大雄 | 信用 50（停權）、有一筆 NT$240 欠款 |
| `player1`～`player6@demo.test` | 三分射手 等 | 填充揪團成員；player1–4 各有一顆借用中的球 |

種子資料另含：10 個球場（C01–C10＝河堤籃球場 A1–A10，真實座標；C08 無球＝紅、C09／C10 剩 1–2 顆＝黃，其餘 6 顆＝綠）、5 個揪團（3 招募中含差 1 人、1 已成團勾選保留、1 滿團有候補）、人潮回報、1 筆待判定損壞回報。

`db:seed` 會在終端機印出 10 個 Kiosk 網址（含 `kioskKey`，每次重設都會換新）。

## Demo：掃碼借還球

1. `npm run db:seed` 會印出 10 個 Kiosk 網址（`/kiosk/C01?key=…`），用筆電全螢幕開啟其中一個（建議 1280×800）。
2. 手機與筆電連同一個網路，`.env` 的 `BASE_URL` 設成筆電區網 IP，以 `npm run dev -- -H 0.0.0.0` 啟動。
3. 手機相機掃 Kiosk 上的 QR → 登入 → 確認借球 → Kiosk 顯示「第 N 格已開啟」。
4. 還球：再掃一次同一個 Kiosk → 選球況 → 確認還球 → 模擬付款頁（LINE Pay／悠遊卡皆為模擬）。
5. 相機掃不到時，手機開 `/scan`（頂部列的 QR 圖示）輸入 Kiosk 上的 6 碼代碼。

## 管理後台與時間快轉

用 `admin@demo.test` 登入後，頂部列有「後台」：

- **總覽**：各球場球數、今日借用、逾期中清單
- **球**：依球場／狀態篩選、改球況（需填原因）；遺失的球放回「可借」時可退還賠償、回補分數
- **損壞判定**：正常耗損／人為輕微（−10）／人為嚴重（−30＋NT$300）／查無損壞，判定後通知當事人
- **借用紀錄**：依暱稱、球編號、日期搜尋
- **使用者**：信用事件、手動調整（需填原因）、解除停權
- **開發工具**（`ENABLE_DEV_TOOLS=true`）：時間快轉（+15 分／+1 小時／+4 小時／+1 天／自訂／回到真實時間）、立即執行排程、重設 demo 資料

排程每 30 秒自動執行（逾期提醒、24 小時判定遺失、停權 14 天自動恢復、揪團自動結束…），時間快轉後也會立刻執行一次。

## 政大驗證（開發模式）

驗證碼由 `EMAIL_ADAPTER` 決定寄送方式：`console`（預設，印在 `npm run dev` 的終端機）、`smtp`（Mailpit：`SMTP_HOST`／`SMTP_PORT`）、`file`（寫入 `EMAIL_OUTBOX_PATH`，E2E 使用）。`ENABLE_DEV_TOOLS=true` 時驗證碼也會另外印在 console。

## 專案慣例

- 業務數字（費率、分數、時間窗）只定義在 [src/config/rules.ts](src/config/rules.ts)。
- 「現在時間」一律用 [src/lib/clock.ts](src/lib/clock.ts) 的 `now()`（支援管理後台時間快轉）；ESLint 會擋下 `src/` 裡直接呼叫 `new Date()`／`Date.now()`。
- 業務邏輯放在 `src/server/services/`，頁面與 API 只做輸入驗證並呼叫 service。
- 資料表的時間欄位不用 `@default(now())`（資料庫時間不受時間快轉影響），一律由程式帶入 `now()`。
- 公開頁面／API 查使用者一律用 `publicUserSelect`（只有暱稱與政大標記）。
