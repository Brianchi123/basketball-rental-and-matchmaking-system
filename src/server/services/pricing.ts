import { BORROW, COUPONS, CREDIT, type CouponType } from "@/config/rules";

/** 計費與逾期扣分（spec.md §4.1、§4.4）。純函式，前後端共用。 */

const MIN_MS = 60_000;
const UNIT_MS = BORROW.BILLING_UNIT_MIN * MIN_MS;

/** 計費單位數：每 30 分鐘一單位，未滿一單位以一單位計，最少 1 單位。 */
export function billingUnits(durationMs: number): number {
  return Math.max(1, Math.ceil(Math.max(0, durationMs) / UNIT_MS));
}

/** 會員費率（每單位）：政大會員半價。 */
export function rateFor(user: { isNccuVerified: boolean }): number {
  return user.isNccuVerified ? BORROW.RATE_NCCU : BORROW.RATE_GENERAL;
}

/** 借用費（折抵前）。 */
export function rentalFee(borrowedAt: Date, returnedAt: Date, rate: number): number {
  return billingUnits(returnedAt.getTime() - borrowedAt.getTime()) * rate;
}

/**
 * 套用優惠券（每次結帳最多 1 張）：
 * - NT$10 折價券：折抵 10 元
 * - 免費 30 分鐘券：折抵一個計費單位（依借用時的會員費率）
 * 應付金額最低為 0。
 */
export function applyCoupon(
  amount: number,
  coupon: CouponType | null,
  rate: number,
): { discount: number; payable: number } {
  let discount = 0;
  if (coupon) {
    const def = COUPONS[coupon];
    discount = (def.discountAmount ?? 0) + (def.freeUnits ?? 0) * rate;
  }
  discount = Math.min(discount, amount);
  return { discount, payable: amount - discount };
}

/** 逾期分鐘數（未逾期為 0）。 */
export function overdueMinutes(dueAt: Date, returnedAt: Date): number {
  return Math.max(0, (returnedAt.getTime() - dueAt.getTime()) / MIN_MS);
}

/** 逾期扣分：每滿／未滿 30 分鐘扣 5 分，單次上限 −30；未逾期為 0。 */
export function overduePenalty(dueAt: Date, returnedAt: Date): number {
  const ms = returnedAt.getTime() - dueAt.getTime();
  if (ms <= 0) return 0;
  return Math.max(CREDIT.OVERDUE_CAP, Math.ceil(ms / UNIT_MS) * CREDIT.OVERDUE_PER_UNIT);
}

/** 是否仍在「回報球有問題可免費取消」的時間內。 */
export function withinProblemGrace(borrowedAt: Date, at: Date): boolean {
  return at.getTime() - borrowedAt.getTime() <= BORROW.PROBLEM_REPORT_GRACE_MIN * MIN_MS;
}

/** 到期時間 = 借出 + 借用上限。 */
export function dueAtFor(borrowedAt: Date): Date {
  return new Date(borrowedAt.getTime() + BORROW.MAX_BORROW_MIN * MIN_MS);
}
