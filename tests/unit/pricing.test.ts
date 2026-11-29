import { describe, expect, it } from "vitest";
import { BORROW, CREDIT } from "@/config/rules";
import {
  applyCoupon,
  billingUnits,
  dueAtFor,
  overduePenalty,
  rateFor,
  rentalFee,
  withinProblemGrace,
} from "@/server/services/pricing";

const MIN = 60_000;
const T0 = new Date("2026-12-01T10:00:00+08:00");
const after = (min: number, sec = 0) => new Date(T0.getTime() + min * MIN + sec * 1000);

describe("計費（§4.1）", () => {
  it("T-P1：借 1 分鐘 → 1 單位；30 分 → 1 單位；31 分 → 2 單位", () => {
    expect(billingUnits(1 * MIN)).toBe(1);
    expect(billingUnits(30 * MIN)).toBe(1);
    expect(billingUnits(31 * MIN)).toBe(2);
    expect(billingUnits(0)).toBe(1); // 最少 1 單位
    expect(billingUnits(30 * MIN + 1000)).toBe(2); // 未滿一單位以一單位計
  });

  it("T-P2：一般 75 分鐘 = 3 × 20 = 60；政大 75 分鐘 = 3 × 10 = 30", () => {
    expect(rentalFee(T0, after(75), rateFor({ isNccuVerified: false }))).toBe(60);
    expect(rentalFee(T0, after(75), rateFor({ isNccuVerified: true }))).toBe(30);
    expect(rateFor({ isNccuVerified: false })).toBe(BORROW.RATE_GENERAL);
    expect(rateFor({ isNccuVerified: true })).toBe(BORROW.RATE_NCCU);
  });

  it("T-P3：NT$10 折價券使 10 → 0（不得為負）；免費 30 分鐘券折抵一單位（依會員費率）", () => {
    expect(applyCoupon(10, "DISCOUNT_10", 10)).toEqual({ discount: 10, payable: 0 });
    expect(applyCoupon(5, "DISCOUNT_10", 10)).toEqual({ discount: 5, payable: 0 });
    expect(applyCoupon(60, "DISCOUNT_10", 20)).toEqual({ discount: 10, payable: 50 });
    expect(applyCoupon(60, "FREE_30MIN", 20)).toEqual({ discount: 20, payable: 40 });
    expect(applyCoupon(30, "FREE_30MIN", 10)).toEqual({ discount: 10, payable: 20 });
    expect(applyCoupon(30, null, 10)).toEqual({ discount: 0, payable: 30 });
  });

  it("T-P4（純函式部分）：借出 5 分鐘內可回報問題，超過不行", () => {
    expect(withinProblemGrace(T0, after(2))).toBe(true);
    expect(withinProblemGrace(T0, after(BORROW.PROBLEM_REPORT_GRACE_MIN))).toBe(true);
    expect(withinProblemGrace(T0, after(BORROW.PROBLEM_REPORT_GRACE_MIN, 1))).toBe(false);
  });

  it("到期時間 = 借出 + 3 小時", () => {
    expect(dueAtFor(T0).getTime() - T0.getTime()).toBe(BORROW.MAX_BORROW_MIN * MIN);
  });
});

describe("逾期扣分（§4.4、T-C2）", () => {
  const due = T0;
  it("未逾期 0；逾期 1 分 −5；61 分 −15；10 小時 −30（上限）", () => {
    expect(overduePenalty(due, due)).toBe(0);
    expect(overduePenalty(due, after(1))).toBe(-5);
    expect(overduePenalty(due, after(61))).toBe(-15);
    expect(overduePenalty(due, after(600))).toBe(CREDIT.OVERDUE_CAP);
  });
});
