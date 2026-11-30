# CLAUDE.md

本專案是系統分析課期末專案：**球場籃球租借與揪團系統**（prototype，不正式上線）。

## 規格來源
- **`spec.md` 是唯一的規格來源**。開始任何功能前先讀 spec.md 的相關章節；需求、業務規則、資料模型、測試案例、Phase 都以它為準。
- `draft.md` 是早期企劃書，與 spec.md 衝突時以 spec.md 為準（差異見 spec.md 附錄 A）。
- 規格不清楚或互相矛盾時，先問使用者，不要自行發明業務規則。

## 開發流程
- 依 spec.md §12 的 **Phase 順序**開發，一次只做一個 Phase；完成後停下來回報，等使用者確認再進入下一個 Phase。
- 每個 Phase 完成的條件：`npm run build`、`npm run lint`、`npm test` 全部通過，該 Phase 對應的測試案例（spec.md §11）已實作並通過。
- 每個 Phase 結束時依 spec.md §0.1 執行工具檢查點（Playwright MCP 實測、`/impeccable` 審查、`/code-review`）。

## 必守規則
- 業務數字（費率、分數、時間窗）只能定義在 `src/config/rules.ts`。
- 業務判斷用的「現在時間」只能來自 `src/lib/clock.ts` 的 `now()`，不可直接用 `new Date()` / `Date.now()`。
- 業務邏輯放在 `src/server/services/*`，頁面與 API 只做輸入驗證與呼叫 service。
- 借球、保留、候補遞補等競爭操作必須用 Prisma transaction。
- 公開頁面與 API 只能顯示暱稱，不可回傳 email。
- 需要花錢的部分（金流、寄信、硬體）一律模擬；不得加入需要信用卡或付費帳號的服務。
- 介面語言繁體中文、時區 `Asia/Taipei`、手機優先（375px 可完整操作）。

## 工具
- 使用 Next.js、Prisma、react-leaflet、shadcn/ui、SWR、zod、Vitest、Playwright 等套件 API 前，**先用 Context7 MCP 查當前版本文件**。
- 驗證介面與流程時，用 **Playwright MCP** 實際開頁面操作並截圖（手機 390×844、Kiosk 1280×800）。
- 介面設計、審查、修飾使用 **`/impeccable`** skill（時機見 spec.md §0.1）。

## 常用指令（Phase 0 完成後補齊）
- `npm run dev` — 開發伺服器（手機同網路用 `npm run dev:lan`；其他網路的裝置用 `npm run dev:tunnel`，見 README）
- `npm test` / `npm run test:e2e`
- `npm run db:reset` — 重設資料庫並載入種子資料
