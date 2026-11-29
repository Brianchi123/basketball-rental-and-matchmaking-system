import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
// 由 playwright.config.ts 的 webServer 指令在啟動 dev server「之前」執行
// （Playwright 會先啟動 webServer 才跑 globalSetup，所以不能放在 globalSetup）。
const E2E_DATABASE_URL = process.env.DATABASE_URL ?? "file:./e2e.db";
const E2E_OUTBOX = process.env.EMAIL_OUTBOX_PATH ?? ".outbox/e2e-emails.jsonl";

/** E2E 使用獨立的 e2e.db：每次重建、套用 migration、載入種子資料，不動 dev.db。 */
function prepare() {
  const root = path.resolve(__dirname, "../..");
  if (!E2E_DATABASE_URL.startsWith("file:")) throw new Error("E2E 只支援 SQLite file: URL");
  const dbFile = path.resolve(root, E2E_DATABASE_URL.slice("file:".length));
  // 防呆：只允許刪除專案內、檔名含 e2e 的資料庫（不會誤刪 dev.db）
  if (!dbFile.startsWith(root) || !path.basename(dbFile).includes("e2e")) {
    throw new Error(`拒絕刪除非 E2E 資料庫：${dbFile}`);
  }
  for (const suffix of ["", "-journal", "-wal", "-shm"]) rmSync(dbFile + suffix, { force: true });
  rmSync(path.join(root, E2E_OUTBOX), { force: true });
  const env = { ...process.env, DATABASE_URL: E2E_DATABASE_URL };
  execSync("npx prisma migrate deploy", { cwd: root, env, stdio: "pipe" });
  execSync("npx prisma db seed", { cwd: root, env, stdio: "pipe" });
}

prepare();
