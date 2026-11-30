import Database from "better-sqlite3";

/**
 * 直接讀寫 e2e.db（Playwright 以 CJS 載入，不能用 ESM 的 Prisma client）。
 * 只在 E2E 測試使用。
 */
function withDb<T>(fn: (db: Database.Database) => T): T {
  const db = new Database("e2e.db");
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

export function kioskKey(courtCode: string): string {
  return withDb((db) => {
    const row = db.prepare('SELECT "kioskKey" FROM "Court" WHERE "code" = ?').get(courtCode) as
      { kioskKey: string } | undefined;
    if (!row) throw new Error(`找不到球場 ${courtCode}`);
    return row.kioskKey;
  });
}

export function setBallStatus(code: string, status: string) {
  withDb((db) => db.prepare('UPDATE "Ball" SET "status" = ? WHERE "code" = ?').run(status, code));
}

/** 時間快轉（伺服器的 clock 快取 5 秒，呼叫後要等一下才生效）。 */
export function setClockOffset(ms: number) {
  withDb((db) =>
    db
      .prepare(
        `INSERT INTO "AppSetting" ("key", "value") VALUES ('clockOffsetMs', ?)
         ON CONFLICT("key") DO UPDATE SET "value" = excluded."value"`,
      )
      .run(String(ms)),
  );
}

/** clock 快取 TTL（src/config/rules.ts CLOCK.OFFSET_CACHE_TTL_MS）＋餘裕 */
export const CLOCK_CACHE_WAIT_MS = 5_500;

export function notificationCount(email: string, type: string): number {
  return withDb((db) => {
    const row = db
      .prepare(
        'SELECT COUNT(*) AS n FROM "Notification" n JOIN "User" u ON u."id" = n."userId" WHERE u."email" = ? AND n."type" = ?',
      )
      .get(email, type) as { n: number };
    return row.n;
  });
}

/** 測試前置：把某人借用中的球直接標成已歸還（種子資料讓 player1～4 都有借用中的球）。 */
export function closeActiveBorrows(email: string) {
  withDb((db) => {
    const rows = db
      .prepare(
        `SELECT b."id", b."ballId" FROM "Borrow" b JOIN "User" u ON u."id" = b."userId"
         WHERE u."email" = ? AND b."status" IN ('ACTIVE', 'OVERDUE')`,
      )
      .all(email) as { id: string; ballId: string }[];
    for (const r of rows) {
      db.prepare(
        `UPDATE "Borrow" SET "status" = 'RETURNED', "returnedAt" = "borrowedAt", "fee" = 0, "returnCondition" = 'NORMAL' WHERE "id" = ?`,
      ).run(r.id);
      db.prepare(`UPDATE "Ball" SET "status" = 'AVAILABLE' WHERE "id" = ?`).run(r.ballId);
    }
  });
}
