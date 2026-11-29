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
