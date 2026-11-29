import { CREDIT } from "@/config/rules";
import type { PrismaClient } from "@/generated/prisma/client";
import { createPrismaClient } from "@/lib/prisma";
import { clearDatabase } from "@/server/seed";

/** 每個整合測試檔各自建立連到 test.db 的 client。 */
export function createTestPrisma() {
  return createPrismaClient(process.env.DATABASE_URL);
}

export { clearDatabase };

let seq = 0;

/** 建立測試使用者（密碼欄位放假 hash；需要登入的測試請改用 registerUser）。 */
export async function createTestUser(
  prisma: PrismaClient,
  at: Date,
  overrides: Partial<{
    email: string;
    nickname: string;
    role: string;
    creditScore: number;
    isNccuVerified: boolean;
    nccuEmail: string | null;
    points: number;
  }> = {},
) {
  seq += 1;
  return prisma.user.create({
    data: {
      email: overrides.email ?? `user${seq}@test.local`,
      nickname: overrides.nickname ?? `測試${seq}`,
      passwordHash: "x",
      role: overrides.role ?? "MEMBER",
      creditScore: overrides.creditScore ?? CREDIT.INITIAL,
      isNccuVerified: overrides.isNccuVerified ?? false,
      nccuEmail: overrides.nccuEmail ?? null,
      points: overrides.points ?? 0,
      createdAt: at,
    },
  });
}
