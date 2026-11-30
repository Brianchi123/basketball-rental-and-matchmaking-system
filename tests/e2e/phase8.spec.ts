import { expect, test, type Browser, type Page } from "@playwright/test";
import { kioskKey, notificationCount } from "./db";
import { login } from "./helpers";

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

async function borrowAndReturn(phone: Page, kiosk: Page, previous?: string) {
  const t1 = await token(kiosk, previous);
  await phone.goto(`/k/${t1}`);
  await phone.getByRole("button", { name: "確認借球" }).click();
  await expect(phone.getByText(/第 \d 格已開啟，請取球/)).toBeVisible();
  const t2 = await token(kiosk, t1);
  await phone.goto(`/k/${t2}`);
  await phone.getByText("正常", { exact: true }).click();
  await phone.getByRole("button", { name: "確認還球" }).click();
  await expect(phone).toHaveURL(/\/pay\//, { timeout: 20_000 });
  return t2;
}

test.describe("通知＋人潮回報＋點數兌換（Phase 8）", () => {
  test("E2E-6 人潮回報與兌換：剛還球回報 A1「擁擠」→ +5 點 → 地圖 A1 顯示擁擠並推薦附近 → 兌換折價券 → 下次付款使用", async ({
    page,
    browser,
  }) => {
    test.setTimeout(150_000);
    const kiosk = await openKiosk(browser, "C01");
    try {
      await login(page, "nccu@demo.test");
      const used = await borrowAndReturn(page, kiosk.page);
      await page.getByRole("button", { name: "模擬付款成功" }).click();
      await expect(page.getByRole("heading", { name: /付款完成/ })).toBeVisible();

      // 通知中心：借球成功、付款成功；鈴鐺有未讀數
      await expect(page.getByRole("link", { name: /^通知（\d+ 則未讀）$/ })).toBeVisible();
      await page.getByRole("link", { name: /^通知/ }).click();
      await expect(page.getByRole("heading", { name: "通知", exact: true })).toBeVisible();
      await expect(page.getByText("付款成功").first()).toBeVisible();
      await expect(page.getByText("借球成功").first()).toBeVisible();
      await page.getByRole("button", { name: "全部標為已讀" }).click();
      await expect(page.getByText("都看過了")).toBeVisible();
      await expect(page.getByRole("link", { name: "通知", exact: true })).toBeVisible();

      // 回報人潮：剛在這裡借還過 → +5 點
      await page.goto("/courts/C01");
      const crowd = page.getByRole("region", { name: "回報人潮" });
      await crowd.getByText("擁擠", { exact: true }).click();
      await crowd.getByRole("button", { name: "送出回報" }).click();
      await expect(crowd.getByText(/謝謝回報「擁擠」！\+5 點/)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(/擁擠 · 剛剛回報/)).toBeVisible();

      // 再回報一次：60 分鐘內不計點，但回報成功
      await crowd.getByText("滿場", { exact: true }).click();
      await crowd.getByRole("button", { name: "送出回報" }).click();
      await expect(
        crowd.getByText(/已回報「滿場」，本次不計點（這個球場 60 分鐘內已經計過點）/),
      ).toBeVisible();

      // 地圖：A1 顯示人很多並推薦附近球場
      await page.goto("/?court=C01");
      const sheet = page.getByRole("region", { name: "河堤籃球場 A1" });
      await expect(sheet.getByText(/A1 現在人很多，附近可以去/)).toBeVisible();

      // 兌換折價券
      await page.goto("/rewards");
      await expect(page.getByRole("heading", { name: "點數兌換" })).toBeVisible();
      await page
        .getByRole("listitem")
        .filter({ hasText: "NT$10 折價券" })
        .getByRole("button", { name: "50 點兌換" })
        .click();
      await expect(page.getByText(/兌換成功！NT\$10 折價券可用到/)).toBeVisible();
      await expect(
        page.getByRole("region", { name: /我的優惠券/ }).getByText("NT$10 折價券"),
      ).toBeVisible();

      // 下次付款使用：NT$10 全額折抵
      await borrowAndReturn(page, kiosk.page, used);
      await page.getByText("NT$10 折價券").click();
      await page.getByRole("button", { name: "完成（不用付款）" }).click();
      await expect(page.getByRole("heading", { name: /付款完成/ })).toBeVisible();
      await expect(page.getByText(/已用 NT\$10 折價券/)).toBeVisible();
      expect(notificationCount("nccu@demo.test", "PAYMENT_PAID")).toBeGreaterThanOrEqual(2);
    } finally {
      await kiosk.ctx.close();
    }
  });
});
