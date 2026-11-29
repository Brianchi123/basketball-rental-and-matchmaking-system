import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  CLOCK_OFFSET_KEY,
  advanceClock,
  prismaClockStore,
  resetClockStateForTests,
  syncClock,
} from "@/lib/clock";
import { createTestPrisma } from "./helpers";

const prisma = createTestPrisma();
const store = prismaClockStore(prisma);
const MIN = 60_000;

describe("clock ＋ Prisma（AppSetting）", () => {
  beforeEach(async () => {
    resetClockStateForTests();
    await prisma.appSetting.deleteMany();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("時間快轉寫入 AppSetting，重新同步後讀回相同 offset", async () => {
    await advanceClock(store, 15 * MIN);
    const row = await prisma.appSetting.findUnique({ where: { key: CLOCK_OFFSET_KEY } });
    expect(row?.value).toBe(String(15 * MIN));

    resetClockStateForTests();
    expect(await syncClock(store)).toBe(15 * MIN);
  });

  it("連續兩次快轉同時送出，兩次都會累加", async () => {
    await Promise.all([advanceClock(store, 15 * MIN), advanceClock(store, 15 * MIN)]);
    expect(await store.readOffset()).toBe(30 * MIN);
  });
});
