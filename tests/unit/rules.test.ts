import { describe, expect, it } from "vitest";
import { BORROW, CREDIT, GROUP, RESERVATION, KIOSK, COUPONS } from "@/config/rules";

describe("rules.ts 業務參數（spec.md §4）", () => {
  it("計費：一般 20、政大半價 10、每 30 分鐘一單位、上限 3 小時", () => {
    expect(BORROW.BILLING_UNIT_MIN).toBe(30);
    expect(BORROW.RATE_GENERAL).toBe(20);
    expect(BORROW.RATE_NCCU).toBe(BORROW.RATE_GENERAL / 2);
    expect(BORROW.MAX_BORROW_MIN).toBe(180);
  });

  it("信用門檻：停權 < 警示 ≤ 保留門檻 ≤ 上限", () => {
    expect(CREDIT.SUSPEND_BELOW).toBeLessThan(CREDIT.WARNING_BELOW);
    expect(RESERVATION.MIN_CREDIT).toBe(CREDIT.WARNING_BELOW);
    expect(CREDIT.INITIAL).toBeLessThanOrEqual(CREDIT.MAX);
    expect(CREDIT.OVERDUE_CAP).toBeLessThan(CREDIT.OVERDUE_PER_UNIT);
  });

  it("揪團人數 2–20、Kiosk token 有效期長於換發間隔", () => {
    expect(GROUP.MIN_PLAYERS).toBe(2);
    expect(GROUP.MAX_PLAYERS).toBe(20);
    expect(KIOSK.TOKEN_VALID_SEC).toBeGreaterThan(KIOSK.TOKEN_ROTATE_SEC);
  });

  it("優惠券：折價券 50 點、免費 30 分鐘券 100 點，皆 30 天有效", () => {
    expect(COUPONS.DISCOUNT_10.cost).toBe(50);
    expect(COUPONS.FREE_30MIN.cost).toBe(100);
    expect(COUPONS.DISCOUNT_10.validDays).toBe(30);
    expect(COUPONS.FREE_30MIN.validDays).toBe(30);
  });
});
