import { BORROW, CREDIT } from "@/config/rules";
import {
  ADMIN_SETTABLE_STATUSES,
  BALL_STATUSES,
  VERDICT_DEFAULT_BALL_STATUS,
  type AdminSettableStatus,
  DAMAGE_VERDICT_LABELS,
  UNPAID_PAYMENT_STATUSES,
  type BallStatus,
  type DamageVerdict,
} from "@/lib/enums";
import { taipeiDayRange } from "@/lib/format";
import { applyCreditChange, creditLevel, levelChangeNote } from "@/server/services/credit";
import { notify } from "@/server/services/notification";
import { type Db, type Result, fail } from "@/server/types";

/** 管理後台（FR-12）。所有函式都假設呼叫端已確認是 ADMIN。 */

// ── 總覽（FR-12.1） ──────────────────────────────────────────────

export async function getAdminOverview(db: Db, at: Date) {
  const today = taipeiDayRange(at)!;
  const [courts, counts, todayBorrows, overdue, pendingDamage] = await Promise.all([
    db.court.findMany({ orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
    db.ball.groupBy({ by: ["courtId", "status"], _count: { _all: true } }),
    db.borrow.count({ where: { borrowedAt: { gte: today.start, lt: today.end } } }),
    db.borrow.findMany({
      where: { status: "ACTIVE", dueAt: { lte: at } },
      orderBy: { dueAt: "asc" },
      select: {
        id: true,
        dueAt: true,
        user: { select: { id: true, nickname: true } },
        court: { select: { name: true } },
        ball: { select: { code: true } },
      },
    }),
    db.damageReport.count({ where: { status: "PENDING" } }),
  ]);
  const byCourt = courts.map((c) => {
    const row = Object.fromEntries(BALL_STATUSES.map((s) => [s, 0])) as Record<BallStatus, number>;
    for (const r of counts) if (r.courtId === c.id) row[r.status as BallStatus] = r._count._all;
    return { ...c, counts: row };
  });
  const totals = Object.fromEntries(
    BALL_STATUSES.map((s) => [s, byCourt.reduce((sum, c) => sum + c.counts[s], 0)]),
  ) as Record<BallStatus, number>;
  return { byCourt, totals, todayBorrows, overdue, pendingDamage };
}

// ── 球列表與狀態調整（FR-12.2、FR-6.3） ──────────────────────────

export { ADMIN_SETTABLE_STATUSES, VERDICT_DEFAULT_BALL_STATUS, type AdminSettableStatus };

export async function listBalls(db: Db, filter: { courtCode?: string; status?: string }) {
  return db.ball.findMany({
    where: {
      ...(filter.courtCode ? { court: { code: filter.courtCode } } : {}),
      ...(filter.status ? { status: filter.status } : {}),
    },
    orderBy: [{ court: { code: "asc" } }, { slotNo: "asc" }],
    select: {
      id: true,
      code: true,
      slotNo: true,
      status: true,
      court: { select: { code: true, name: true } },
      events: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { reason: true, createdAt: true, toStatus: true },
      },
    },
  });
}

export type BallStatusError = "NOT_FOUND" | "BORROWED" | "SAME" | "PENDING_DAMAGE";

/**
 * 管理者手動改球況（需填原因，寫入 BallEvent）。
 * - 借出中的球不能直接改（等歸還或遺失判定）
 * - 有待判定損壞回報的球，請到「損壞判定」處理
 * - 遺失 → 可借（尋回，FR-6.3）：可選擇退還賠償、回補分數
 */
export async function setBallStatusByAdmin(
  db: Db,
  input: {
    ballId: string;
    toStatus: AdminSettableStatus;
    reason: string;
    adminId: string;
    at: Date;
    refundCompensation?: boolean;
    restoreCredit?: boolean;
  },
): Promise<Result<{ recovered: boolean }, BallStatusError>> {
  return db.$transaction(async (tx) => {
    const ball = await tx.ball.findUnique({
      where: { id: input.ballId },
      select: { id: true, code: true, status: true },
    });
    if (!ball) return fail("NOT_FOUND", "找不到這顆球");
    if (ball.status === input.toStatus) return fail("SAME", "球已經是這個狀態");
    if (ball.status === "BORROWED") {
      return fail("BORROWED", "借出中的球不能直接改，請等歸還或遺失判定");
    }
    const pending = await tx.damageReport.count({ where: { ballId: ball.id, status: "PENDING" } });
    if (pending > 0)
      return fail("PENDING_DAMAGE", "這顆球有待判定的損壞回報，請到「損壞判定」處理");

    await tx.ball.update({ where: { id: ball.id }, data: { status: input.toStatus } });
    await tx.ballEvent.create({
      data: {
        ballId: ball.id,
        fromStatus: ball.status,
        toStatus: input.toStatus,
        reason: input.reason,
        actorId: input.adminId,
        createdAt: input.at,
      },
    });

    // 遺失球尋回（FR-6.3）
    const recovered = ball.status === "LOST" && input.toStatus === "AVAILABLE";
    if (recovered) {
      // 只處理「系統判定遺失、尚未尋回」的那次借用；管理者手動標遺失的球不會退款／回補
      const lostBorrow = await tx.borrow.findFirst({
        where: { ballId: ball.id, status: "LOST", lostRecoveredAt: null },
        orderBy: { borrowedAt: "desc" },
        select: { id: true, userId: true },
      });
      if (lostBorrow) {
        await tx.borrow.update({
          where: { id: lostBorrow.id },
          data: { lostRecoveredAt: input.at },
        });
        if (input.refundCompensation) {
          const comp = await tx.payment.findFirst({
            where: { borrowId: lostBorrow.id, type: "LOST_COMPENSATION" },
            select: { id: true, status: true },
          });
          if (comp?.status === "PAID") {
            await tx.payment.update({ where: { id: comp.id }, data: { refundedAt: input.at } });
          } else if (comp) {
            await tx.payment.update({ where: { id: comp.id }, data: { status: "CANCELLED" } });
          }
        }
        let restored: Awaited<ReturnType<typeof applyCreditChange>> | null = null;
        if (input.restoreCredit) {
          restored = await applyCreditChange(tx, {
            userId: lostBorrow.userId,
            delta: -CREDIT.LOST,
            reason: "LOST_RECOVERED",
            note: `球 ${ball.code} 已尋回，回補遺失扣分`,
            refId: lostBorrow.id,
            actorId: input.adminId,
            at: input.at,
            notifyLevelChange: false, // 等級變化併入下方的尋回通知
          });
        }
        if (input.refundCompensation || input.restoreCredit) {
          await notify(tx, {
            userId: lostBorrow.userId,
            type: "LOST_RECOVERED",
            title: "遺失的球已尋回",
            body: [
              "管理者已確認找回你借的球。",
              input.refundCompensation && `NT$${BORROW.LOST_COMPENSATION} 賠償已退還／免除。`,
              input.restoreCredit && `信用分數已回補 ${-CREDIT.LOST} 分。`,
              restored && levelChangeNote(restored),
            ]
              .filter(Boolean)
              .join(""),
            link: "/me",
            at: input.at,
          });
        }
      }
    }
    return { ok: true as const, recovered };
  });
}

// ── 損壞判定（FR-12.3） ──────────────────────────────────────────

export function countPendingDamageReports(db: Db) {
  return db.damageReport.count({ where: { status: "PENDING" } });
}

export function listPendingDamageReports(db: Db) {
  return db.damageReport.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      source: true,
      problemType: true,
      description: true,
      createdAt: true,
      ball: { select: { id: true, code: true, status: true, court: { select: { name: true } } } },
      reporter: { select: { id: true, nickname: true } },
      suspect: { select: { id: true, nickname: true, creditScore: true } },
    },
  });
}

export type VerdictError = "NOT_FOUND" | "ALREADY_RESOLVED";

export async function resolveDamageReport(
  db: Db,
  input: {
    reportId: string;
    verdict: DamageVerdict;
    ballStatus?: AdminSettableStatus;
    adminId: string;
    at: Date;
  },
): Promise<Result<{ creditDelta: number; compensation: number }, VerdictError>> {
  return db.$transaction(async (tx) => {
    const report = await tx.damageReport.findUnique({
      where: { id: input.reportId },
      select: {
        id: true,
        status: true,
        suspectUserId: true,
        ball: { select: { id: true, code: true, status: true } },
      },
    });
    if (!report) return fail("NOT_FOUND", "找不到這筆回報");
    const { count } = await tx.damageReport.updateMany({
      where: { id: report.id, status: "PENDING" },
      data: {
        status: "RESOLVED",
        verdict: input.verdict,
        resolvedById: input.adminId,
        resolvedAt: input.at,
      },
    });
    if (count !== 1) return fail("ALREADY_RESOLVED", "這筆已經判定過了");

    // 球的處置
    const toStatus =
      input.verdict === "SEVERE"
        ? "DAMAGED"
        : (input.ballStatus ?? VERDICT_DEFAULT_BALL_STATUS[input.verdict]);
    // 借出中或已判定遺失的球不在這裡改（遺失請走「球」頁的尋回流程）
    if (
      report.ball.status !== toStatus &&
      report.ball.status !== "BORROWED" &&
      report.ball.status !== "LOST"
    ) {
      await tx.ball.update({ where: { id: report.ball.id }, data: { status: toStatus } });
      await tx.ballEvent.create({
        data: {
          ballId: report.ball.id,
          fromStatus: report.ball.status,
          toStatus,
          reason: `損壞判定：${DAMAGE_VERDICT_LABELS[input.verdict]}`,
          actorId: input.adminId,
          createdAt: input.at,
        },
      });
    }

    // 當事人扣分／賠償
    let creditDelta = 0;
    let levelNote = "";
    let compensation = 0;
    const suspect = report.suspectUserId;
    if (suspect && (input.verdict === "MINOR" || input.verdict === "SEVERE")) {
      const severe = input.verdict === "SEVERE";
      const r = await applyCreditChange(tx, {
        userId: suspect,
        delta: severe ? CREDIT.DAMAGE_SEVERE : CREDIT.DAMAGE_MINOR,
        reason: severe ? "DAMAGE_SEVERE" : "DAMAGE_MINOR",
        note: `球 ${report.ball.code}：${DAMAGE_VERDICT_LABELS[input.verdict]}`,
        refId: report.id,
        actorId: input.adminId,
        at: input.at,
        notifyLevelChange: false, // 等級變化併入下方的判定通知
      });
      creditDelta = r.applied;
      levelNote = levelChangeNote(r);
      if (severe) {
        compensation = BORROW.DAMAGE_COMPENSATION;
        await tx.payment.create({
          data: {
            userId: suspect,
            damageReportId: report.id,
            type: "DAMAGE_COMPENSATION",
            amount: compensation,
            status: "PENDING",
            createdAt: input.at,
          },
        });
      }
    }
    if (suspect) {
      await notify(tx, {
        userId: suspect,
        type: "DAMAGE_VERDICT",
        title: "損壞判定結果",
        body:
          input.verdict === "MINOR" || input.verdict === "SEVERE"
            ? `你借過的球經管理者判定為「${DAMAGE_VERDICT_LABELS[input.verdict]}」：信用 ${creditDelta}${compensation ? `，需賠償 NT$${compensation}` : ""}。${levelNote}`
            : `你借過的球經管理者判定為「${DAMAGE_VERDICT_LABELS[input.verdict]}」，不會扣分。`,
        link: "/me",
        at: input.at,
      });
    }
    return { ok: true as const, creditDelta, compensation };
  });
}

// ── 借用紀錄（FR-12.4） ──────────────────────────────────────────

export async function searchBorrows(
  db: Db,
  input: { q?: string; date?: string; at: Date; take?: number },
) {
  const q = input.q?.trim();
  const range = input.date ? taipeiDayRange(input.at, input.date) : null;
  return db.borrow.findMany({
    where: {
      ...(q
        ? {
            OR: [
              { user: { nickname: { contains: q } } },
              { ball: { code: { contains: q.toUpperCase() } } },
            ],
          }
        : {}),
      ...(range ? { borrowedAt: { gte: range.start, lt: range.end } } : {}),
    },
    orderBy: { borrowedAt: "desc" },
    take: input.take ?? 100,
    select: {
      id: true,
      status: true,
      borrowedAt: true,
      returnedAt: true,
      dueAt: true,
      isOverdue: true,
      fee: true,
      returnCondition: true,
      user: { select: { id: true, nickname: true } },
      ball: { select: { code: true } },
      court: { select: { name: true } },
    },
  });
}

// ── 使用者（FR-12.5） ────────────────────────────────────────────

export async function listUsers(db: Db, q?: string) {
  const users = await db.user.findMany({
    where: q?.trim()
      ? {
          OR: [
            { nickname: { contains: q.trim() } },
            { email: { contains: q.trim().toLowerCase() } },
          ],
        }
      : {},
    orderBy: [{ creditScore: "asc" }, { nickname: "asc" }],
    take: 200,
    select: {
      id: true,
      nickname: true,
      email: true,
      role: true,
      creditScore: true,
      suspendedAt: true,
      isNccuVerified: true,
      _count: { select: { payments: { where: { status: { in: [...UNPAID_PAYMENT_STATUSES] } } } } },
    },
  });
  return users.map(({ _count, ...u }) => ({
    ...u,
    level: creditLevel(u.creditScore),
    unpaidCount: _count.payments,
  }));
}

export async function getUserDetail(db: Db, userId: string) {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      nickname: true,
      email: true,
      role: true,
      creditScore: true,
      points: true,
      suspendedAt: true,
      isNccuVerified: true,
      lateWithdrawCount: true,
      creditEvents: {
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true,
          delta: true,
          reason: true,
          note: true,
          createdAt: true,
          actor: { select: { nickname: true } },
        },
      },
      payments: {
        where: { status: { in: [...UNPAID_PAYMENT_STATUSES] } },
        select: { id: true, type: true, amount: true, discount: true, status: true },
      },
    },
  });
  return user ? { ...user, level: creditLevel(user.creditScore) } : null;
}

export async function adjustCreditByAdmin(
  db: Db,
  input: { userId: string; delta: number; note: string; adminId: string; at: Date },
): Promise<Result<{ before: number; after: number }, "NOT_FOUND">> {
  const exists = await db.user.findUnique({ where: { id: input.userId }, select: { id: true } });
  if (!exists) return fail("NOT_FOUND", "找不到這位使用者");
  return db.$transaction(async (tx) => {
    const r = await applyCreditChange(tx, {
      userId: input.userId,
      delta: input.delta,
      reason: "ADMIN_ADJUST",
      note: input.note,
      actorId: input.adminId,
      at: input.at,
      notifyLevelChange: false,
    });
    if (r.levelBefore !== r.levelAfter) {
      await notify(tx, {
        userId: input.userId,
        type: "CREDIT_LEVEL_CHANGED",
        title: "信用等級變動",
        body: `管理者調整了你的信用分數（${r.before} → ${r.after}）：${input.note}`,
        link: "/me",
        at: input.at,
      });
    }
    return { ok: true as const, before: r.before, after: r.after };
  });
}

/** 解除停權：分數拉回停權門檻（60），清除停權時間。 */
export async function liftSuspension(
  db: Db,
  input: { userId: string; note: string; adminId: string; at: Date },
): Promise<Result<{ after: number }, "NOT_SUSPENDED" | "NOT_FOUND">> {
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: input.userId },
      select: { creditScore: true },
    });
    if (!user) return fail("NOT_FOUND", "找不到這位使用者");
    if (user.creditScore >= CREDIT.SUSPEND_BELOW)
      return fail("NOT_SUSPENDED", "這位使用者沒有被停權");
    const r = await applyCreditChange(tx, {
      userId: input.userId,
      delta: CREDIT.AUTO_RESTORE_SCORE - user.creditScore,
      reason: "ADMIN_ADJUST",
      note: `解除停權：${input.note}`,
      actorId: input.adminId,
      at: input.at,
      notifyLevelChange: false,
    });
    await notify(tx, {
      userId: input.userId,
      type: "CREDIT_RESTORED",
      title: "停權已解除",
      body: `管理者已解除停權，信用分數為 ${r.after}，可以再借球了。`,
      link: "/me",
      at: input.at,
    });
    return { ok: true as const, after: r.after };
  });
}

// ── 置物櫃網址 ────────────────────────────────────────────────────

/** 各球場 Kiosk 的開啟網址（含 kioskKey，只給管理者看）。 */
export async function listKioskLinks(db: Db, baseUrl: string) {
  const courts = await db.court.findMany({
    orderBy: { code: "asc" },
    select: { code: true, name: true, kioskKey: true },
  });
  return courts.map((c) => ({
    code: c.code,
    name: c.name,
    url: `${baseUrl}/kiosk/${c.code}?key=${encodeURIComponent(c.kioskKey)}`,
  }));
}
