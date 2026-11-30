import type { CouponType } from "@/config/rules";
import { UNPAID_PAYMENT_STATUSES, type PaymentMethod } from "@/lib/enums";
import { applyCoupon, billingUnits } from "@/server/services/pricing";
import { formatNT } from "@/lib/format";
import { notify } from "@/server/services/notification";
import { type Db, type Result, fail } from "@/server/types";

/** 模擬付款（FR-5.3、5.4）。不串接任何真實金流。 */

/** 付款頁資料：只有本人看得到（他人或不存在都回 null）。 */
export async function getPaymentForUser(db: Db, paymentId: string, userId: string, at: Date) {
  const payment = await db.payment.findFirst({
    where: { id: paymentId, userId },
    select: {
      id: true,
      type: true,
      amount: true,
      discount: true,
      status: true,
      method: true,
      paidAt: true,
      createdAt: true,
      coupon: { select: { type: true } },
      borrow: {
        select: {
          id: true,
          borrowedAt: true,
          returnedAt: true,
          rateApplied: true,
          isOverdue: true,
          court: { select: { code: true, name: true } },
          ball: { select: { slotNo: true } },
        },
      },
    },
  });
  if (!payment) return null;

  const coupons =
    payment.status === "PAID" || payment.type !== "RENTAL"
      ? []
      : await db.coupon.findMany({
          where: { userId, usedAt: null, expiresAt: { gt: at } },
          orderBy: { expiresAt: "asc" },
          select: { id: true, type: true, expiresAt: true },
        });

  const borrow = payment.borrow;
  const units =
    borrow?.returnedAt != null
      ? billingUnits(borrow.returnedAt.getTime() - borrow.borrowedAt.getTime())
      : null;

  // 這次還球得到／被扣的信用與點數（refId = 借用 id），付款完成後仍顯示
  const rewards = borrow
    ? await Promise.all([
        db.creditEvent.aggregate({
          where: { userId, refId: borrow.id },
          _sum: { delta: true },
        }),
        db.pointTransaction.aggregate({
          where: { userId, refId: borrow.id },
          _sum: { delta: true },
        }),
      ]).then(([c, p]) => ({ credit: c._sum.delta ?? 0, points: p._sum.delta ?? 0 }))
    : null;

  return { ...payment, units, coupons, rewards };
}

/** 未付款項（欠款），舊的在前。 */
export function listUnpaidPayments(db: Db, userId: string) {
  return db.payment.findMany({
    where: { userId, status: { in: [...UNPAID_PAYMENT_STATUSES] } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
}
export type PaymentView = NonNullable<Awaited<ReturnType<typeof getPaymentForUser>>>;

export type PayError = "NOT_FOUND" | "ALREADY_PAID" | "COUPON_INVALID" | "METHOD_REQUIRED";

/**
 * 模擬付款結果：
 * - success：PAID，優惠券標記已使用
 * - failure：FAILED，列入欠款（優惠券不綁定，之後重新付款可再用）
 * 應付 0 元（例如優惠券全額折抵）時不需選付款方式，直接完成。
 */
export async function settlePayment(
  db: Db,
  input: {
    userId: string;
    paymentId: string;
    outcome: "success" | "failure";
    method: PaymentMethod | null;
    couponId: string | null;
    at: Date;
  },
): Promise<Result<{ status: "PAID" | "FAILED"; payable: number }, PayError>> {
  return db.$transaction(async (tx) => {
    const payment = await tx.payment.findFirst({
      where: { id: input.paymentId, userId: input.userId },
      select: {
        id: true,
        type: true,
        amount: true,
        status: true,
        borrow: { select: { rateApplied: true } },
      },
    });
    if (!payment) return fail("NOT_FOUND", "找不到這筆付款");
    if (payment.status === "PAID") return fail("ALREADY_PAID", "這筆已經付過了");

    let couponType: CouponType | null = null;
    if (input.couponId) {
      const coupon = await tx.coupon.findFirst({
        where: {
          id: input.couponId,
          userId: input.userId,
          usedAt: null,
          expiresAt: { gt: input.at },
        },
        select: { type: true },
      });
      // 優惠券只折抵借用費（遺失／損壞賠償不能用）
      if (!coupon || payment.type !== "RENTAL" || !payment.borrow) {
        return fail("COUPON_INVALID", "這張優惠券不能用了");
      }
      couponType = coupon.type as CouponType;
    }
    const { discount, payable } = applyCoupon(
      payment.amount,
      couponType,
      payment.borrow?.rateApplied ?? 0,
    );

    if (payable > 0 && !input.method) return fail("METHOD_REQUIRED", "請選擇付款方式", "method");

    if (input.outcome === "failure" && payable > 0) {
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: "FAILED", method: input.method, discount: 0, couponId: null },
      });
      await notify(tx, {
        userId: input.userId,
        type: "PAYMENT_FAILED",
        title: "付款失敗",
        body: `${formatNT(payable)} 付款沒有成功，已記為欠款；付清前不能借球。`,
        link: `/pay/${payment.id}`,
        at: input.at,
      });
      return { ok: true as const, status: "FAILED" as const, payable };
    }

    // 防止同一張券同時被兩筆付款使用
    if (input.couponId) {
      const { count } = await tx.coupon.updateMany({
        where: { id: input.couponId, usedAt: null },
        data: { usedAt: input.at },
      });
      if (count !== 1) return fail("COUPON_INVALID", "這張優惠券不能用了");
    }
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: "PAID",
        paidAt: input.at,
        method: payable > 0 ? input.method : null,
        discount,
        couponId: input.couponId,
      },
    });
    await notify(tx, {
      userId: input.userId,
      type: "PAYMENT_PAID",
      title: "付款成功",
      body:
        payable > 0
          ? `已付款 ${formatNT(payable)}${discount > 0 ? `（優惠券折抵 ${formatNT(discount)}）` : ""}。`
          : `這筆費用已全額折抵，不用付款。`,
      link: `/pay/${payment.id}`,
      at: input.at,
    });
    return { ok: true as const, status: "PAID" as const, payable };
  });
}
