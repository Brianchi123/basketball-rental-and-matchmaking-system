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

let courtSeq = 0;

/** 建立測試球場與 n 顆 AVAILABLE 的球（格號 1..n）。 */
export async function createTestCourt(prisma: PrismaClient, balls = 6, code?: string) {
  courtSeq += 1;
  const c = code ?? `T${String(courtSeq).padStart(2, "0")}`;
  const court = await prisma.court.create({
    data: {
      code: c,
      name: `測試球場 ${c}`,
      lat: 24.99,
      lng: 121.57,
      address: "測試",
      kioskKey: `key-${c}-${courtSeq}`,
      lockerSlots: balls,
    },
  });
  for (let i = 1; i <= balls; i++) {
    await prisma.ball.create({
      data: {
        code: `B-${c}-${String(i).padStart(2, "0")}`,
        courtId: court.id,
        slotNo: i,
        status: "AVAILABLE",
      },
    });
  }
  return court;
}
