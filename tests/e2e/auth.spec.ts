import { expect, test } from "@playwright/test";
import { kioskKey } from "./db";
import { latestCodeFor, login } from "./helpers";

test.describe("帳號（Phase 2）", () => {
  test("註冊 → 個人頁 → 登出 → 再登入", async ({ page }) => {
    const stamp = Date.now().toString(36);
    const email = `e2e-${stamp}@example.com`;
    const nickname = `新球友${stamp.slice(-4)}`;

    await page.goto("/register");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("密碼").fill("password123");
    await page.getByLabel("暱稱").fill(nickname);
    await page.getByRole("button", { name: "建立帳號" }).click();

    await expect(page).toHaveURL(/\/me$/);
    await expect(page.getByRole("heading", { level: 1, name: nickname })).toBeVisible();
    await expect(page.getByText("信用分數")).toBeVisible();

    await page.getByRole("button", { name: "登出" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("link", { name: "登入" })).toBeVisible();

    await login(page, email, "password123");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("link", { name: nickname })).toBeVisible();
  });

  test("註冊時 email 或暱稱重複顯示錯誤", async ({ page }) => {
    await page.goto("/register");
    await page.getByLabel("Email").fill("general@demo.test");
    await page.getByLabel("密碼").fill("password123");
    await page.getByLabel("暱稱").fill("全新暱稱測試");
    await page.getByRole("button", { name: "建立帳號" }).click();
    await expect(page.getByText("這個 email 已經註冊過了")).toBeVisible();
    // 已填的 email 會保留
    await expect(page.getByLabel("Email")).toHaveValue("general@demo.test");
  });

  test("密碼錯誤顯示錯誤訊息", async ({ page }) => {
    await login(page, "general@demo.test", "wrong-password", undefined, { expectSuccess: false });
    await expect(page.getByRole("alert").filter({ hasText: "email 或密碼不對" })).toBeVisible();
  });

  test("未登入開啟會員頁 → 導向登入，登入後回到原頁", async ({ page }) => {
    await page.goto("/me");
    await expect(page).toHaveURL(/\/login\?next=%2Fme/);
    await page.getByLabel("Email").fill("general@demo.test");
    await page.getByLabel("密碼").fill("demo1234");
    await page.getByRole("button", { name: "登入", exact: true }).click();
    await expect(page).toHaveURL(/\/me$/);
  });

  test("一般會員不能進管理後台；管理者可以", async ({ page }) => {
    await login(page, "general@demo.test", undefined, "/admin");
    await expect(page.getByRole("heading", { name: "這裡只有管理者能進來" })).toBeVisible();

    await page.context().clearCookies();
    await login(page, "admin@demo.test", undefined, "/admin");
    await expect(page.getByRole("heading", { level: 1, name: "總覽" })).toBeVisible();
  });

  test("停權帳號的個人頁顯示停權說明與欠款", async ({ page }) => {
    await login(page, "suspended@demo.test", undefined, "/me");
    await expect(page.getByText("停權", { exact: true })).toBeVisible();
    await expect(page.getByText(/還有 NT\$\d+ 未付款/)).toBeVisible();
  });

  test("E2E-7 政大驗證：非政大信箱被拒 → 取得驗證碼 → 驗證成功 +20 點 → 費率變為 NT$10", async ({
    page,
  }) => {
    await login(page, "general@demo.test", undefined, "/me/verify-nccu");
    await expect(page.getByRole("heading", { name: "政大驗證" })).toBeVisible();

    await page.getByLabel("政大信箱").fill("someone@gmail.com");
    await page.getByRole("button", { name: "寄驗證碼" }).click();
    await expect(page.getByText("請輸入 @nccu.edu.tw 結尾的政大信箱")).toBeVisible();

    const nccu = "e2e-general@nccu.edu.tw";
    await page.getByLabel("政大信箱").fill(nccu);
    await page.getByRole("button", { name: "寄驗證碼" }).click();
    await expect(page.getByRole("heading", { name: "輸入驗證碼" })).toBeVisible();
    await expect(page.getByText("驗證碼寄出去了")).toBeVisible();

    await page.getByLabel("6 位數驗證碼").fill(await latestCodeFor(nccu));
    await page.getByRole("button", { name: "確認驗證" }).click();
    await expect(page.getByText("已完成驗證")).toBeVisible();
    await expect(page.getByText(/驗證成功！已加 20 點/)).toBeVisible();

    await page.goto("/me");
    await expect(page.getByText("政大", { exact: true })).toBeVisible();
    await expect(page.getByRole("definition").filter({ hasText: /^20兌換$/ })).toBeVisible();

    // 費率變為政大會員 NT$10（掃置物櫃 QR 的借球確認頁）
    const res = await page.request.get(`/api/kiosk/C06?key=${encodeURIComponent(kioskKey("C06"))}`);
    const token = ((await res.json()) as { token: string }).token;
    await page.goto(`/k/${token}`);
    await expect(page.getByText("每 30 分鐘 NT$10")).toBeVisible();
  });
});
