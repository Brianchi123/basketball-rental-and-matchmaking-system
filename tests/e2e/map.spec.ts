import { expect, test } from "@playwright/test";
import Database from "better-sqlite3";

/** 直接改 e2e.db，模擬「另一個使用者借出一顆球」（Playwright 以 CJS 載入，不能用 ESM 的 Prisma client）。 */
function setBallStatus(code: string, status: string) {
  const db = new Database("e2e.db");
  try {
    db.prepare('UPDATE "Ball" SET "status" = ? WHERE "code" = ?').run(status, code);
  } finally {
    db.close();
  }
}

const marker = (page: import("@playwright/test").Page, label: string) =>
  page.locator(".leaflet-marker-icon", {
    has: page.locator(".court-label", { hasText: new RegExp(`^${label}$`) }),
  });

test.describe("地圖與球場資訊（Phase 3）", () => {
  test("地圖顯示 10 個球場標記，數字與顏色反映可借球數", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".court-pin")).toHaveCount(10);
    await expect(marker(page, "A1").locator(".court-marker")).toHaveText("6");
    await expect(marker(page, "A1").locator(".court-marker")).toHaveAttribute(
      "data-color",
      "green",
    );
    await expect(marker(page, "A8").locator(".court-marker")).toHaveAttribute("data-color", "red");
    await expect(marker(page, "A9").locator(".court-marker")).toHaveAttribute(
      "data-color",
      "yellow",
    );
    await expect(page.getByText("OpenStreetMap")).toBeVisible();
  });

  test("點標記開啟底部抽屜：球數、人潮、揪團與三個按鈕；可關閉", async ({ page }) => {
    await page.goto("/");
    await marker(page, "A4").click();
    const sheet = page.getByRole("region", { name: "河堤籃球場 A4" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText("可借")).toBeVisible();
    await expect(sheet.getByText(/擁擠 · \d+ 分鐘前回報/)).toBeVisible();
    // C04 唯一的揪團約 5 小時後開打，不在 2 小時內
    await expect(sheet.getByText("2 小時內沒有揪團")).toBeVisible();
    await expect(sheet.getByRole("link", { name: "看揪團" })).toBeVisible();
    await expect(sheet.getByRole("link", { name: "在這裡發起揪團" })).toBeVisible();
    await expect(sheet.getByRole("link", { name: "回報人潮" })).toBeVisible();
    await expect(page).toHaveURL(/court=C04/);

    await sheet.getByRole("button", { name: "關閉" }).click();
    await expect(sheet).toBeHidden();
  });

  test("切換列表模式，點列可開抽屜；網址保留狀態", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "列表" }).click();
    await expect(page).toHaveURL(/view=list/);
    const rows = page.getByRole("button", { name: /河堤籃球場 A\d+/ });
    await expect(rows).toHaveCount(10);
    await expect(rows.first()).toContainText("C01");
    await page.getByRole("button", { name: /河堤籃球場 A8\b/ }).click();
    await expect(page.getByRole("region", { name: "河堤籃球場 A8" })).toContainText(
      "這裡暫時沒球可借",
    );

    await page.reload();
    await expect(page.getByRole("button", { name: "列表" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByRole("region", { name: "河堤籃球場 A8" })).toBeVisible();
  });

  test("另一位使用者借出一顆球，5 秒內地圖數字減 1（FR-2.4 AC）", async ({ page }) => {
    await page.goto("/");
    const a3 = marker(page, "A3").locator(".court-marker");
    await expect(a3).toHaveText("6");
    setBallStatus("B-C03-06", "BORROWED");
    try {
      // 最壞情況 = 輪詢間隔 5 秒（spec §3）＋一次請求與重繪的時間
      await expect(a3).toHaveText("5", { timeout: 7_000 });
    } finally {
      setBallStatus("B-C03-06", "AVAILABLE");
    }
  });

  test("球場詳情頁顯示球數與此場地的揪團", async ({ page }) => {
    await page.goto("/courts/C07");
    await expect(page.getByRole("heading", { level: 1, name: "河堤籃球場 A7" })).toBeVisible();
    await expect(page.getByText("4 / 4 人")).toBeVisible();
    await expect(page.getByText("已成團")).toBeVisible();

    await page.goto("/courts/C99");
    await expect(page.getByText(/404|找不到/)).toBeVisible();
  });
});
