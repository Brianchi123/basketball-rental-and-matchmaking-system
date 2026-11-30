# 球場籃球租借與揪團系統

系統分析課期末專案 prototype（不正式上線）。規格見 [spec.md](spec.md)。

目前進度：**Phase 0–10 全部完成**（打磨與 demo 準備已完成；demo 前請跑一次下方「Demo 前檢查清單」）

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

Demo 時讓手機連得到筆電：手機與筆電連同一個網路，執行 `npm run dev:lan`。`.env` 的 `BASE_URL="auto"` 會讓 Kiosk QR 自動使用筆電目前的區網 IP（換網路、改用熱點都不用改設定）；筆電也請用終端機顯示的 Network 網址開啟。

### 讓手機連線的兩種方式

| | `npm run dev:lan`（區網） | `npm run dev:tunnel`（cloudflared 公開通道） |
|---|---|---|
| 誰連得到 | 與筆電在**同一個 Wi‑Fi／熱點**的裝置 | **任何網路**的裝置（評審用自己的 4G 也可以） |
| 網址 | `http://<區網IP>:3000`（終端機的 Network 網址） | `https://<隨機>.trycloudflare.com`（每次啟動都不同） |
| 需要 | 無 | 安裝 cloudflared；筆電要全程開著、連網 |
| 適合 | 自己操作 demo（最穩定） | 讓評審或組員用自己的手機試用 |

### 用 cloudflared 公開給其他網路的裝置

[cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/) 的 quick tunnel 免費、不需要註冊帳號：它在 Cloudflare 開一個公開的 https 網址，把連線轉到筆電上的 dev server。系統仍然跑在筆電上。

```bash
brew install cloudflared    # 第一次才需要（macOS）
npm run dev:tunnel          # 建立通道並啟動 dev server
```

1. 啟動後終端機會印出公開網址，例如 `https://xxxx-xxxx.trycloudflare.com`，以及置物櫃網址列表頁 `/admin/kiosks`。`dev:tunnel` 會自動把 `BASE_URL` 設成這個網址，Kiosk QR 也會指向它，**不用改 `.env`**。
2. 筆電與手機**都用這個公開網址**開啟（不要用 localhost）：用 `admin@demo.test` 登入 `/admin/kiosks`，按「開啟」把 Kiosk 全螢幕，手機相機掃 QR 即可。
3. 結束時在終端機按 `Ctrl+C`，通道與 dev server 會一起關閉。

注意事項：

- **網址是公開的**：任何拿到網址的人都能用 demo 帳號（含管理者、時間快轉）登入。只在 demo 時開啟，不要貼到公開的地方，結束立刻關閉。
- 通道剛建立時可能要等 10–30 秒才連得上；若筆電自己開出現「找不到伺服器」，多半是本機 DNS 還沒更新，等一下或改用手機開即可。
- `dev:tunnel` 預設使用 port 3000；若已有 `npm run dev` 在跑，改用 `PORT=3001 npm run dev:tunnel`（兩者使用不同的建置資料夾，可以同時執行）。
- 每次啟動網址都不同；quick tunnel 僅供測試、demo 使用，沒有可用性保證。現場網路不穩時，改用手機熱點＋`npm run dev:lan`。

## 常用指令

| 指令 | 說明 |
|---|---|
| `npm run dev` | 開發伺服器 |
| `npm run dev:lan` | 開發伺服器，允許同一網路的手機連線 |
| `npm run dev:tunnel` | 用 cloudflared 建立公開 https 網址，任何網路都能連（見上方說明） |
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
| `nccu@demo.test` | 政大阿傑 | 已完成政大驗證（半價）、信用 100、點數 120（可兌換優惠券）、2 筆準時還球紀錄、1 張免費 30 分鐘券、1 則未讀通知；發起一個約 20 分鐘後開打、勾選保留球的已成團揪團 |
| `general@demo.test` | 路過小明 | 一般會員、信用 100，可用來 demo 政大驗證；在 A7 額滿團場邊報隊，並已送出「請求加入」等發起人回覆 |
| `warn@demo.test` | 常遲還的阿凱 | 信用 70（警示：不可保留球） |
| `suspended@demo.test` | 停權中的大雄 | 信用 50（停權）、有一筆 NT$240 欠款 |
| `player1`～`player6@demo.test` | 三分射手 等 | 填充揪團成員；player1–4 各有一顆借用中的球；`player4`（控衛阿哲）是 A7 額滿團的發起人，通知中心有一則待處理的請求加入 |

種子資料另含：10 個球場（C01–C10＝河堤籃球場 A1–A10，真實座標；C08 無球＝紅、C09／C10 剩 1–2 顆＝黃，其餘 6 顆＝綠）、5 個揪團（3 招募中：含差 1 人成團、成團 4／上限 6 的 3v3 團；1 已成團勾選保留球；1 額滿並有人場邊報隊）、人潮回報、1 筆待判定損壞回報。

`db:seed` 會在終端機印出 10 個 Kiosk 網址（含 `kioskKey`，每次重設都會換新）。

## Demo：掃碼借還球

1. 以 `npm run dev:lan`（同一網路）或 `npm run dev:tunnel`（任何網路）啟動。
2. 用 `admin@demo.test` 登入後台「置物櫃」頁（`/admin/kiosks`），按「開啟」把其中一座 Kiosk 全螢幕（建議 1280×800）。`npm run db:seed` 也會在終端機印出 10 個 Kiosk 網址。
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
- **開發工具**（`ENABLE_DEV_TOOLS=true`）：時間快轉（+15 分／+1 小時／+4 小時／+1 天／自訂／回到真實時間）、立即執行排程、假降雨機率、重設 demo 資料

排程每 30 秒自動執行（到期／逾期提醒、24 小時判定遺失、自動保留球與保留過期、揪團自動結束、停權 14 天自動恢復、降雨提醒、寄出通知 Email…），時間快轉後也會立刻執行一次。

## 政大驗證（開發模式）

驗證碼由 `EMAIL_ADAPTER` 決定寄送方式：`console`（預設，印在 `npm run dev` 的終端機）、`smtp`（Mailpit：`SMTP_HOST`／`SMTP_PORT`）、`file`（寫入 `EMAIL_OUTBOX_PATH`，E2E 使用）。`ENABLE_DEV_TOOLS=true` 時驗證碼也會另外印在 console。

## 功能速覽（Phase 6–9）

- **揪團**：發起時設「成團人數」與「人數上限」（例：3v3 → 成團 4、上限 6）。額滿後可「場邊報隊」，有空位自動遞補；報隊者可附一句話「請求加入」，發起人可「讓他加入」或「多收 1 人」（每團發起後最多多收 5 人）。額滿時列出同時段還有空位的團。
- **保留球**：勾選「希望保留球」的團，成團後在開打前 15 分鐘自動保留 1 顆（發起人信用 ≥ 80），保留到開打後 15 分鐘；也可由成員在時間窗內按「立即保留」。任一成員掃 Kiosk 走「領取保留球」流程。
- **通知**：右上角鈴鐺＋通知中心；每則通知也會寄 Email（`EMAIL_ADAPTER=console` 時印在終端機）。
- **人潮回報與點數**：球場頁「回報人潮」；3 小時內在該場借還過球、或允許定位且在 300 公尺內才 +5 點。點數可在「點數兌換」換 NT$10 折價券／免費 30 分鐘券，付款時選用。
- **降雨提醒**：開打前 3 小時內降雨機率 ≥ 60% 通知報名者並在揪團頁提示。預設假資料（開發工具設定）；`.env` 設 `CWA_API_KEY`（中央氣象署免費金鑰）時改用實際預報。
- **徽章**：個人頁顯示初次借球、準時達人、人潮情報員、揪團王與進度。

> 定位只在 https 或 `localhost` 可用：用手機連區網 IP（http）demo 時拿不到定位，回報人潮只能靠「近 3 小時借還過」計點。

## Demo 腳本（約 10 分鐘）

開始前（開場前 5～10 分鐘）：用 `admin@demo.test` 登入 `/admin/dev` 按「重設 Demo 資料」（等同 `npm run db:reset`，種子資料的時間以按下當下為準，太早按會讓 A5 的團提早開打）；筆電全螢幕開 Kiosk 網址（後台「置物櫃」頁 `/admin/kiosks` 列出 10 座的網址；重設後 key 會換新、所有人會被登出，所以先重設、再開 Kiosk 與登入手機）。所有帳號、球場、揪團、借用、通知、優惠券、請求加入都已預先建立，不必現場新增資料。

1. **地圖**（手機，未登入）：首頁看 10 個球場的可借球數與顏色（A8 紅＝沒球，點下去推薦附近球場）。
2. **揪團＋保留球**（先做，種子的 A5 團約在 seed 後 20 分鐘開打）：看 A5 的已成團團（勾選保留）→ 後台「+15 分」→ 成員收到「已保留 1 顆球」、A5 可借數 −1 → 成員 `player5@demo.test` 掃 A5 的 Kiosk 走「領取保留球」。（若 reset 後已過了一段時間，排程可能已自動保留，直接看結果即可。）
3. **借球**：手機相機掃 A1 Kiosk QR → 用 `nccu@demo.test` 登入 → 確認借球（費率 NT$10，政大半價）→ Kiosk 顯示「第 1 格已開啟」，地圖 A1 減 1。
4. **還球與付款**：後台「+1 小時」→ 再掃 Kiosk → 選「正常」→ 模擬付款頁 → 付款成功，信用 +2、點數 +3；鈴鐺出現通知。
5. **回報人潮與兌換**：A1 球場頁回報「擁擠」→ +5 點；地圖 A1 顯示人多並推薦附近；「點數兌換」換 NT$10 折價券（下次付款可用）。
6. **場邊報隊與請求加入**（已預先送出）：發起人 `player4@demo.test` 登入 → 鈴鐺有未讀 → 點「有人請求加入你的揪團」→ 跳到 A7 團的請求區 → 「讓他加入」，路過小明立刻成為成員（人數上限 +1）。
7. **降雨提醒**：後台「降雨機率」設 80 → 3 小時內開打的團（例如 A2 的團）成員收到通知、揪團頁顯示提示。
8. **逾期與停權**（選擇性）：`warn@demo.test` 借球 → 後台「自訂」快轉 235 分鐘 → 還球扣信用 → 個人頁等級變化。
9. **管理後台**：損壞判定、使用者信用事件、球況調整。

## Demo 前檢查清單（spec.md §11.4）

- [ ] 手機與筆電在同一網路（校園 Wi-Fi 若隔離裝置，改用手機熱點），`BASE_URL="auto"`，以 `npm run dev:lan` 啟動；要讓其他網路的裝置使用時改用 `npm run dev:tunnel`，並確認公開網址在手機（4G）上打得開
- [ ] 手機相機掃 Kiosk QR 可開啟頁面
- [ ] 鏡頭失敗時可用 `/scan` 手動代碼
- [ ] 地圖圖磚載入正常（需網路）
- [ ] 執行 `npm run db:reset` 重設 demo 資料
- [ ] 後台「降雨機率」設回 0、時間回到真實時間

## 設計文件

- [PRODUCT.md](PRODUCT.md)：產品對象、情境與原則。
- [DESIGN.md](DESIGN.md)：設計系統（色彩 token、字型、元件、Do's & Don'ts），新增頁面請沿用。

## 專案慣例

- 業務數字（費率、分數、時間窗）只定義在 [src/config/rules.ts](src/config/rules.ts)。
- 「現在時間」一律用 [src/lib/clock.ts](src/lib/clock.ts) 的 `now()`（支援管理後台時間快轉）；ESLint 會擋下 `src/` 裡直接呼叫 `new Date()`／`Date.now()`。
- 業務邏輯放在 `src/server/services/`，頁面與 API 只做輸入驗證並呼叫 service。
- 資料表的時間欄位不用 `@default(now())`（資料庫時間不受時間快轉影響），一律由程式帶入 `now()`。
- 公開頁面／API 查使用者一律用 `publicUserSelect`（只有暱稱與政大標記）。
