import { UNPAID_PAYMENT_STATUSES } from "@/lib/enums";
import { creditLevel } from "@/server/services/credit";
import type { Db } from "@/server/types";

/** 個人頁資料（FR-1.4）。僅供本人檢視。 */
export async function getProfile(db: Db, userId: string, at: Date) {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      nickname: true,
      role: true,
      isNccuVerified: true,
      nccuEmail: true,
      creditScore: true,
      points: true,
      suspendedAt: true,
      lateWithdrawCount: true,
    },
  });

  const [coupons, borrows, debts, memberships] = await Promise.all([
    db.coupon.findMany({
      where: { userId, usedAt: null, expiresAt: { gt: at } },
      orderBy: { expiresAt: "asc" },
      select: { id: true, type: true, expiresAt: true },
    }),
    db.borrow.findMany({
      where: { userId },
      orderBy: { borrowedAt: "desc" },
      take: 20,
      select: {
        id: true,
        status: true,
        borrowedAt: true,
        returnedAt: true,
        dueAt: true,
        isOverdue: true,
        fee: true,
        court: { select: { code: true, name: true } },
        ball: { select: { slotNo: true } },
      },
    }),
    db.payment.findMany({
      where: { userId, status: { in: [...UNPAID_PAYMENT_STATUSES] } },
      orderBy: { createdAt: "asc" },
      select: { id: true, type: true, amount: true, discount: true, status: true, createdAt: true },
    }),
    db.groupMember.findMany({
      where: { userId, status: { in: ["JOINED", "WAITLISTED"] } },
      orderBy: { group: { startAt: "desc" } },
      take: 20,
      select: {
        status: true,
        group: {
          select: {
            id: true,
            startAt: true,
            status: true,
            organizerId: true,
            court: { select: { code: true, name: true } },
          },
        },
      },
    }),
  ]);

  const debtTotal = debts.reduce((s, d) => s + Math.max(0, d.amount - d.discount), 0);

  return {
    user,
    credit: { score: user.creditScore, level: creditLevel(user.creditScore) },
    coupons,
    borrows,
    debts,
    debtTotal,
    groups: memberships.map((m) => ({
      ...m.group,
      memberStatus: m.status,
      isOrganizer: m.group.organizerId === userId,
    })),
  };
}
