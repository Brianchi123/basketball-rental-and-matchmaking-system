import { expect, test, type Page } from "@playwright/test";
import { closeActiveBorrows, kioskKey, notificationCount } from "./db";
import { login } from "./helpers";

const MIN = 60_000;

/** 台北時間的 datetime-local 字串（精確到分鐘，秒數捨去） */
function taipeiLocal(ms: number): string {
  const d = new Date(ms + 8 * 60 * MIN);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

const marker = (page: Page, label: string) =>
  page
    .locator(".leaflet-marker-icon", {
      has: page.locator(".court-label", { hasText: new RegExp(`^${label}$`) }),
    })
    .locator(".court-marker");

async function newMember(browser: import("@playwright/test").Browser, email: string, url: string) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await login(page, email, undefined, url);
  return { ctx, page };
}

test.describe("保留球（Phase 7）", () => {
  test("E2E-2 揪團＋保留球：發起 C03 30 分鐘後 4 人團（勾選保留）→ 3 人加入成團 → 快轉 15 分鐘＋排程 → 全員收到保留通知、A3 可借 −1 → 成員掃碼領取保留球", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    // B＝控衛阿哲（player4）：種子資料讓他手上有 A10 的球，先標成已歸還，才能領保留球
    const members = ["player4@demo.test", "player1@demo.test", "player3@demo.test"];
    closeActiveBorrows(members[0]);
    const organizer = "general@demo.test";
    const adminCtx = await browser.newContext();
    const admin = await adminCtx.newPage();
    const opened: { ctx: import("@playwright/test").BrowserContext; page: Page }[] = [];
    try {
      // 0. 記下 A3 目前可借數（其他測試可能改過 C03 的球）
      await page.goto("/");
      const before = Number(await marker(page, "A3").textContent());

      // 1. A 發起揪團：C03、30 分鐘後、成團 4 人、勾選保留
      await login(page, organizer, undefined, "/groups/new?court=C03");
      await expect(page.getByLabel("球場")).toHaveValue("C03");
      await page.getByLabel("開始時間").fill(taipeiLocal(Date.now() + 30 * MIN));
      await page.getByText("1 小時", { exact: true }).click();
      await page.getByLabel("成團人數").fill("4");
      await page.getByText("希望保留球", { exact: true }).click();
      await page.getByRole("button", { name: "發起揪團" }).click();
      await expect(page).toHaveURL(/\/groups\/[^/?]+\?created=1/, { timeout: 20_000 });
      const url = new URL(page.url()).pathname;
      const reserve = page.getByRole("region", { name: "保留球" });
      await expect(reserve).toContainText(/成團後，系統會在開打前 15 分鐘/);

      // 2. B、C、D 加入 → 已成團
      for (const email of members) {
        const m = await newMember(browser, email, url);
        opened.push(m);
        await m.page.getByRole("button", { name: "加入揪團" }).click();
        await expect(m.page.getByText("加入成功，到時候球場見！")).toBeVisible();
      }
      await expect(page.getByText("額滿", { exact: true })).toBeVisible({ timeout: 7_000 });

      // 3. 管理者快轉 15 分鐘（快轉後立即執行排程）
      await login(admin, "admin@demo.test", undefined, "/admin/dev");
      await admin.getByLabel("自訂").fill("15");
      await admin.getByRole("button", { name: "快轉", exact: true }).click();
      // 快轉會等正在執行的那一輪排程跑完，給較長時間
      await expect(admin.getByText("已快轉 15 分鐘")).toBeVisible({ timeout: 20_000 });

      // 4. 全員收到保留通知；詳情頁顯示保留中；A3 可借 −1
      for (const email of [organizer, ...members]) {
        expect(notificationCount(email, "RESERVATION_CREATED")).toBe(1);
      }
      await expect(reserve).toContainText(
        /已替團隊保留 1 顆球，請在 \d{2}:\d{2} 前到置物櫃掃碼領取/,
        {
          timeout: 10_000,
        },
      );
      await page.goto("/");
      await expect(marker(page, "A3")).toHaveText(String(before - 1));

      // 5. B 在 C03 掃碼 → 領取保留球流程 → 確認領取
      const b = opened[0].page;
      const res = await b.request.get(`/api/kiosk/C03?key=${encodeURIComponent(kioskKey("C03"))}`);
      const token = ((await res.json()) as { token: string }).token;
      await b.goto(`/k/${token}`);
      await expect(b.getByRole("heading", { name: "領取保留球 · A3" })).toBeVisible();
      await expect(b.getByText("你的揪團在這裡保留了一顆球，由你領取並負責歸還。")).toBeVisible();
      await b.getByRole("button", { name: "確認領取" }).click();
      await expect(b).toHaveURL(/\/borrow\/current\?opened=\d+&claimed=1/);

      // 領走後詳情頁顯示已領取；可借數維持 −1（保留轉成借出）
      await b.goto(url);
      await expect(b.getByRole("region", { name: "保留球" })).toContainText(
        "保留的球已經有成員領走了",
      );
      await page.goto("/");
      await expect(marker(page, "A3")).toHaveText(String(before - 1));
    } finally {
      await admin.goto("/admin/dev");
      await admin.getByRole("button", { name: "回到真實時間" }).click();
      await expect(admin.getByText(/已回到真實時間/)).toBeVisible({ timeout: 20_000 });
      for (const m of opened) await m.ctx.close();
      await adminCtx.close();
    }
  });
});
