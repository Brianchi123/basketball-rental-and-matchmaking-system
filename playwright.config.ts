import { defineConfig, devices } from "@playwright/test";

// 與 `npm run dev`（port 3000、dev.db）分開，避免 E2E 改到 demo 資料。
const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${PORT}`;
export const E2E_DATABASE_URL = "file:./e2e.db";
export const E2E_OUTBOX = ".outbox/e2e-emails.jsonl";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  // E2E 跑在 dev server 上，第一次進入某頁會即時編譯，預設 5 秒偶爾不夠
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    locale: "zh-TW",
    timezoneId: "Asia/Taipei",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "mobile",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: `npx tsx tests/e2e/prepare-db.ts && npx next dev --turbopack -p ${PORT}`,
    url: baseURL,
    env: {
      DATABASE_URL: E2E_DATABASE_URL,
      BASE_URL: baseURL,
      ENABLE_DEV_TOOLS: "true",
      EMAIL_ADAPTER: "file",
      EMAIL_OUTBOX_PATH: E2E_OUTBOX,
      NEXT_DIST_DIR: ".next-e2e",
    },
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
