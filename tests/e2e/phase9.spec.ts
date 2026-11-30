import { expect, test } from "@playwright/test";
import { notificationCount } from "./db";
import { login } from "./helpers";

const MIN = 60_000;

function taipeiLocal(ms: number): string {
  const d = new Date(ms + 8 * 60 * MIN);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

test.describe("加分功能（Phase 9）", () => {
  test("降雨提醒：開發工具設定降雨機率 80% → 3 小時內開打的揪團成員收到通知、揪團頁顯示提示", async ({
    page,
    browser,
  }) => {
    test.setTimeout(90_000);
    const adminCtx = await browser.newContext();
    const admin = await adminCtx.newPage();
    try {
      // 發起一個 1 小時後開打的團
      await login(page, "warn@demo.test", undefined, "/groups/new?court=C08");
      await page.getByLabel("開始時間").fill(taipeiLocal(Date.now() + 60 * MIN));
      await page.getByText("1 小時", { exact: true }).click();
      await page.getByRole("button", { name: "發起揪團" }).click();
      await expect(page).toHaveURL(/\/groups\/[^/?]+\?created=1/, { timeout: 20_000 });
      await expect(page.getByText(/開打時的降雨機率/)).toHaveCount(0);

      await login(admin, "admin@demo.test", undefined, "/admin/dev");
      await admin.getByLabel("降雨機率（%）").fill("80");
      await admin.getByRole("button", { name: "設定並執行排程" }).click();
      await expect(admin.getByText(/假降雨機率設為 80%/)).toBeVisible();

      await page.reload();
      await expect(
        page.getByText("開打時的降雨機率 80%，出門前看一下天氣；要改期可以和團友討論。"),
      ).toBeVisible();
      expect(notificationCount("warn@demo.test", "RAIN_ALERT")).toBe(1);
    } finally {
      await admin.goto("/admin/dev");
      await admin.getByLabel("降雨機率（%）").fill("0");
      await admin.getByRole("button", { name: "設定並執行排程" }).click();
      await expect(admin.getByText(/假降雨機率設為 0%/)).toBeVisible();
      await adminCtx.close();
    }
  });

  test("徽章：個人頁顯示已獲得與未獲得的徽章及進度", async ({ page }) => {
    await login(page, "player1@demo.test", undefined, "/me");
    const badges = page.getByRole("region", { name: /徽章/ });
    await expect(badges.getByText("初次借球（已獲得）")).toBeVisible();
    await expect(
      badges.getByText("揪團王（已獲得）").or(badges.getByText("揪團王（未獲得）")),
    ).toBeVisible();
    await expect(badges.getByText(/\d+ \/ 10/).first()).toBeVisible();
  });
});
