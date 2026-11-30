import { expect, test, type Page } from "@playwright/test";
import { CLOCK_CACHE_WAIT_MS, kioskKey, setClockOffset } from "./db";
import { login } from "./helpers";

const MIN = 60_000;

const marker = (page: Page, label: string) =>
  page.locator(".leaflet-marker-icon", {
    has: page.locator(".court-label", { hasText: new RegExp(`^${label}$`) }),
  });

/** 讀 Kiosk 畫面上目前 QR 對應的 token（排除 previous） */
async function kioskToken(kiosk: Page, previous?: string): Promise<string> {
  const img = kiosk.locator("img[data-token]");
  if (previous) await expect(img).not.toHaveAttribute("data-token", previous, { timeout: 10_000 });
  const token = await img.getAttribute("data-token");
  if (!token) throw new Error("Kiosk 沒有顯示 QR");
  return token;
}

test.describe("Kiosk＋借還球＋付款（Phase 4）", () => {
  test("E2E-1 臨時借球（政大學生）：借球 → Kiosk 開格 → 地圖減 1 → 75 分鐘後還球 → NT$30 → 付款成功 → +3 點", async ({
    page,
    browser,
  }) => {
    // 含兩次等待時間快轉生效（各約 5.5 秒），比預設 30 秒長
    test.setTimeout(90_000);
    const kioskCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const kiosk = await kioskCtx.newPage();
    try {
      // 1. 地圖 C01（A1）可借 6 顆
      await page.goto("/");
      await expect(marker(page, "A1").locator(".court-marker")).toHaveText("6");

      // 2. 開 Kiosk 頁
      await kiosk.goto(`/kiosk/C01?key=${encodeURIComponent(kioskKey("C01"))}`);
      await expect(kiosk.getByRole("heading", { name: /用手機相機掃描/ })).toBeVisible();
      await expect(kiosk.getByTestId("short-code")).toHaveText(/^\d{3} \d{3}$/);
      await expect(kiosk.getByText(/\/scan 輸入代碼/)).toBeVisible();
      await expect(kiosk.getByRole("img", { name: /置物櫃：6 格有球/ })).toBeVisible();
      const token1 = await kioskToken(kiosk);

      // 3. 手機開啟 QR 網址：未登入 → 登入 → 回到掃碼頁 → 確認借球
      await page.goto(`/k/${token1}`);
      await expect(page).toHaveURL(/\/login\?next=%2Fk%2F/);
      await page.getByLabel("Email").fill("nccu@demo.test");
      await page.getByLabel("密碼").fill("demo1234");
      await page.getByRole("button", { name: "登入", exact: true }).click();
      await expect(page.getByRole("heading", { name: "在 A1 借球" })).toBeVisible();
      await expect(page.getByText("每 30 分鐘 NT$10")).toBeVisible();
      await page.getByRole("button", { name: "確認借球" }).click();
      await expect(page).toHaveURL(/\/borrow\/current\?opened=1/);
      await expect(page.getByText("借球成功！第 1 格已開啟，請取球。")).toBeVisible();
      await expect(page.getByRole("link", { name: "借用中" })).toBeVisible();

      // 4. Kiosk 顯示開格，並換新 QR
      await expect(kiosk.getByText("第 1 格已開啟")).toBeVisible({ timeout: 5_000 });
      await expect(kiosk.getByRole("img", { name: "置物櫃第 1 格已開啟" })).toBeVisible();
      await expect(kiosk.getByText("請取球")).toBeVisible();

      // 5. 地圖變 5 顆
      await page.goto("/");
      await expect(marker(page, "A1").locator(".court-marker")).toHaveText("5");

      // 6. 快轉 75 分鐘
      setClockOffset(75 * MIN);
      await page.waitForTimeout(CLOCK_CACHE_WAIT_MS);

      // 7. 掃碼還球（正常）
      // 快轉後 Kiosk 畫面最多 2 秒才換新 QR；直接向 Kiosk API 取「伺服器現在」的 QR，避免掃到快轉前的舊碼
      const res = await page.request.get(
        `/api/kiosk/C01?key=${encodeURIComponent(kioskKey("C01"))}`,
      );
      const token2 = ((await res.json()) as { token: string }).token;
      expect(token2).not.toBe(token1);
      await page.goto(`/k/${token2}`);
      await expect(page.getByRole("heading", { name: "在 A1 還球" })).toBeVisible();
      await expect(page.getByText("NT$30")).toBeVisible();
      await page.getByText("正常", { exact: true }).click();
      await page.getByRole("button", { name: "確認還球" }).click();

      // 8. 付款頁 NT$30 → 模擬付款成功
      await expect(page).toHaveURL(/\/pay\/.+returned=1/, { timeout: 20_000 });
      await expect(page.getByText("第 1 格已開啟，請放入球並關上格門。")).toBeVisible();
      // 還球後頂部列的「借用中」立即消失
      await expect(page.getByRole("link", { name: "借用中" })).toBeHidden();
      await expect(page.getByText(/點數 \+3/)).toBeVisible();
      await expect(page.getByText("3 單位 × NT$10")).toBeVisible();
      await expect(page.getByLabel("應付金額").or(page.getByText("NT$30").last())).toBeVisible();
      await page.getByRole("button", { name: "模擬付款成功" }).click();
      await expect(page.getByRole("heading", { name: "球還好了，付款完成" })).toBeVisible();
      await expect(page.getByText("已放回 A1 第 1 格，記得關上格門")).toBeVisible();

      await expect(kiosk.getByText("請放入球，並關上格門")).toBeVisible({ timeout: 5_000 });

      // 9. 個人頁：點數 120 → 123；信用已是上限 100
      await page.goto("/me");
      await expect(page.getByRole("definition").filter({ hasText: /^123兌換$/ })).toBeVisible();
      await expect(page.getByText("已歸還").first()).toBeVisible();
    } finally {
      setClockOffset(0);
      await page.waitForTimeout(CLOCK_CACHE_WAIT_MS);
      await kioskCtx.close();
    }
  });

  test("用 6 碼代碼進入掃碼頁；錯誤代碼顯示原因", async ({ page, browser }) => {
    const kioskCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const kiosk = await kioskCtx.newPage();
    try {
      await kiosk.goto(`/kiosk/C02?key=${encodeURIComponent(kioskKey("C02"))}`);
      const code = (await kiosk.getByTestId("short-code").getAttribute("data-code"))!;

      // player5：一般會員、沒有借用中的球（general 可能已在 auth 測試完成政大驗證）
      await login(page, "player5@demo.test", undefined, "/scan");
      await page.getByLabel("6 位數代碼").fill("000000" === code ? "111111" : "000000");
      await page.getByRole("button", { name: "下一步" }).click();
      await expect(page.getByText("代碼不對或已過期")).toBeVisible();

      await page.getByLabel("6 位數代碼").fill(code);
      await page.getByRole("button", { name: "下一步" }).click();
      await expect(page).toHaveURL(/\/k\//);
      await expect(page.getByRole("heading", { name: "在 A2 借球" })).toBeVisible();
      await expect(page.getByText("每 30 分鐘 NT$20")).toBeVisible();
    } finally {
      await kioskCtx.close();
    }
  });

  test("回報球有問題 → 免費取消 → 改借另一顆", async ({ page, browser }) => {
    const kioskCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const kiosk = await kioskCtx.newPage();
    try {
      await kiosk.goto(`/kiosk/C06?key=${encodeURIComponent(kioskKey("C06"))}`);
      await login(page, "player6@demo.test");
      await expect(page).toHaveURL(/\/$/);
      await page.goto(`/k/${await kioskToken(kiosk)}`);
      await page.getByRole("button", { name: "確認借球" }).click();
      await expect(page.getByText("第 1 格已開啟，請取球")).toBeVisible();

      await page.getByRole("button", { name: "這顆球有問題" }).click();
      await page.getByText("漏氣", { exact: true }).click();
      await page.getByRole("button", { name: "送出回報" }).click();
      await expect(page.getByRole("heading", { name: "已免費取消這次借用" })).toBeVisible();
      await expect(page.getByText("第 1 格已開啟，請把球放回去。")).toBeVisible();
      await expect(kiosk.getByText("請放入球，並關上格門")).toBeVisible({ timeout: 5_000 });

      await page.getByRole("button", { name: "改借另一顆" }).click();
      await expect(page.getByText("第 2 格已開啟，請取球")).toBeVisible();
    } finally {
      await kioskCtx.close();
    }
  });

  test("停權且有欠款的帳號掃碼借球被拒，並顯示原因（欠款優先）", async ({ page, browser }) => {
    const kioskCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const kiosk = await kioskCtx.newPage();
    try {
      await kiosk.goto(`/kiosk/C03?key=${encodeURIComponent(kioskKey("C03"))}`);
      await login(page, "suspended@demo.test");
      await page.goto(`/k/${await kioskToken(kiosk)}`);
      await expect(page.getByRole("heading", { name: "現在不能借球" })).toBeVisible();
      await expect(page.getByText(/你還有 NT\$240 未付款/)).toBeVisible();
      await expect(page.getByRole("link", { name: "去付款" })).toBeVisible();
    } finally {
      await kioskCtx.close();
    }
  });

  test("失效的 QR 顯示請重新掃描；Kiosk 金鑰錯誤無法啟動", async ({ page }) => {
    await login(page, "general@demo.test");
    await page.goto("/k/this-token-does-not-exist-123456");
    await expect(page.getByRole("heading", { name: "QR Code 已失效，請重新掃描" })).toBeVisible();

    await page.goto("/kiosk/C01?key=wrong");
    await expect(page.getByRole("heading", { name: "置物櫃無法啟動" })).toBeVisible();
    const api = await page.request.get("/api/kiosk/C01?key=wrong");
    expect(api.status()).toBe(403);
  });
});
