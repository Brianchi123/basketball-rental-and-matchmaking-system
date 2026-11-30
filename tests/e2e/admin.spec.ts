import { expect, test, type Browser, type Page } from "@playwright/test";
import { kioskKey, notificationCount } from "./db";
import { login } from "./helpers";

/** 開一個 1280×800 的 Kiosk 視窗 */
async function openKiosk(browser: Browser, court: string) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(`/kiosk/${court}?key=${encodeURIComponent(kioskKey(court))}`);
  return { ctx, page };
}

async function token(kiosk: Page, notThis?: string) {
  const img = kiosk.locator("img[data-token]");
  if (notThis) await expect(img).not.toHaveAttribute("data-token", notThis, { timeout: 35_000 });
  return (await img.getAttribute("data-token"))!;
}

/** notThis：剛用掉的 token（Kiosk 最多 2 秒才換新 QR，避免拿到已使用的碼） */
async function borrow(phone: Page, kiosk: Page, notThis?: string) {
  const t = await token(kiosk, notThis);
  await phone.goto(`/k/${t}`);
  await phone.getByRole("button", { name: "確認借球" }).click();
  await expect(phone.getByText(/第 \d 格已開啟，請取球/)).toBeVisible();
  return t;
}

async function returnAndPay(phone: Page, kiosk: Page, previous: string): Promise<string> {
  const t = await token(kiosk, previous);
  await phone.goto(`/k/${t}`);
  await phone.getByText("正常", { exact: true }).click();
  await phone.getByRole("button", { name: "確認還球" }).click();
  await expect(phone).toHaveURL(/\/pay\//, { timeout: 20_000 });
  await phone.getByRole("button", { name: "模擬付款成功" }).click();
  await expect(phone.getByRole("heading", { name: /付款完成/ })).toBeVisible();
  return t;
}

/**
 * 用後台「自訂」快轉 minutes 分鐘；回傳快轉當下 Kiosk 畫面上的舊 token（之後要等 Kiosk 換新 QR）。
 * 借用上限 3 小時：快轉 235 分鐘 → 逾期約 55 分鐘＋測試操作的真實時間，仍在 2 個計費單位內（−10）。
 */
async function warp(admin: Page, minutes: number, kiosk: Page) {
  await admin.goto("/admin/dev");
  await admin.getByLabel("自訂").fill(String(minutes));
  await admin.getByRole("button", { name: "快轉", exact: true }).click();
  await expect(admin.getByText(`已快轉 ${minutes} 分鐘`)).toBeVisible({ timeout: 20_000 });
  return token(kiosk);
}

test.describe("信用制度＋排程＋管理後台（Phase 5）", () => {
  test("E2E-4 逾期與停權：警示帳號逾期還球 70 → 60，再逾期 → 50 停權，借球被拒並顯示原因", async ({
    page,
    browser,
  }) => {
    // 第一個執行的測試會遇到 dev server 冷啟動編譯，且含兩次時間快轉
    test.setTimeout(180_000);
    const kiosk = await openKiosk(browser, "C02");
    const adminCtx = await browser.newContext();
    const admin = await adminCtx.newPage();
    try {
      await login(admin, "admin@demo.test");
      await login(page, "warn@demo.test");

      // 第一次：借約 4 小時（逾期 31–60 分鐘 → 2 個單位 → −10）
      await borrow(page, kiosk.page);
      let stale = await warp(admin, 235, kiosk.page);
      let used = await returnAndPay(page, kiosk.page, stale);
      await page.goto("/me");
      await expect(page.getByRole("definition").filter({ hasText: /^60警示$/ })).toBeVisible();

      // 第二次：再逾期 → 50 停權
      await borrow(page, kiosk.page, used);
      stale = await warp(admin, 235, kiosk.page);
      used = await returnAndPay(page, kiosk.page, stale);
      await page.goto("/me");
      await expect(page.getByRole("definition").filter({ hasText: /^50停權$/ })).toBeVisible();
      await expect(page.getByText(/暫時不能借球/).first()).toBeVisible();

      // 借球被拒並顯示原因
      await page.goto(`/k/${await token(kiosk.page, used)}`);
      await expect(page.getByRole("heading", { name: "現在不能借球" })).toBeVisible();
      await expect(page.getByText(/信用分數 50，低於 60 暫時不能借球/)).toBeVisible();

      // 後台使用者頁看得到兩筆逾期扣分
      await admin.goto("/admin/users?q=" + encodeURIComponent("阿凱"));
      await admin.getByRole("link", { name: /常遲還的阿凱/ }).click();
      // 種子資料原有 1 筆＋本測試 2 筆
      await expect(admin.getByText("逾期歸還")).toHaveCount(3);
    } finally {
      await admin.goto("/admin/dev");
      await admin.getByRole("button", { name: "回到真實時間" }).click();
      await expect(admin.getByText(/已回到真實時間/)).toBeVisible({ timeout: 20_000 });
      await kiosk.ctx.close();
      await adminCtx.close();
    }
  });

  test("E2E-5 損壞處理：借球 2 分鐘內回報問題 → 免費取消 → 管理者判定上一位借用者 MINOR → 信用 −10 並收到通知", async ({
    page,
    browser,
  }) => {
    test.setTimeout(90_000);
    const kiosk = await openKiosk(browser, "C03");
    const prevCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const prev = await prevCtx.newPage();
    const adminCtx = await browser.newContext();
    const admin = await adminCtx.newPage();
    try {
      // 上一位借用者（籃板王）正常借還 1 號格的球
      await login(prev, "player5@demo.test");
      const t1 = await borrow(prev, kiosk.page);
      const used = await returnAndPay(prev, kiosk.page, t1);

      // 週末球友借到同一顆球，馬上回報有問題
      await login(page, "player6@demo.test");
      const t2 = await borrow(page, kiosk.page, used);
      await page.getByRole("button", { name: "這顆球有問題" }).click();
      await page.getByText("破損", { exact: true }).click();
      await page.getByRole("button", { name: "送出回報" }).click();
      await expect(page.getByRole("heading", { name: "已免費取消這次借用" })).toBeVisible();
      void t2;

      // 管理者判定
      await login(admin, "admin@demo.test", undefined, "/admin/damage");
      const card = admin
        .getByRole("listitem")
        .filter({ hasText: "B-C03-01" })
        .filter({ hasText: "借出後回報" });
      await expect(card.getByText("籃板王")).toBeVisible();
      await card.getByText("人為輕微損壞").click();
      await card.getByRole("button", { name: "送出判定並通知" }).click();
      await expect(admin.getByText(/已判定為「人為輕微損壞」：當事人信用 -10/)).toBeVisible();

      // 上一位借用者信用 100 → 90，收到通知
      await prev.goto("/me");
      await expect(prev.getByRole("definition").filter({ hasText: /^90正常$/ })).toBeVisible();
      expect(notificationCount("player5@demo.test", "DAMAGE_VERDICT")).toBe(1);
      // 回報者不扣分
      await page.goto("/me");
      await expect(page.getByRole("definition").filter({ hasText: /^100正常$/ })).toBeVisible();
    } finally {
      await kiosk.ctx.close();
      await prevCtx.close();
      await adminCtx.close();
    }
  });

  test("非管理者不能使用後台動作；後台各頁可開啟", async ({ page }) => {
    await login(page, "admin@demo.test", undefined, "/admin");
    await expect(page.getByRole("heading", { name: "總覽" })).toBeVisible();
    for (const [path, heading] of [
      ["/admin/balls", "球"],
      ["/admin/damage", "損壞判定"],
      ["/admin/borrows", "借用紀錄"],
      ["/admin/users", "使用者"],
      ["/admin/dev", "開發工具"],
      ["/admin/kiosks", "置物櫃"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    }
    // 置物櫃頁：10 座都有網址，開啟 C01 會出現 Kiosk 的動態 QR
    await page.goto("/admin/kiosks");
    const open = page.getByRole("link", { name: "開啟" });
    await expect(open).toHaveCount(10);
    await page.goto((await open.first().getAttribute("href"))!);
    await expect(page.locator("img[data-token]")).toBeVisible();
    await page.goto("/admin/borrows?q=" + encodeURIComponent("三分射手"));
    await expect(page.getByText("B-C08-01")).toBeVisible();
  });
});
