import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { BORROW, CREDIT } from "@/config/rules";
import {
  adjustCreditByAdmin,
  getAdminOverview,
  liftSuspension,
  resolveDamageReport,
  searchBorrows,
  setBallStatusByAdmin,
} from "@/server/services/admin";
import { borrowWithToken, decideScanAction } from "@/server/services/borrow";
import { canBorrowByCredit, canReserveByCredit } from "@/server/services/credit";
import { currentKioskToken } from "@/server/services/kiosk";
import { runScheduledTasks } from "@/server/services/scheduler";
import { clearDatabase, createTestCourt, createTestPrisma, createTestUser } from "./helpers";

const prisma = createTestPrisma();
const T0 = new Date("2026-12-01T10:00:00+08:00");
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const at = (ms: number) => new Date(T0.getTime() + ms);

async function borrowAt(courtId: string, userId: string, when = T0) {
  const token = (await currentKioskToken(prisma, courtId, when)).token;
  const r = await borrowWithToken(prisma, { userId, token, at: when });
  if (!r.ok) throw new Error(r.message);
  return r;
}

describe("排程：逾期、遺失（FR-6、T-C3）", () => {
  beforeEach(() => clearDatabase(prisma));
  afterAll(() => prisma.$disconnect());

  it("到期前 15 分鐘提醒一次；逾期當下標記並通知，每 30 分鐘最多 3 次", async () => {
    const court = await createTestCourt(prisma, 1);
    const user = await createTestUser(prisma, T0);
    const b = await borrowAt(court.id, user.id);
    const due = b.dueAt.getTime();

    await runScheduledTasks(prisma, new Date(due - 10 * MIN));
    await runScheduledTasks(prisma, new Date(due - 5 * MIN)); // 不重複提醒
    expect(await prisma.notification.count({ where: { type: "BORROW_DUE_SOON" } })).toBe(1);

    for (const m of [0, 10, 30, 31, 60, 90, 120, 150]) {
      await runScheduledTasks(prisma, new Date(due + m * MIN));
    }
    const borrow = await prisma.borrow.findUniqueOrThrow({ where: { id: b.borrowId } });
    expect(borrow).toMatchObject({
      isOverdue: true,
      overdueNotifyCount: BORROW.OVERDUE_NOTIFY_MAX,
    });
    expect(await prisma.notification.count({ where: { type: "BORROW_OVERDUE" } })).toBe(
      BORROW.OVERDUE_NOTIFY_MAX,
    );
  });

  it("T-C3：逾期 24 小時 → 遺失、信用 −40、NT$500 欠款、球 LOST、通知本人與管理者；重跑不重複", async () => {
    const court = await createTestCourt(prisma, 1);
    const admin = await createTestUser(prisma, T0, { role: "ADMIN" });
    const user = await createTestUser(prisma, T0, { creditScore: 90 });
    const b = await borrowAt(court.id, user.id);
    const lostAt = new Date(b.dueAt.getTime() + BORROW.LOST_AFTER_OVERDUE_HOURS * HOUR);

    await runScheduledTasks(prisma, new Date(lostAt.getTime() - MIN));
    expect((await prisma.borrow.findUniqueOrThrow({ where: { id: b.borrowId } })).status).toBe(
      "ACTIVE",
    );

    const r = await runScheduledTasks(prisma, lostAt);
    expect(r.lost).toBe(1);
    await runScheduledTasks(prisma, new Date(lostAt.getTime() + HOUR)); // 冪等

    const borrow = await prisma.borrow.findUniqueOrThrow({
      where: { id: b.borrowId },
      include: { ball: true },
    });
    expect(borrow.status).toBe("LOST");
    expect(borrow.ball.status).toBe("LOST");
    const u = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(u.creditScore).toBe(90 + CREDIT.LOST);
    const payments = await prisma.payment.findMany({ where: { userId: user.id } });
    expect(payments).toEqual([
      expect.objectContaining({
        type: "LOST_COMPENSATION",
        amount: BORROW.LOST_COMPENSATION,
        status: "PENDING",
      }),
    ]);
    expect(await prisma.creditEvent.count({ where: { userId: user.id, reason: "LOST" } })).toBe(1);
    expect(
      await prisma.notification.count({ where: { userId: user.id, type: "BORROW_LOST" } }),
    ).toBe(1);
    expect(
      await prisma.notification.count({ where: { userId: admin.id, type: "ADMIN_BALL_LOST" } }),
    ).toBe(1);
  });

  it("遺失使信用跌破 60 → 停權；有欠款與停權都不能借", async () => {
    const court = await createTestCourt(prisma, 2);
    const user = await createTestUser(prisma, T0, { creditScore: 90 });
    const b = await borrowAt(court.id, user.id);
    await runScheduledTasks(
      prisma,
      new Date(b.dueAt.getTime() + BORROW.LOST_AFTER_OVERDUE_HOURS * HOUR),
    );
    const u = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(u.creditScore).toBe(50);
    expect(u.suspendedAt).not.toBeNull();
    const d = await decideScanAction(prisma, user.id, court.id, at(2 * DAY));
    expect(d).toMatchObject({ eligibility: { ok: false, error: "HAS_DEBT" } });
  });

  it("揪團開打 120 分鐘後自動結束", async () => {
    const court = await createTestCourt(prisma, 1);
    const user = await createTestUser(prisma, T0);
    const g = await prisma.group.create({
      data: {
        organizerId: user.id,
        courtId: court.id,
        startAt: T0,
        durationMin: 60,
        minPlayers: 2,
        maxPlayers: 2,
        level: "CASUAL",
        status: "RECRUITING",
        createdAt: T0,
      },
    });
    await runScheduledTasks(prisma, at(119 * MIN));
    expect((await prisma.group.findUniqueOrThrow({ where: { id: g.id } })).status).toBe(
      "RECRUITING",
    );
    await runScheduledTasks(prisma, at(120 * MIN));
    expect((await prisma.group.findUniqueOrThrow({ where: { id: g.id } })).status).toBe("ENDED");
  });
});

describe("信用等級與停權恢復（§4.4、T-C4、T-C5）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("T-C4：79 不可保留；59 不可借球", () => {
    expect(canReserveByCredit(80)).toBe(true);
    expect(canReserveByCredit(79)).toBe(false);
    expect(canBorrowByCredit(60)).toBe(true);
    expect(canBorrowByCredit(59)).toBe(false);
  });

  it("T-C5：停權滿 14 天且無欠款 → 自動恢復 60；有欠款 → 不恢復", async () => {
    const clean = await createTestUser(prisma, T0, { creditScore: 40 });
    const indebted = await createTestUser(prisma, T0, { creditScore: 40 });
    await prisma.user.updateMany({ data: { suspendedAt: T0 } });
    await prisma.payment.create({
      data: { userId: indebted.id, type: "RENTAL", amount: 20, status: "FAILED", createdAt: T0 },
    });

    await runScheduledTasks(prisma, at(CREDIT.SUSPEND_AUTO_RESTORE_DAYS * DAY - MIN));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: clean.id } })).creditScore).toBe(40);

    const r = await runScheduledTasks(prisma, at(CREDIT.SUSPEND_AUTO_RESTORE_DAYS * DAY));
    expect(r.restored).toBe(1);
    const c = await prisma.user.findUniqueOrThrow({ where: { id: clean.id } });
    expect(c).toMatchObject({ creditScore: CREDIT.AUTO_RESTORE_SCORE, suspendedAt: null });
    expect(await prisma.creditEvent.findFirst({ where: { userId: clean.id } })).toMatchObject({
      reason: "AUTO_RESTORE",
      delta: 20,
    });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: indebted.id } })).creditScore).toBe(
      40,
    );

    // 欠款付清後下一次排程恢復
    await prisma.payment.updateMany({ where: { userId: indebted.id }, data: { status: "PAID" } });
    await runScheduledTasks(prisma, at(CREDIT.SUSPEND_AUTO_RESTORE_DAYS * DAY + MIN));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: indebted.id } })).creditScore).toBe(
      CREDIT.AUTO_RESTORE_SCORE,
    );
  });

  it("管理者手動調整需寫入事件；解除停權回到 60", async () => {
    const admin = await createTestUser(prisma, T0, { role: "ADMIN" });
    const u = await createTestUser(prisma, T0, { creditScore: 70 });
    await adjustCreditByAdmin(prisma, {
      userId: u.id,
      delta: -15,
      note: "測試調整",
      adminId: admin.id,
      at: T0,
    });
    const after = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(after.creditScore).toBe(55);
    expect(after.suspendedAt).not.toBeNull();
    expect(await prisma.creditEvent.findFirst({ where: { userId: u.id } })).toMatchObject({
      reason: "ADMIN_ADJUST",
      delta: -15,
      note: "測試調整",
      actorId: admin.id,
    });

    const r = await liftSuspension(prisma, {
      userId: u.id,
      note: "誤判",
      adminId: admin.id,
      at: T0,
    });
    expect(r).toMatchObject({ ok: true, after: CREDIT.AUTO_RESTORE_SCORE });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).suspendedAt).toBeNull();
    expect(
      await liftSuspension(prisma, { userId: u.id, note: "x", adminId: admin.id, at: T0 }),
    ).toMatchObject({ ok: false, error: "NOT_SUSPENDED" });
  });
});

describe("損壞判定（FR-12.3、T-C6）", () => {
  beforeEach(() => clearDatabase(prisma));

  async function report(credit = 90) {
    const court = await createTestCourt(prisma, 1);
    const admin = await createTestUser(prisma, T0, { role: "ADMIN" });
    const suspect = await createTestUser(prisma, T0, { creditScore: credit });
    const ball = await prisma.ball.findFirstOrThrow({ where: { courtId: court.id } });
    await prisma.ball.update({ where: { id: ball.id }, data: { status: "PENDING_INSPECTION" } });
    const r = await prisma.damageReport.create({
      data: {
        ballId: ball.id,
        suspectUserId: suspect.id,
        reporterId: suspect.id,
        source: "RETURN",
        description: "裂開",
        status: "PENDING",
        createdAt: T0,
      },
    });
    return { admin, suspect, ball, report: r };
  }

  it("T-C6：MINOR −10（球轉維修）", async () => {
    const { admin, suspect, ball, report: r } = await report();
    const res = await resolveDamageReport(prisma, {
      reportId: r.id,
      verdict: "MINOR",
      adminId: admin.id,
      at: T0,
    });
    expect(res).toMatchObject({ ok: true, creditDelta: CREDIT.DAMAGE_MINOR, compensation: 0 });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: suspect.id } })).creditScore).toBe(
      80,
    );
    expect((await prisma.ball.findUniqueOrThrow({ where: { id: ball.id } })).status).toBe(
      "MAINTENANCE",
    );
    expect(
      await prisma.notification.count({ where: { userId: suspect.id, type: "DAMAGE_VERDICT" } }),
    ).toBe(1);
  });

  it("T-C6：SEVERE −30＋NT$300 賠償、球損壞", async () => {
    const { admin, suspect, ball, report: r } = await report();
    const res = await resolveDamageReport(prisma, {
      reportId: r.id,
      verdict: "SEVERE",
      ballStatus: "AVAILABLE",
      adminId: admin.id,
      at: T0,
    });
    expect(res).toMatchObject({
      ok: true,
      creditDelta: CREDIT.DAMAGE_SEVERE,
      compensation: BORROW.DAMAGE_COMPENSATION,
    });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: suspect.id } })).creditScore).toBe(
      60,
    );
    // SEVERE 一律損壞，忽略管理者選的處置
    expect((await prisma.ball.findUniqueOrThrow({ where: { id: ball.id } })).status).toBe(
      "DAMAGED",
    );
    expect(await prisma.payment.findFirst({ where: { userId: suspect.id } })).toMatchObject({
      type: "DAMAGE_COMPENSATION",
      amount: 300,
      damageReportId: r.id,
    });
  });

  it("T-C6：NORMAL_WEAR 不扣分；NO_ISSUE 球回到可借；不能重複判定", async () => {
    const a = await report();
    await resolveDamageReport(prisma, {
      reportId: a.report.id,
      verdict: "NORMAL_WEAR",
      adminId: a.admin.id,
      at: T0,
    });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: a.suspect.id } })).creditScore).toBe(
      90,
    );
    expect(
      await resolveDamageReport(prisma, {
        reportId: a.report.id,
        verdict: "MINOR",
        adminId: a.admin.id,
        at: T0,
      }),
    ).toMatchObject({ ok: false, error: "ALREADY_RESOLVED" });

    await clearDatabase(prisma);
    const b = await report();
    await resolveDamageReport(prisma, {
      reportId: b.report.id,
      verdict: "NO_ISSUE",
      adminId: b.admin.id,
      at: T0,
    });
    expect((await prisma.ball.findUniqueOrThrow({ where: { id: b.ball.id } })).status).toBe(
      "AVAILABLE",
    );
    expect(await prisma.creditEvent.count()).toBe(0);
  });
});

describe("球況調整與遺失尋回（FR-12.2、FR-6.3）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("借出中、有待判定回報的球不能直接改；其他寫入 BallEvent", async () => {
    const court = await createTestCourt(prisma, 2);
    const admin = await createTestUser(prisma, T0, { role: "ADMIN" });
    const user = await createTestUser(prisma, T0);
    const b = await borrowAt(court.id, user.id);
    const borrowedBall = await prisma.ball.findFirstOrThrow({
      where: { courtId: court.id, slotNo: b.slotNo },
    });
    expect(
      await setBallStatusByAdmin(prisma, {
        ballId: borrowedBall.id,
        toStatus: "MAINTENANCE",
        reason: "x",
        adminId: admin.id,
        at: T0,
      }),
    ).toMatchObject({ ok: false, error: "BORROWED" });

    const other = await prisma.ball.findFirstOrThrow({
      where: { courtId: court.id, status: "AVAILABLE" },
    });
    const r = await setBallStatusByAdmin(prisma, {
      ballId: other.id,
      toStatus: "MAINTENANCE",
      reason: "打氣",
      adminId: admin.id,
      at: T0,
    });
    expect(r.ok).toBe(true);
    expect(
      await prisma.ballEvent.findFirst({ where: { ballId: other.id, reason: "打氣" } }),
    ).toMatchObject({ fromStatus: "AVAILABLE", toStatus: "MAINTENANCE", actorId: admin.id });
  });

  it("遺失球尋回：可退還（未付則免除）賠償並回補 40 分", async () => {
    const court = await createTestCourt(prisma, 1);
    const admin = await createTestUser(prisma, T0, { role: "ADMIN" });
    const user = await createTestUser(prisma, T0, { creditScore: 90 });
    const b = await borrowAt(court.id, user.id);
    await runScheduledTasks(
      prisma,
      new Date(b.dueAt.getTime() + BORROW.LOST_AFTER_OVERDUE_HOURS * HOUR),
    );
    const ball = await prisma.ball.findFirstOrThrow({ where: { courtId: court.id } });

    const r = await setBallStatusByAdmin(prisma, {
      ballId: ball.id,
      toStatus: "AVAILABLE",
      reason: "在球場找到",
      adminId: admin.id,
      at: at(3 * DAY),
      refundCompensation: true,
      restoreCredit: true,
    });
    expect(r).toMatchObject({ ok: true, recovered: true });
    expect((await prisma.payment.findFirstOrThrow({ where: { userId: user.id } })).status).toBe(
      "CANCELLED",
    );
    const u = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(u.creditScore).toBe(90);
    expect(u.suspendedAt).toBeNull();
    // 免除的賠償不算欠款
    expect(await decideScanAction(prisma, user.id, court.id, at(3 * DAY))).toMatchObject({
      eligibility: { ok: true },
    });
  });
});

describe("後台總覽與借用紀錄（FR-12.1、12.4）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("各狀態球數、今日借用次數、逾期清單；可依暱稱／球編號／日期搜尋", async () => {
    const court = await createTestCourt(prisma, 3);
    const user = await createTestUser(prisma, T0, { nickname: "搜尋測試員" });
    const b = await borrowAt(court.id, user.id);
    const o = await getAdminOverview(prisma, new Date(b.dueAt.getTime() + MIN));
    expect(o.totals).toMatchObject({ AVAILABLE: 2, BORROWED: 1 });
    expect(o.overdue).toHaveLength(1);
    expect((await getAdminOverview(prisma, at(MIN))).todayBorrows).toBe(1);

    expect(await searchBorrows(prisma, { q: "搜尋", at: T0 })).toHaveLength(1);
    expect(await searchBorrows(prisma, { q: "b-t", at: T0 })).toHaveLength(1);
    expect(await searchBorrows(prisma, { q: "不存在", at: T0 })).toHaveLength(0);
    expect(await searchBorrows(prisma, { date: "2026-12-01", at: T0 })).toHaveLength(1);
    expect(await searchBorrows(prisma, { date: "2026-12-02", at: T0 })).toHaveLength(0);
  });
});

describe("Phase 5 code review 回歸測試", () => {
  beforeEach(() => clearDatabase(prisma));

  it("遺失尋回只退款／回補一次；之後管理者手動標遺失再放回不會重複", async () => {
    const court = await createTestCourt(prisma, 1);
    const admin = await createTestUser(prisma, T0, { role: "ADMIN" });
    const user = await createTestUser(prisma, T0, { creditScore: 90 });
    const b = await borrowAt(court.id, user.id);
    await runScheduledTasks(
      prisma,
      new Date(b.dueAt.getTime() + BORROW.LOST_AFTER_OVERDUE_HOURS * HOUR),
    );
    const ball = await prisma.ball.findFirstOrThrow({ where: { courtId: court.id } });
    const recover = (when: Date) =>
      setBallStatusByAdmin(prisma, {
        ballId: ball.id,
        toStatus: "AVAILABLE",
        reason: "找到",
        adminId: admin.id,
        at: when,
        refundCompensation: true,
        restoreCredit: true,
      });
    await recover(at(3 * DAY));
    await setBallStatusByAdmin(prisma, {
      ballId: ball.id,
      toStatus: "LOST",
      reason: "又找不到",
      adminId: admin.id,
      at: at(4 * DAY),
    });
    await recover(at(5 * DAY));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).creditScore).toBe(90);
    expect(
      await prisma.creditEvent.count({ where: { userId: user.id, reason: "LOST_RECOVERED" } }),
    ).toBe(1);
  });

  it("兩輪排程同時跑，停權恢復也只到 60", async () => {
    const u = await createTestUser(prisma, T0, { creditScore: 30 });
    await prisma.user.update({ where: { id: u.id }, data: { suspendedAt: T0 } });
    const when = at(CREDIT.SUSPEND_AUTO_RESTORE_DAYS * DAY);
    await Promise.all([runScheduledTasks(prisma, when), runScheduledTasks(prisma, when)]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).creditScore).toBe(
      CREDIT.AUTO_RESTORE_SCORE,
    );
    expect(
      await prisma.creditEvent.count({ where: { userId: u.id, reason: "AUTO_RESTORE" } }),
    ).toBe(1);
  });

  it("損壞判定不會改動已判定遺失的球", async () => {
    const court = await createTestCourt(prisma, 1);
    const admin = await createTestUser(prisma, T0, { role: "ADMIN" });
    const ball = await prisma.ball.findFirstOrThrow({ where: { courtId: court.id } });
    await prisma.ball.update({ where: { id: ball.id }, data: { status: "LOST" } });
    const r = await prisma.damageReport.create({
      data: {
        ballId: ball.id,
        source: "ADMIN",
        description: "x",
        status: "PENDING",
        createdAt: T0,
      },
    });
    await resolveDamageReport(prisma, {
      reportId: r.id,
      verdict: "NO_ISSUE",
      adminId: admin.id,
      at: T0,
    });
    expect((await prisma.ball.findUniqueOrThrow({ where: { id: ball.id } })).status).toBe("LOST");
  });

  it("調整或解除停權時找不到使用者 → NOT_FOUND（不拋錯）", async () => {
    const admin = await createTestUser(prisma, T0, { role: "ADMIN" });
    expect(
      await adjustCreditByAdmin(prisma, {
        userId: "missing",
        delta: 5,
        note: "x",
        adminId: admin.id,
        at: T0,
      }),
    ).toMatchObject({ ok: false, error: "NOT_FOUND" });
    expect(
      await liftSuspension(prisma, { userId: "missing", note: "x", adminId: admin.id, at: T0 }),
    ).toMatchObject({ ok: false, error: "NOT_FOUND" });
  });
});
