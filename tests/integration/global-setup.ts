import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";

/** 整合測試開始前：刪除舊的 test.db 並套用所有 migration。 */
export default function setup() {
  const root = path.resolve(__dirname, "../..");
  for (const f of ["test.db", "test.db-journal", "test.db-wal", "test.db-shm"])
    rmSync(path.join(root, f), { force: true });
  execSync("npx prisma migrate deploy", {
    cwd: root,
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
    stdio: "pipe",
  });
}
