import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { CREDIT, GROUP, MAP } from "@/config/rules";
import { getAvailableCount, getCourtDetail, listCourtSummaries } from "@/server/services/court";
import { seedDemoData } from "@/server/seed";
import { clearDatabase, createTestPrisma, createTestUser } from "./helpers";

const prisma = createTestPrisma();
const AT = new Date("2026-12-01T14:00:00+08:00");
const MIN = 60_000;

async function courtId(code: string) {
  return (await prisma.court.findUniqueOrThrow({ where: { code } })).id;
}

describe("球場即時摘要（FR-2）", () => {
  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedDemoData(prisma, AT);
  });
  afterAll(() => prisma.$disconnect());

  it("10 個球場依代號排序，附可借／總球數與顏色", async () => {
    const courts = await listCourtSummaries(prisma, AT);
    expect(courts.map((c) => c.code)).toHaveLength(10);
    const c01 = courts.find((c) => c.code === "C01")!;
    expect(c01).toMatchObject({ name: "河堤籃球場 A1", available: 6, total: 6, color: "green" });
    expect(courts.find((c) => c.code === "C08")).toMatchObject({ available: 0, color: "red" });
    expect(courts.find((c) => c.code === "C09")).toMatchObject({ available: 2, color: "yellow" });
  });

  it("可借球數 = AVAILABLE − 有效保留，最低 0（§5.2、T-K4 前置）", async () => {
    const id = await courtId("C10"); // 只剩 1 顆
    const user = await createTestUser(prisma, AT, { creditScore: CREDIT.INITIAL });
    const group = await prisma.group.create({
      data: {
        organizerId: user.id,
        courtId: id,
        startAt: new Date(AT.getTime() + 10 * MIN),
        durationMin: 60,
        minPlayers: 2,
        maxPlayers: 2,
        level: "CASUAL",
        status: "FULL",
        createdAt: AT,
      },
    });
    const reserve = (status: string) =>
      prisma.reservation.create({
        data: {
          groupId: group.id,
          courtId: id,
          createdById: user.id,
          createdAt: AT,
          expiresAt: new Date(AT.getTime() + 25 * MIN),
          status,
        },
      });

    await reserve("EXPIRED"); // 非 ACTIVE 不扣
    expect(await getAvailableCount(prisma, id, AT)).toBe(1);
    await reserve("ACTIVE");
    expect(await getAvailableCount(prisma, id, AT)).toBe(0);
    await reserve("ACTIVE"); // 理論上不會發生，但不得為負
    expect(await getAvailableCount(prisma, id, AT)).toBe(0);
    // 已過領取期限、排程還沒處理的保留不再佔球
    await prisma.reservation.deleteMany({ where: { courtId: id, status: "ACTIVE" } });
    await reserve("ACTIVE");
    expect(await getAvailableCount(prisma, id, new Date(AT.getTime() + 25 * MIN))).toBe(1);
    await prisma.reservation.deleteMany({ where: { courtId: id, status: "ACTIVE" } });
    await reserve("ACTIVE");
    await reserve("ACTIVE");

    const c10 = (await listCourtSummaries(prisma, AT)).find((c) => c.code === "C10")!;
    expect(c10).toMatchObject({ available: 0, color: "red" });
  });

  it("借出一顆球後，下一次查詢可借數減 1（FR-2.4 資料面）", async () => {
    const id = await courtId("C01");
    const ball = await prisma.ball.findFirstOrThrow({
      where: { courtId: id, status: "AVAILABLE" },
    });
    await prisma.ball.update({ where: { id: ball.id }, data: { status: "BORROWED" } });
    const c01 = (await listCourtSummaries(prisma, AT)).find((c) => c.code === "C01")!;
    expect(c01.available).toBe(5);
    expect(c01.total).toBe(6);
  });

  it(`人潮採 ${MAP.CROWD_VALID_MIN} 分鐘內最新一筆；過期顯示暫無回報（FR-9.2）`, async () => {
    const courts = await listCourtSummaries(prisma, AT);
    // 種子：C04 擁擠 5 分鐘前；C05 只有 2 小時前的回報
    expect(courts.find((c) => c.code === "C04")!.crowd).toEqual({
      level: "CROWDED",
      minutesAgo: 5,
    });
    expect(courts.find((c) => c.code === "C05")!.crowd).toBeNull();

    // 較新的回報取代舊的
    const user = await createTestUser(prisma, AT);
    await prisma.crowdReport.create({
      data: {
        courtId: await courtId("C04"),
        userId: user.id,
        level: "EMPTY",
        createdAt: new Date(AT.getTime() - MIN),
      },
    });
    const later = await listCourtSummaries(prisma, AT);
    expect(later.find((c) => c.code === "C04")!.crowd).toEqual({ level: "EMPTY", minutesAgo: 1 });

    // 61 分鐘後，原本的回報都過期
    const after = await listCourtSummaries(prisma, new Date(AT.getTime() + 61 * MIN));
    expect(after.every((c) => c.crowd === null)).toBe(true);
  });

  it(`進行中與 ${GROUP.UPCOMING_WINDOW_HOURS} 小時內即將開始的揪團數`, async () => {
    // 種子：C05 約 20 分鐘後開打（90 分鐘）
    const before = await listCourtSummaries(prisma, AT);
    expect(before.find((c) => c.code === "C05")).toMatchObject({
      groupsLive: 0,
      groupsUpcoming: 1,
    });

    const during = await listCourtSummaries(prisma, new Date(AT.getTime() + 30 * MIN));
    expect(during.find((c) => c.code === "C05")).toMatchObject({
      groupsLive: 1,
      groupsUpcoming: 0,
    });

    const ended = await listCourtSummaries(prisma, new Date(AT.getTime() + 2 * 60 * MIN));
    expect(ended.find((c) => c.code === "C05")).toMatchObject({ groupsLive: 0, groupsUpcoming: 0 });

    // C07 的團在 2 天後，不算 2 小時內
    expect(before.find((c) => c.code === "C07")).toMatchObject({
      groupsLive: 0,
      groupsUpcoming: 0,
    });
  });

  it("球場詳情：列出尚未結束的揪團與人數；不存在的球場回 null", async () => {
    const d = await getCourtDetail(prisma, "C07", AT);
    expect(d?.groups).toHaveLength(1);
    expect(d?.groups[0]).toMatchObject({
      joinedCount: 4,
      minPlayers: 4,
      maxPlayers: 4,
      status: "FULL",
      isLive: false,
    });
    expect(await getCourtDetail(prisma, "C99", AT)).toBeNull();
  });
});
