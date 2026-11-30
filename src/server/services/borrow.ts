import { BORROW, CREDIT, POINTS } from "@/config/rules";
import {
  BALL_EVENT_REASONS,
  UNPAID_PAYMENT_STATUSES,
  type DamageProblemType,
  type ReturnCondition,
} from "@/lib/enums";
import { formatNT, formatTime } from "@/lib/format";
import { getAvailableCount } from "@/server/services/court";
import { applyCreditChange, canBorrowByCredit } from "@/server/services/credit";
import { consumeToken } from "@/server/services/kiosk";
import { notify } from "@/server/services/notification";
import { awardPoints } from "@/server/services/points";
import {
  dueAtFor,
  overdueMinutes,
  overduePenalty,
  rateFor,
  rentalFee,
  withinProblemGrace,
} from "@/server/services/pricing";
import { type Db, type Result, type Tx, fail } from "@/server/types";

/** 借球、還球、回報問題（FR-3.4、FR-4、FR-5.1–5.2）。 */

// ── 共用查詢 ─────────────────────────────────────────────────────

const activeBorrowSelect = {
  id: true,
  borrowedAt: true,
  dueAt: true,
  rateApplied: true,
  isOverdue: true,
  courtId: true,
  court: { select: { code: true, name: true } },
  ball: { select: { id: true, code: true, slotNo: true } },
} as const;

export function getActiveBorrow(db: Db | Tx, userId: string) {
  return db.borrow.findFirst({
    where: { userId, status: "ACTIVE" },
    select: activeBorrowSelect,
  });
}
export type ActiveBorrow = NonNullable<Awaited<ReturnType<typeof getActiveBorrow>>>;

async function unpaidTotal(db: Db | Tx, userId: string): Promise<number> {
  const debts = await db.payment.findMany({
    where: { userId, status: { in: [...UNPAID_PAYMENT_STATUSES] } },
    select: { amount: true, discount: true },
  });
  return debts.reduce((s, d) => s + Math.max(0, d.amount - d.discount), 0);
}

/** 使用者所屬（JOINED）揪團在此球場的有效保留（FR-8.4）；已過期但排程尚未處理的不算。 */
function findClaimableReservation(db: Db | Tx, userId: string, courtId: string, at: Date) {
  return db.reservation.findFirst({
    where: {
      courtId,
      status: "ACTIVE",
      expiresAt: { gt: at },
      group: { members: { some: { userId, status: "JOINED" } } },
    },
    select: { id: true, groupId: true, expiresAt: true },
  });
}

// ── 借球前檢查（FR-4.1，依序） ───────────────────────────────────

export type IneligibleReason = "HAS_ACTIVE" | "HAS_DEBT" | "SUSPENDED" | "NO_BALL";

async function checkEligibility(
  db: Db | Tx,
  user: { id: string; creditScore: number },
  courtId: string,
  claiming: boolean,
  at: Date,
): Promise<Result<{ available: number }, IneligibleReason>> {
  const active = await db.borrow.count({ where: { userId: user.id, status: "ACTIVE" } });
  if (active >= BORROW.MAX_ACTIVE_BORROWS) {
    return fail("HAS_ACTIVE", "你手上已經有一顆球了，先還球才能再借");
  }
  const debt = await unpaidTotal(db, user.id);
  if (debt > 0) return fail("HAS_DEBT", `你還有 ${formatNT(debt)} 未付款，付清後才能借球`);
  if (!canBorrowByCredit(user.creditScore)) {
    return fail(
      "SUSPENDED",
      `信用分數 ${user.creditScore}，低於 ${CREDIT.SUSPEND_BELOW} 暫時不能借球（揪團、回報人潮照常）`,
    );
  }
  const available = await getAvailableCount(db, courtId, at);
  if (!claiming && available <= 0) return fail("NO_BALL", "這裡暫時沒球可借，看看附近其他球場");
  return { ok: true, available };
}

// ── 掃碼後的動作判斷（FR-3.4） ───────────────────────────────────

export type ScanDecision =
  | { kind: "RETURN"; borrow: ActiveBorrow }
  | { kind: "WRONG_COURT"; borrow: ActiveBorrow }
  | {
      kind: "CLAIM" | "BORROW";
      eligibility: Awaited<ReturnType<typeof checkEligibility>>;
      rate: number;
      reservation: { id: string; expiresAt: Date } | null;
    };

export async function decideScanAction(
  db: Db,
  userId: string,
  courtId: string,
  at: Date,
): Promise<ScanDecision> {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, creditScore: true, isNccuVerified: true },
  });
  const active = await getActiveBorrow(db, userId);
  if (active)
    return { kind: active.courtId === courtId ? "RETURN" : "WRONG_COURT", borrow: active };

  const reservation = await findClaimableReservation(db, userId, courtId, at);
  return {
    kind: reservation ? "CLAIM" : "BORROW",
    eligibility: await checkEligibility(db, user, courtId, Boolean(reservation), at),
    rate: rateFor(user),
    reservation,
  };
}

// ── 借球（含領取保留球） ─────────────────────────────────────────

/** 在 transaction 中途放棄並回傳結果（整個 transaction 會 rollback）。 */
class Abort<E extends string> extends Error {
  constructor(readonly result: { ok: false; error: E; message: string }) {
    super(result.message);
  }
}

export type BorrowError = IneligibleReason | "TOKEN_INVALID" | "NOT_ELIGIBLE";

async function borrowInTx(
  tx: Tx,
  input: { userId: string; courtId: string; at: Date; token?: string; viaReborrow?: boolean },
): Promise<{ borrowId: string; slotNo: number; ballCode: string; claimed: boolean; dueAt: Date }> {
  const user = await tx.user.findUniqueOrThrow({
    where: { id: input.userId },
    select: { id: true, creditScore: true, isNccuVerified: true },
  });
  const reservation = await findClaimableReservation(tx, user.id, input.courtId, input.at);
  const check = await checkEligibility(tx, user, input.courtId, Boolean(reservation), input.at);
  if (!check.ok) throw new Abort(check);

  // 指派一顆 AVAILABLE 的球；以 updateMany 條件更新確保同一顆球不會被借兩次（T-K2）
  const ball = await tx.ball.findFirst({
    where: { courtId: input.courtId, status: "AVAILABLE" },
    orderBy: { slotNo: "asc" },
    select: { id: true, code: true, slotNo: true },
  });
  if (!ball) throw new Abort(fail("NO_BALL", "這裡暫時沒球可借，看看附近其他球場"));
  const { count } = await tx.ball.updateMany({
    where: { id: ball.id, status: "AVAILABLE" },
    data: { status: "BORROWED" },
  });
  if (count !== 1) throw new Abort(fail("NO_BALL", "剛好被別人借走了，請重新掃描"));

  const action = reservation ? BALL_EVENT_REASONS.CLAIM : BALL_EVENT_REASONS.BORROW;
  if (input.token) {
    const consumed = await consumeToken(tx, {
      token: input.token,
      userId: user.id,
      action: reservation ? "CLAIM_RESERVATION" : "BORROW",
      slotNo: ball.slotNo,
      at: input.at,
    });
    if (!consumed) throw new Abort(fail("TOKEN_INVALID", "QR Code 已失效，請重新掃描"));
  }

  const dueAt = dueAtFor(input.at);
  const borrow = await tx.borrow.create({
    data: {
      userId: user.id,
      ballId: ball.id,
      courtId: input.courtId,
      reservationId: reservation?.id,
      borrowedAt: input.at,
      dueAt,
      status: "ACTIVE",
      rateApplied: rateFor(user),
      viaReborrow: input.viaReborrow ?? false,
    },
    select: { id: true },
  });
  await tx.ballEvent.create({
    data: {
      ballId: ball.id,
      fromStatus: "AVAILABLE",
      toStatus: "BORROWED",
      reason: action,
      actorId: user.id,
      createdAt: input.at,
    },
  });
  if (reservation) {
    await tx.reservation.update({
      where: { id: reservation.id },
      data: { status: "FULFILLED", closedAt: input.at },
    });
  }
  const court = await tx.court.findUniqueOrThrow({
    where: { id: input.courtId },
    select: { name: true },
  });
  await notify(tx, {
    userId: user.id,
    type: "BORROW_SUCCESS",
    title: reservation ? "已領取保留球" : "借球成功",
    body: `${court.name} 第 ${ball.slotNo} 格已開啟，請在 ${formatTime(dueAt)} 前還回同一個置物櫃。`,
    link: "/borrow/current",
    at: input.at,
  });
  return {
    borrowId: borrow.id,
    slotNo: ball.slotNo,
    ballCode: ball.code,
    claimed: Boolean(reservation),
    dueAt,
  };
}

/** 掃碼確認借球（FR-4.2）或領取保留球（FR-8.4）。token 與借球在同一個 transaction。 */
export async function borrowWithToken(
  db: Db,
  input: { userId: string; token: string; at: Date },
): Promise<Result<Awaited<ReturnType<typeof borrowInTx>>, BorrowError>> {
  try {
    return await db.$transaction(async (tx) => {
      const row = await tx.kioskToken.findUnique({
        where: { token: input.token },
        select: { courtId: true, usedAt: true, expiresAt: true },
      });
      if (!row || row.usedAt || row.expiresAt.getTime() <= input.at.getTime()) {
        throw new Abort(fail("TOKEN_INVALID", "QR Code 已失效，請重新掃描"));
      }
      const r = await borrowInTx(tx, { ...input, courtId: row.courtId });
      return { ok: true as const, ...r };
    });
  } catch (e) {
    if (e instanceof Abort) return e.result as { ok: false; error: BorrowError; message: string };
    throw e;
  }
}

// ── 回報球有問題（FR-4.4） ───────────────────────────────────────

export type ProblemError = "NOT_FOUND" | "TOO_LATE";

export async function reportProblem(
  db: Db,
  input: {
    userId: string;
    borrowId: string;
    problemType: DamageProblemType;
    description: string;
    at: Date;
  },
): Promise<Result<{ slotNo: number; courtId: string }, ProblemError>> {
  try {
    return await db.$transaction(async (tx) => {
      const borrow = await tx.borrow.findFirst({
        where: { id: input.borrowId, userId: input.userId, status: "ACTIVE" },
        select: {
          id: true,
          borrowedAt: true,
          courtId: true,
          ballId: true,
          ball: { select: { slotNo: true } },
        },
      });
      if (!borrow) throw new Abort(fail("NOT_FOUND", "找不到借用中的球"));
      if (!withinProblemGrace(borrow.borrowedAt, input.at)) {
        throw new Abort(
          fail(
            "TOO_LATE",
            `已超過借出後 ${BORROW.PROBLEM_REPORT_GRACE_MIN} 分鐘，請在還球時選「有損壞」回報`,
          ),
        );
      }

      // 上一位借用者（供管理者判定是誰弄壞的）：只看「正常歸還」的借用，
      // 只是回報問題而取消的人不是嫌疑人
      const previous = await tx.borrow.findFirst({
        where: {
          ballId: borrow.ballId,
          id: { not: borrow.id },
          status: "RETURNED",
          borrowedAt: { lt: borrow.borrowedAt },
        },
        orderBy: { borrowedAt: "desc" },
        select: { id: true, userId: true },
      });

      await tx.borrow.update({
        where: { id: borrow.id },
        data: { status: "CANCELLED_PROBLEM", returnedAt: input.at, fee: 0 },
      });
      await tx.ball.update({
        where: { id: borrow.ballId },
        data: { status: "PENDING_INSPECTION" },
      });
      await tx.ballEvent.create({
        data: {
          ballId: borrow.ballId,
          fromStatus: "BORROWED",
          toStatus: "PENDING_INSPECTION",
          reason: BALL_EVENT_REASONS.PROBLEM_REPORT,
          actorId: input.userId,
          createdAt: input.at,
        },
      });
      await tx.damageReport.create({
        data: {
          ballId: borrow.ballId,
          borrowId: previous?.id ?? null,
          reporterId: input.userId,
          suspectUserId: previous?.userId ?? null,
          source: "PRE_BORROW",
          problemType: input.problemType,
          description: input.description,
          status: "PENDING",
          createdAt: input.at,
        },
      });
      return { ok: true as const, slotNo: borrow.ball.slotNo, courtId: borrow.courtId };
    });
  } catch (e) {
    if (e instanceof Abort) return e.result as { ok: false; error: ProblemError; message: string };
    throw e;
  }
}

/**
 * 回報問題後「改借另一顆」：不必重新掃碼，但只限剛剛取消的那次借用、同一球場、
 * 且仍在回報期限內（人還在置物櫃前）。
 */
export async function reborrowAfterProblem(
  db: Db,
  input: { userId: string; cancelledBorrowId: string; at: Date },
): Promise<Result<Awaited<ReturnType<typeof borrowInTx>>, BorrowError | "NOT_FOUND">> {
  try {
    return await db.$transaction(async (tx) => {
      const cancelled = await tx.borrow.findFirst({
        where: { id: input.cancelledBorrowId, userId: input.userId, status: "CANCELLED_PROBLEM" },
        select: { courtId: true, returnedAt: true, viaReborrow: true },
      });
      if (!cancelled?.returnedAt || !withinProblemGrace(cancelled.returnedAt, input.at)) {
        throw new Abort(fail("NOT_FOUND", "請重新到置物櫃掃描 QR Code 借球"));
      }
      // 免掃碼改借只限一次：改借來的這顆又有問題，就要重新掃碼（避免一直免費使用）
      if (cancelled.viaReborrow) {
        throw new Abort(fail("NOT_FOUND", "這顆也有問題嗎？請重新掃描置物櫃上的 QR Code 再借一次"));
      }
      const r = await borrowInTx(tx, {
        userId: input.userId,
        courtId: cancelled.courtId,
        at: input.at,
        viaReborrow: true,
      });
      return { ok: true as const, ...r };
    });
  } catch (e) {
    if (e instanceof Abort) return e.result as { ok: false; error: BorrowError; message: string };
    throw e;
  }
}

// ── 還球（FR-5.1、5.2） ──────────────────────────────────────────

export type ReturnError = "TOKEN_INVALID" | "NO_ACTIVE" | "WRONG_COURT";

export interface ReturnOutcome {
  borrowId: string;
  slotNo: number;
  fee: number;
  paymentId: string | null;
  overdueMinutes: number;
  creditDelta: number;
  pointsAwarded: number;
}

export async function returnWithToken(
  db: Db,
  input: {
    userId: string;
    token: string;
    condition: ReturnCondition;
    description: string;
    at: Date;
  },
): Promise<Result<ReturnOutcome, ReturnError>> {
  try {
    return await db.$transaction(async (tx) => {
      const tokenRow = await tx.kioskToken.findUnique({
        where: { token: input.token },
        select: { courtId: true, usedAt: true, expiresAt: true },
      });
      if (!tokenRow || tokenRow.usedAt || tokenRow.expiresAt.getTime() <= input.at.getTime()) {
        throw new Abort(fail("TOKEN_INVALID", "QR Code 已失效，請重新掃描"));
      }
      const borrow = await getActiveBorrow(tx, input.userId);
      if (!borrow) throw new Abort(fail("NO_ACTIVE", "你目前沒有借用中的球"));
      if (borrow.courtId !== tokenRow.courtId) {
        throw new Abort(fail("WRONG_COURT", `這顆球要還到 ${borrow.court.name}`));
      }
      const damaged = input.condition === "DAMAGED";
      const consumed = await consumeToken(tx, {
        token: input.token,
        userId: input.userId,
        action: "RETURN",
        slotNo: borrow.ball.slotNo,
        at: input.at,
      });
      if (!consumed) throw new Abort(fail("TOKEN_INVALID", "QR Code 已失效，請重新掃描"));

      const fee = rentalFee(borrow.borrowedAt, input.at, borrow.rateApplied);
      const lateMin = overdueMinutes(borrow.dueAt, input.at);
      await tx.borrow.update({
        where: { id: borrow.id },
        data: {
          status: "RETURNED",
          returnedAt: input.at,
          returnCondition: input.condition,
          fee,
          isOverdue: lateMin > 0 || borrow.isOverdue,
        },
      });

      const toStatus = damaged ? "PENDING_INSPECTION" : "AVAILABLE";
      await tx.ball.update({ where: { id: borrow.ball.id }, data: { status: toStatus } });
      await tx.ballEvent.create({
        data: {
          ballId: borrow.ball.id,
          fromStatus: "BORROWED",
          toStatus,
          reason: damaged ? BALL_EVENT_REASONS.RETURN_DAMAGED : BALL_EVENT_REASONS.RETURN,
          actorId: input.userId,
          createdAt: input.at,
        },
      });
      if (damaged) {
        await tx.damageReport.create({
          data: {
            ballId: borrow.ball.id,
            borrowId: borrow.id,
            reporterId: input.userId,
            suspectUserId: input.userId,
            source: "RETURN",
            description: input.description,
            status: "PENDING",
            createdAt: input.at,
          },
        });
      }

      // 信用與點數：逾期扣分（上限 −30）；準時且回報正常 +2 信用、+3 點
      let creditDelta = 0;
      let pointsAwarded = 0;
      if (lateMin > 0) {
        const r = await applyCreditChange(tx, {
          userId: input.userId,
          delta: overduePenalty(borrow.dueAt, input.at),
          reason: "OVERDUE",
          note: `逾期 ${Math.ceil(lateMin)} 分鐘歸還`,
          refId: borrow.id,
          at: input.at,
        });
        creditDelta = r.applied;
      } else if (!damaged && !borrow.isOverdue) {
        const r = await applyCreditChange(tx, {
          userId: input.userId,
          delta: CREDIT.ON_TIME_RETURN,
          reason: "ON_TIME",
          note: "準時歸還",
          refId: borrow.id,
          at: input.at,
        });
        creditDelta = r.applied;
        await awardPoints(tx, {
          userId: input.userId,
          delta: POINTS.ON_TIME_RETURN,
          type: "ON_TIME_RETURN",
          note: "準時歸還",
          refId: borrow.id,
          at: input.at,
        });
        pointsAwarded = POINTS.ON_TIME_RETURN;
      }

      const payment =
        fee > 0
          ? await tx.payment.create({
              data: {
                userId: input.userId,
                borrowId: borrow.id,
                type: "RENTAL",
                amount: fee,
                status: "PENDING",
                createdAt: input.at,
              },
              select: { id: true },
            })
          : null;

      return {
        ok: true as const,
        borrowId: borrow.id,
        slotNo: borrow.ball.slotNo,
        fee,
        paymentId: payment?.id ?? null,
        overdueMinutes: Math.ceil(lateMin),
        creditDelta,
        pointsAwarded,
      };
    });
  } catch (e) {
    if (e instanceof Abort) return e.result as { ok: false; error: ReturnError; message: string };
    throw e;
  }
}

/** 借用中頁面所需資料。 */
export async function getCurrentBorrowView(db: Db, userId: string, at: Date) {
  const borrow = await getActiveBorrow(db, userId);
  if (!borrow) return null;
  return {
    ...borrow,
    canReportProblem: withinProblemGrace(borrow.borrowedAt, at),
    problemDeadline: new Date(
      borrow.borrowedAt.getTime() + BORROW.PROBLEM_REPORT_GRACE_MIN * 60_000,
    ),
  };
}

/** 剛回報問題取消的借用（仍在回報期限內才回傳），供「改借另一顆」畫面使用。 */
export async function getRecentProblemCancel(db: Db, userId: string, borrowId: string, at: Date) {
  const b = await db.borrow.findFirst({
    where: { id: borrowId, userId, status: "CANCELLED_PROBLEM" },
    select: { id: true, returnedAt: true, court: { select: { code: true, name: true } } },
  });
  if (!b?.returnedAt || !withinProblemGrace(b.returnedAt, at)) return null;
  return { id: b.id, court: b.court };
}
