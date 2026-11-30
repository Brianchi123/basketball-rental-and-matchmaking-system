import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CREDIT, MAP } from "@/config/rules";
import { DEMO_ACCOUNTS, DEMO_CREDIT, seedDemoData } from "@/server/seed";
import { verifyPassword } from "@/lib/password";
import { DEMO_PASSWORD } from "@/server/seed";
import { listKioskLinks } from "@/server/services/admin";
import { authenticateKiosk } from "@/server/services/kiosk";
import { clearDatabase, createTestPrisma } from "./helpers";

const prisma = createTestPrisma();
const AT = new Date("2026-12-01T14:05:00+08:00");
const MIN = 60_000;

describe("種子資料（spec.md §10）", () => {
  beforeAll(async () => {
    await clearDatabase(prisma);
    await seedDemoData(prisma, AT);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("10 個球場 C01–C10，每場 6 顆球（格號 1–6），各有不同 kioskKey", async () => {
    const courts = await prisma.court.findMany({
      include: { balls: true },
      orderBy: { code: "asc" },
    });
    expect(courts.map((c) => c.code)).toEqual(
      Array.from({ length: 10 }, (_, i) => `C${String(i + 1).padStart(2, "0")}`),
    );
    expect(new Set(courts.map((c) => c.kioskKey)).size).toBe(10);
    for (const c of courts) {
      expect(c.balls.map((b) => b.slotNo).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    }
  });

  it("座標在地圖中心約 2 公里內", async () => {
    const courts = await prisma.court.findMany();
    for (const c of courts) {
      const dLat = (c.lat - MAP.CENTER.lat) * 111_000;
      const dLng = (c.lng - MAP.CENTER.lng) * 111_000 * Math.cos((MAP.CENTER.lat * Math.PI) / 180);
      expect(Math.hypot(dLat, dLng)).toBeLessThan(2_000);
    }
  });

  it("地圖顏色有綠（≥3）、黃（1–2）、紅（0）；C01 與 C03 可借 6 顆", async () => {
    const counts = await prisma.ball.groupBy({
      by: ["courtId"],
      where: { status: "AVAILABLE" },
      _count: true,
    });
    const courts = await prisma.court.findMany();
    const byCode = Object.fromEntries(
      courts.map((c) => [c.code, counts.find((x) => x.courtId === c.id)?._count ?? 0]),
    );
    expect(byCode.C01).toBe(6);
    expect(byCode.C03).toBe(6);
    expect(byCode.C08).toBe(0);
    expect([1, 2]).toContain(byCode.C09);
    expect([1, 2]).toContain(byCode.C10);
  });

  it("每顆 BORROWED 的球都有一筆 ACTIVE 借用，且每人最多 1 筆 ACTIVE", async () => {
    const borrowed = await prisma.ball.findMany({
      where: { status: "BORROWED" },
      include: { borrows: { where: { status: "ACTIVE" } } },
    });
    expect(borrowed.length).toBeGreaterThan(0);
    for (const b of borrowed) expect(b.borrows).toHaveLength(1);

    const active = await prisma.borrow.findMany({ where: { status: "ACTIVE" } });
    expect(active).toHaveLength(borrowed.length);
    expect(new Set(active.map((a) => a.userId)).size).toBe(active.length);
  });

  it("待檢查的球有 1 筆待判定損壞回報", async () => {
    const pending = await prisma.damageReport.findMany({ where: { status: "PENDING" } });
    expect(pending).toHaveLength(1);
    const ball = await prisma.ball.findUniqueOrThrow({ where: { id: pending[0].ballId } });
    expect(ball.status).toBe("PENDING_INSPECTION");
  });

  it("demo 帳號：角色、政大驗證、信用、點數、欠款符合規格；密碼可驗證", async () => {
    const get = (k: keyof typeof DEMO_ACCOUNTS) =>
      prisma.user.findUniqueOrThrow({
        where: { email: DEMO_ACCOUNTS[k].email },
        include: { payments: true, creditEvents: true },
      });
    const [admin, nccu, general, warn, suspended] = await Promise.all([
      get("admin"),
      get("nccu"),
      get("general"),
      get("warn"),
      get("suspended"),
    ]);
    expect(admin.role).toBe("ADMIN");
    expect(nccu).toMatchObject({ isNccuVerified: true, creditScore: CREDIT.INITIAL, points: 120 });
    expect(nccu.nccuEmail).toMatch(/@nccu\.edu\.tw$/);
    expect(general).toMatchObject({ isNccuVerified: false, creditScore: CREDIT.INITIAL });
    expect(warn.creditScore).toBe(DEMO_CREDIT.warn);
    expect(suspended.creditScore).toBe(DEMO_CREDIT.suspended);
    expect(warn.creditScore).toBeLessThan(CREDIT.WARNING_BELOW);
    expect(suspended.creditScore).toBeLessThan(CREDIT.SUSPEND_BELOW);
    expect(suspended.suspendedAt).not.toBeNull();
    expect(suspended.payments.filter((p) => p.status !== "PAID")).toHaveLength(1);

    // 信用分數 = 初始 + 信用事件加總
    for (const u of [warn, suspended]) {
      const sum = u.creditEvents.reduce<number>((s, e) => s + e.delta, CREDIT.INITIAL);
      expect(sum).toBe(u.creditScore);
    }
    expect(await verifyPassword(DEMO_PASSWORD, general.passwordHash)).toBe(true);
    expect(await prisma.user.count()).toBe(11);
  });

  it("揪團：3 個招募中（含差 1 人）、1 個已成團勾選保留（約 20 分鐘後）、1 個滿團有候補", async () => {
    const groups = await prisma.group.findMany({ include: { members: true } });
    const joined = (g: (typeof groups)[number]) =>
      g.members.filter((m) => m.status === "JOINED").length;
    const waitlisted = (g: (typeof groups)[number]) =>
      g.members.filter((m) => m.status === "WAITLISTED").length;

    const recruiting = groups.filter((g) => g.status === "RECRUITING");
    expect(recruiting).toHaveLength(3);
    expect(recruiting.some((g) => g.minPlayers - joined(g) === 1)).toBe(true);

    const full = groups.filter((g) => g.status === "FULL");
    expect(full).toHaveLength(2);
    const reserve = full.find((g) => g.wantReserve)!;
    const minsToStart = (reserve.startAt.getTime() - AT.getTime()) / MIN;
    expect(minsToStart).toBeGreaterThanOrEqual(20);
    expect(minsToStart).toBeLessThan(21);
    expect(full.some((g) => waitlisted(g) > 0)).toBe(true);

    for (const g of groups) {
      // 狀態與人數一致；發起人是成員；全部在未來
      expect(g.status === "FULL").toBe(joined(g) >= g.minPlayers);
      expect(g.members.some((m) => m.userId === g.organizerId && m.status === "JOINED")).toBe(true);
      expect(g.startAt.getTime()).toBeGreaterThan(AT.getTime());
    }
  });

  it("同一使用者參加的揪團時間不重疊", async () => {
    const members = await prisma.groupMember.findMany({
      where: { status: "JOINED" },
      include: { group: true },
    });
    const byUser = new Map<string, Array<[number, number]>>();
    for (const m of members) {
      const s = m.group.startAt.getTime();
      const list = byUser.get(m.userId) ?? [];
      list.push([s, s + m.group.durationMin * MIN]);
      byUser.set(m.userId, list);
    }
    for (const ranges of byUser.values()) {
      ranges.sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < ranges.length; i++)
        expect(ranges[i][0]).toBeGreaterThanOrEqual(ranges[i - 1][1]);
    }
  });

  it("每顆球的最後一筆 BallEvent 與目前狀態一致", async () => {
    const balls = await prisma.ball.findMany({
      include: { events: { orderBy: { createdAt: "desc" }, take: 1 } },
    });
    for (const b of balls) {
      if (b.status === "AVAILABLE" && b.events.length === 0) continue;
      expect(b.events[0]?.toStatus).toBe(b.status);
    }
  });

  it("Demo 現成狀態：政大阿傑有借還紀錄、可用優惠券與未讀通知；A7 有一筆待回覆的請求加入", async () => {
    const uid = async (k: keyof typeof DEMO_ACCOUNTS) =>
      (await prisma.user.findUniqueOrThrow({ where: { email: DEMO_ACCOUNTS[k].email } })).id;
    const nccu = await uid("nccu");
    expect(await prisma.borrow.count({ where: { userId: nccu, status: "RETURNED" } })).toBe(2);
    expect(
      await prisma.coupon.findMany({
        where: { userId: nccu, usedAt: null },
        select: { type: true },
      }),
    ).toEqual([{ type: "FREE_30MIN" }]);
    // 點數紀錄加總等於餘額
    const sum = await prisma.pointTransaction.aggregate({
      where: { userId: nccu },
      _sum: { delta: true },
    });
    expect(sum._sum.delta).toBe(120);
    expect(await prisma.notification.count({ where: { userId: nccu, readAt: null } })).toBe(1);

    const req = await prisma.joinRequest.findFirstOrThrow({
      include: { group: { include: { court: true } }, user: true },
    });
    expect(req).toMatchObject({ status: "PENDING" });
    expect(req.group.court.code).toBe("C07");
    expect(req.user.email).toBe(DEMO_ACCOUNTS.general.email);
    const member = await prisma.groupMember.findUniqueOrThrow({
      where: { groupId_userId: { groupId: req.groupId, userId: req.userId } },
    });
    expect(member.status).toBe("WAITLISTED");
    expect(
      await prisma.notification.count({
        where: { userId: await uid("player4"), type: "JOIN_REQUEST", readAt: null },
      }),
    ).toBe(1);
    // 種子通知都已標成寄過 Email，重設時不會補寄
    expect(await prisma.notification.count({ where: { emailSentAt: null } })).toBe(0);
  });

  it("有數筆人潮回報", async () => {
    expect(await prisma.crowdReport.count()).toBeGreaterThanOrEqual(3);
  });

  it("後台置物櫃網址：10 座都能用網址裡的 key 通過 Kiosk 驗證", async () => {
    const links = await listKioskLinks(prisma, "http://192.168.0.10:3000");
    expect(links).toHaveLength(10);
    for (const l of links) {
      const url = new URL(l.url);
      expect(url.origin).toBe("http://192.168.0.10:3000");
      expect(url.pathname).toBe(`/kiosk/${l.code}`);
      const court = await authenticateKiosk(
        prisma,
        l.code,
        url.searchParams.get("key") ?? undefined,
      );
      expect(court?.code).toBe(l.code);
    }
  });
});
