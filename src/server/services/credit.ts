import { CREDIT, RESERVATION } from "@/config/rules";
import type { CreditEventReason } from "@/lib/enums";
import type { Tx } from "@/server/types";

export type CreditLevel = "NORMAL" | "WARNING" | "SUSPENDED";

export const CREDIT_LEVEL_LABELS: Record<CreditLevel, string> = {
  NORMAL: "正常",
  WARNING: "警示",
  SUSPENDED: "停權",
};

/** §4.4：< 60 停權、60–79 警示、≥ 80 正常。 */
export function creditLevel(score: number): CreditLevel {
  if (score < CREDIT.SUSPEND_BELOW) return "SUSPENDED";
  if (score < CREDIT.WARNING_BELOW) return "WARNING";
  return "NORMAL";
}

export function canReserveByCredit(score: number): boolean {
  return score >= RESERVATION.MIN_CREDIT;
}

export function canBorrowByCredit(score: number): boolean {
  return score >= CREDIT.SUSPEND_BELOW;
}

/**
 * 調整信用分數並寫入 CreditEvent（需在 transaction 內呼叫）。
 * - 分數限制在 0–CREDIT.MAX；實際變動量（可能因上限被截掉）寫入事件
 * - 跌破停權門檻時記錄 suspendedAt；回到門檻以上時清除
 * 回傳調整前後的分數與等級，呼叫端可據此通知（Phase 8）。
 */
export async function applyCreditChange(
  tx: Tx,
  input: {
    userId: string;
    delta: number;
    reason: CreditEventReason;
    note: string;
    refId?: string;
    actorId?: string;
    at: Date;
  },
) {
  const user = await tx.user.findUniqueOrThrow({
    where: { id: input.userId },
    select: { creditScore: true, suspendedAt: true },
  });
  const before = user.creditScore;
  const after = Math.min(CREDIT.MAX, Math.max(0, before + input.delta));
  const applied = after - before;

  if (applied !== 0 || input.delta !== 0) {
    await tx.creditEvent.create({
      data: {
        userId: input.userId,
        delta: applied,
        reason: input.reason,
        note: input.note,
        refId: input.refId,
        actorId: input.actorId,
        createdAt: input.at,
      },
    });
  }

  const suspendedNow = after < CREDIT.SUSPEND_BELOW;
  await tx.user.update({
    where: { id: input.userId },
    data: {
      creditScore: after,
      suspendedAt: suspendedNow ? (user.suspendedAt ?? input.at) : null,
    },
  });

  return {
    before,
    after,
    applied,
    levelBefore: creditLevel(before),
    levelAfter: creditLevel(after),
  };
}
