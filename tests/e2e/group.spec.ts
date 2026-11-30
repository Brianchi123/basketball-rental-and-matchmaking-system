import { expect, test } from "@playwright/test";
import { notificationCount } from "./db";
import { login } from "./helpers";

/** 種子資料：C07（河堤籃球場 A7）2 天後的強度高團，成員 控衛阿哲／三分射手／快攻小飛／籃板王，場邊報隊 週末球友、路過小明 */
async function openSeedFullGroup(page: import("@playwright/test").Page) {
  await page.goto("/groups?court=C07");
  await page
    .getByRole("link", { name: /河堤籃球場 A7/ })
    .first()
    .click();
  // 第一次開啟詳情頁時 dev server 需要編譯，給較長時間
  await expect(page).toHaveURL(/\/groups\/[^/?]+$/, { timeout: 20_000 });
}

test.describe("揪團＋候補（Phase 6）", () => {
  test("E2E-3 場邊報隊遞補：額滿 4/4 + 報隊 → 成員退出 → 報隊第 1 位自動遞補並收到通知", async ({
    page,
    browser,
  }) => {
    await login(page, "player3@demo.test");
    await openSeedFullGroup(page);
    await expect(page.getByText("額滿", { exact: true })).toBeVisible();
    await expect(page.getByText("場邊報隊 2").first()).toBeVisible();
    await expect(page.getByText("你已加入")).toBeVisible();

    await page.getByRole("button", { name: "退出揪團" }).click();
    await page.getByRole("button", { name: "確定退出" }).click();
    await expect(page.getByText("已退出。")).toBeVisible();

    // 週末球友（報隊第 1 位）遞補，人數維持 4/4、仍額滿
    const members = page.getByRole("region", { name: "人數與操作" });
    await expect(members).toContainText(/4\s*\/ 4 人/);
    const list = page.locator("section", { has: page.getByRole("heading", { name: /^成員/ }) });
    await expect(list.getByText("週末球友")).toBeVisible();
    await expect(list.getByText("快攻小飛")).toHaveCount(0);
    await expect(page.getByText("額滿", { exact: true })).toBeVisible();
    expect(notificationCount("player6@demo.test", "GROUP_PROMOTED")).toBe(1);

    // 遞補者自己看到「你已加入」
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p6 = await ctx.newPage();
    await login(p6, "player6@demo.test", undefined, page.url().replace(/^https?:\/\/[^/]+/, ""));
    await expect(p6.getByText("你已加入")).toBeVisible();
    await ctx.close();
  });

  test("發起揪團（含保留球說明）→ 另一人加入 → 成團；退出後回到招募中", async ({
    page,
    browser,
  }) => {
    await login(page, "player2@demo.test", undefined, "/groups/new?court=C10");
    await expect(page.getByLabel("球場")).toHaveValue("C10");
    await expect(
      page.getByText(
        /系統會在開打前 15 分鐘嘗試替團隊保留 1 顆球，保留到開打後 15 分鐘。需已成團、發起人信用 ≥ 80/,
      ),
    ).toBeVisible();
    // 開始時間預設在 30 分鐘後；改成 2 天後避免與其他團重疊
    const start = await page.getByLabel("開始時間").inputValue();
    const d = new Date(`${start}:00+08:00`);
    d.setDate(d.getDate() + 3);
    const pad = (n: number) => String(n).padStart(2, "0");
    const local = new Date(d.getTime() + 8 * 3600_000);
    await page
      .getByLabel("開始時間")
      .fill(
        `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}T${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`,
      );
    await page.getByText("1.5 小時").click();
    await page.getByLabel("成團人數").fill("2");
    await page.getByLabel("備註（選填）").fill("E2E 測試團");
    await page.getByText("希望保留球", { exact: true }).click();
    await page.getByRole("button", { name: "發起揪團" }).click();

    await expect(page).toHaveURL(/\/groups\/[^/?]+\?created=1/);
    await expect(page.getByText("揪團建立好了！")).toBeVisible();
    await expect(page.getByText("招募中")).toBeVisible();
    await expect(page.getByText("差 1 人成團")).toBeVisible();
    const url = page
      .url()
      .replace(/^https?:\/\/[^/]+/, "")
      .replace(/\?.*$/, "");

    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const other = await ctx.newPage();
    await login(other, "nccu@demo.test", undefined, url);
    await other.getByRole("button", { name: "加入揪團" }).click();
    await expect(other.getByText("加入成功，到時候球場見！")).toBeVisible();
    await expect(other.getByText("額滿", { exact: true })).toBeVisible();
    // 發起人頁面 5 秒內更新
    await expect(page.getByText("額滿", { exact: true })).toBeVisible({ timeout: 7_000 });
    expect(notificationCount("player2@demo.test", "GROUP_FULL")).toBeGreaterThanOrEqual(1);

    await other.getByRole("button", { name: "退出揪團" }).click();
    await other.getByRole("button", { name: "確定退出" }).click();
    await expect(other.getByText("已退出。")).toBeVisible();
    await expect(other.getByText("招募中")).toBeVisible();
    await ctx.close();
  });

  test("列表可依程度與球場篩選，網址保留篩選條件", async ({ page }) => {
    await login(page, "general@demo.test", undefined, "/groups");
    await page.getByLabel("程度").selectOption("ADVANCED");
    await expect(page).toHaveURL(/level=ADVANCED/);
    const cards = page.getByRole("listitem");
    await expect(cards.first()).toContainText("強度高");
    for (const t of await cards.allTextContents()) expect(t).toContain("強度高");

    await page.getByLabel("程度").selectOption("");
    await page.getByLabel("球場").selectOption("C05");
    await expect(page).toHaveURL(/court=C05/);
    await expect(
      page
        .getByRole("link", { name: /河堤籃球場 A5/ })
        .or(page.getByText(/目前沒有符合的揪團/))
        .first(),
    ).toBeVisible();
  });
});
