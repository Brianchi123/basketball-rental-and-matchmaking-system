import { expect, test } from "@playwright/test";

test("首頁可開啟並顯示繁體中文標題", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/球場/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
