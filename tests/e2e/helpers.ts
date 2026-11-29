import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { E2E_OUTBOX } from "../../playwright.config";

export const DEMO_PASSWORD = "demo1234";

export async function login(page: Page, email: string, password = DEMO_PASSWORD, next?: string) {
  await page.goto(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("密碼").fill(password);
  await page.getByRole("button", { name: "登入", exact: true }).click();
}

/** 從 E2E 寄信檔取得寄給 to 的最新驗證碼。 */
export async function latestCodeFor(to: string): Promise<string> {
  let code: string | undefined;
  await expect
    .poll(async () => {
      const raw = await readFile(path.resolve(__dirname, "../..", E2E_OUTBOX), "utf8").catch(
        () => "",
      );
      const mails = raw
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as { to: string; text: string })
        .filter((m) => m.to === to);
      code = mails.at(-1)?.text.match(/\d{6}/)?.[0];
      return code;
    })
    .toBeTruthy();
  return code!;
}
