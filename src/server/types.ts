import type { Prisma, PrismaClient } from "@/generated/prisma/client";

export type Db = PrismaClient;
export type Tx = Prisma.TransactionClient;

/** service 回傳：成功帶資料，失敗帶錯誤代碼與給使用者看的訊息。 */
export type Result<T, E extends string = string> =
  ({ ok: true } & T) | { ok: false; error: E; message: string; field?: string };

export function fail<E extends string>(error: E, message: string, field?: string) {
  return { ok: false as const, error, message, field };
}

export function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";
}

export function isWriteConflict(e: unknown): boolean {
  const code = (e as { code?: string })?.code;
  const msg = String((e as { message?: string })?.message ?? "");
  return code === "P2034" || /SQLITE_BUSY|database is locked|write conflict/i.test(msg);
}

/**
 * 同時有人搶最後一個名額時，transaction 可能因寫入衝突失敗：自動重試幾次；
 * 仍失敗或撞到 unique（同一人重複送出）時回傳友善錯誤，不讓使用者看到錯誤頁。
 */
export async function withConflictRetry<T>(
  run: () => Promise<T>,
  onUnique: () => T,
  attempts = 3,
): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await run();
    } catch (e) {
      if (isUniqueViolation(e)) return onUnique();
      if (!isWriteConflict(e) || i >= attempts) throw e;
    }
  }
}
