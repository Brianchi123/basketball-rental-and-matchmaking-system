import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@/generated/prisma/client";

/** 建立新的 PrismaClient（seed、整合測試可用不同 DATABASE_URL）。 */
export function createPrismaClient(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL 未設定");
  const adapter = new PrismaBetterSqlite3({ url });
  return new PrismaClient({ adapter });
}

// 開發模式熱重載時重複使用同一個連線。
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

export type { PrismaClient };
