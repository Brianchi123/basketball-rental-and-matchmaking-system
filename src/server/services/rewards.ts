import { COUPONS, COUPON_TYPES, type CouponType } from "@/config/rules";
import { type Db, type Result, fail } from "@/server/types";

/** 點數兌換（FR-10.2）。 */

const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY_LIMIT = 20;

export function isCouponType(v: unknown): v is CouponType {
  return COUPON_TYPES.includes(v as CouponType);
}

/** 兌換頁資料：點數、可用優惠券、最近點數紀錄。 */
export async function getRewards(db: Db, userId: string, at: Date) {
  const [user, coupons, history] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { points: true } }),
    db.coupon.findMany({
      where: { userId, usedAt: null, expiresAt: { gt: at } },
      orderBy: { expiresAt: "asc" },
      select: { id: true, type: true, expiresAt: true },
    }),
    db.pointTransaction.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: HISTORY_LIMIT,
      select: { id: true, delta: true, type: true, note: true, createdAt: true },
    }),
  ]);
  return { points: user.points, coupons, history };
}

export type RedeemError = "INSUFFICIENT";

/**
 * 以點數兌換優惠券：扣點（條件式更新，點數不足或同時兌換都不會變成負數）、
 * 寫入 PointTransaction（REDEEM）、產生 30 天有效的 Coupon。
 */
export async function redeemCoupon(
  db: Db,
  input: { userId: string; type: CouponType; at: Date },
): Promise<Result<{ couponId: string; expiresAt: Date; points: number }, RedeemError>> {
  const item = COUPONS[input.type];
  return db.$transaction(async (tx) => {
    const { count } = await tx.user.updateMany({
      where: { id: input.userId, points: { gte: item.cost } },
      data: { points: { decrement: item.cost } },
    });
    if (count !== 1) {
      const { points } = await tx.user.findUniqueOrThrow({
        where: { id: input.userId },
        select: { points: true },
      });
      return fail(
        "INSUFFICIENT",
        `點數不足：${item.label} 需要 ${item.cost} 點，你有 ${points} 點`,
      );
    }
    const expiresAt = new Date(input.at.getTime() + item.validDays * DAY_MS);
    const coupon = await tx.coupon.create({
      data: { userId: input.userId, type: input.type, expiresAt, createdAt: input.at },
      select: { id: true },
    });
    await tx.pointTransaction.create({
      data: {
        userId: input.userId,
        delta: -item.cost,
        type: "REDEEM",
        note: `兌換${item.label}`,
        refId: coupon.id,
        createdAt: input.at,
      },
    });
    const { points } = await tx.user.findUniqueOrThrow({
      where: { id: input.userId },
      select: { points: true },
    });
    return { ok: true as const, couponId: coupon.id, expiresAt, points };
  });
}
