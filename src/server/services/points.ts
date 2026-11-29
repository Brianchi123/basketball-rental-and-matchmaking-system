import type { PointTransactionType } from "@/lib/enums";
import type { Tx } from "@/server/types";

/** 點數異動一律寫入 PointTransaction（FR-10.1）。需在 transaction 內呼叫。 */
export async function awardPoints(
  tx: Tx,
  input: {
    userId: string;
    delta: number;
    type: PointTransactionType;
    note: string;
    refId?: string;
    at: Date;
  },
) {
  await tx.pointTransaction.create({
    data: {
      userId: input.userId,
      delta: input.delta,
      type: input.type,
      note: input.note,
      refId: input.refId,
      createdAt: input.at,
    },
  });
  return tx.user.update({
    where: { id: input.userId },
    data: { points: { increment: input.delta } },
    select: { points: true },
  });
}
