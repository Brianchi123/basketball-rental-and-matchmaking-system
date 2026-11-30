import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { BORROW, CREDIT, KIOSK, POINTS } from "@/config/rules";
import {
  borrowWithToken,
  decideScanAction,
  reborrowAfterProblem,
  reportProblem,
  returnWithToken,
} from "@/server/services/borrow";
import {
  authenticateKiosk,
  currentKioskToken,
  findTokenByShortCode,
  getKioskState,
  inspectToken,
} from "@/server/services/kiosk";
import { settlePayment } from "@/server/services/payment";
import { clearDatabase, createTestCourt, createTestPrisma, createTestUser } from "./helpers";

const prisma = createTestPrisma();
const T0 = new Date("2026-12-01T10:00:00+08:00");
const MIN = 60_000;
const SEC = 1000;
const at = (ms: number) => new Date(T0.getTime() + ms);

async function tokenFor(courtId: string, when = T0) {
  return (await currentKioskToken(prisma, courtId, when)).token;
}

describe("Kiosk 動態 token（FR-3、T-K1）", () => {
  beforeEach(() => clearDatabase(prisma));
  afterAll(() => prisma.$disconnect());

  it("kioskKey 錯誤或缺少時驗證失敗", async () => {
    const court = await createTestCourt(prisma, 1);
    expect(await authenticateKiosk(prisma, court.code, court.kioskKey)).toMatchObject({
      code: court.code,
    });
    expect(await authenticateKiosk(prisma, court.code, "wrong")).toBeNull();
    expect(await authenticateKiosk(prisma, court.code, null)).toBeNull();
  });

  it(`每 ${KIOSK.TOKEN_ROTATE_SEC} 秒換新；token 為 32 bytes base64url，短代碼 6 碼`, async () => {
    const court = await createTestCourt(prisma, 1);
    const a = await currentKioskToken(prisma, court.id, T0);
    const same = await currentKioskToken(prisma, court.id, at(10 * SEC));
    const next = await currentKioskToken(prisma, court.id, at(KIOSK.TOKEN_ROTATE_SEC * SEC));
    expect(same.token).toBe(a.token);
    expect(next.token).not.toBe(a.token);
    expect(Buffer.from(a.token, "base64url")).toHaveLength(KIOSK.TOKEN_BYTES);
    expect(a.shortCode).toMatch(/^\d{6}$/);
  });

  it(`T-K1：超過 ${KIOSK.TOKEN_VALID_SEC} 秒失效；使用過的 token 再用失敗`, async () => {
    const court = await createTestCourt(prisma, 2);
    const user = await createTestUser(prisma, T0);
    const token = await tokenFor(court.id);

    expect((await inspectToken(prisma, token, at(59 * SEC))).ok).toBe(true);
    expect(await inspectToken(prisma, token, at(KIOSK.TOKEN_VALID_SEC * SEC))).toMatchObject({
      ok: false,
      problem: "EXPIRED",
    });
    const expired = await borrowWithToken(prisma, { userId: user.id, token, at: at(61 * SEC) });
    expect(expired).toMatchObject({ ok: false, error: "TOKEN_INVALID" });

    const fresh = await tokenFor(court.id, at(2 * MIN));
    expect(
      (await borrowWithToken(prisma, { userId: user.id, token: fresh, at: at(2 * MIN) })).ok,
    ).toBe(true);
    expect(await inspectToken(prisma, fresh, at(2 * MIN))).toMatchObject({
      ok: false,
      problem: "USED",
    });
    const other = await createTestUser(prisma, T0);
    const reuse = await borrowWithToken(prisma, {
      userId: other.id,
      token: fresh,
      at: at(2 * MIN),
    });
    expect(reuse).toMatchObject({ ok: false, error: "TOKEN_INVALID" });
  });

  it("使用後 Kiosk 立即換新 QR，並顯示開格訊息 10 秒", async () => {
    const court = await createTestCourt(prisma, 2);
    const user = await createTestUser(prisma, T0);
    const s1 = await getKioskState(prisma, court, T0);
    const r = await borrowWithToken(prisma, { userId: user.id, token: s1.token, at: at(5 * SEC) });
    if (!r.ok) throw new Error(r.message);

    const s2 = await getKioskState(prisma, court, at(6 * SEC));
    expect(s2.token).not.toBe(s1.token);
    expect(s2.feedback).toMatchObject({ kind: "TAKE", slotNo: r.slotNo });
    expect(s2.available).toBe(1);
    const later = await getKioskState(
      prisma,
      court,
      at((5 + KIOSK.FEEDBACK_DISPLAY_SEC + 1) * SEC),
    );
    expect(later.feedback).toBeNull();
  });

  it("手動短代碼可找到有效 token（FR-3.6），過期後找不到", async () => {
    const court = await createTestCourt(prisma, 1);
    const t = await currentKioskToken(prisma, court.id, T0);
    expect(await findTokenByShortCode(prisma, t.shortCode, at(30 * SEC))).toBe(t.token);
    expect(
      await findTokenByShortCode(prisma, t.shortCode, at(KIOSK.TOKEN_VALID_SEC * SEC)),
    ).toBeNull();
  });
});

describe("借球（FR-4、T-K2、T-K3）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("確認借球：指派最小格號的球、建立 ACTIVE 借用、依會員費率、3 小時到期", async () => {
    const court = await createTestCourt(prisma, 3);
    const nccu = await createTestUser(prisma, T0, {
      isNccuVerified: true,
      nccuEmail: "a@nccu.edu.tw",
    });
    const r = await borrowWithToken(prisma, {
      userId: nccu.id,
      token: await tokenFor(court.id),
      at: T0,
    });
    expect(r).toMatchObject({ ok: true, slotNo: 1, claimed: false });
    const borrow = await prisma.borrow.findFirstOrThrow({
      where: { userId: nccu.id },
      include: { ball: true },
    });
    expect(borrow).toMatchObject({ status: "ACTIVE", rateApplied: BORROW.RATE_NCCU });
    expect(borrow.ball.status).toBe("BORROWED");
    expect(borrow.dueAt.getTime() - T0.getTime()).toBe(BORROW.MAX_BORROW_MIN * MIN);
    expect(
      await prisma.ballEvent.count({ where: { ballId: borrow.ballId, reason: "BORROW" } }),
    ).toBe(1);
  });

  it("T-K2：最後一顆球被兩人同時借 → 只有一人成功", async () => {
    const court = await createTestCourt(prisma, 1);
    const [a, b] = [await createTestUser(prisma, T0), await createTestUser(prisma, T0)];
    // 兩支手機各自掃到不同的 QR（第二支在換新後掃）
    const t1 = await tokenFor(court.id);
    const t2 = await tokenFor(court.id, at(KIOSK.TOKEN_ROTATE_SEC * SEC));
    const when = at(KIOSK.TOKEN_ROTATE_SEC * SEC + 1);
    const results = await Promise.all([
      borrowWithToken(prisma, { userId: a.id, token: t1, at: when }),
      borrowWithToken(prisma, { userId: b.id, token: t2, at: when }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ error: "NO_BALL" });
    expect(await prisma.borrow.count({ where: { status: "ACTIVE" } })).toBe(1);
  });

  it("借球前檢查依序：已有借用 → 欠款 → 信用 < 60 → 沒球", async () => {
    const court = await createTestCourt(prisma, 1);
    const suspended = await createTestUser(prisma, T0, { creditScore: CREDIT.SUSPEND_BELOW - 1 });
    let d = await decideScanAction(prisma, suspended.id, court.id, T0);
    expect(d).toMatchObject({ kind: "BORROW", eligibility: { ok: false, error: "SUSPENDED" } });

    // 有欠款優先於信用
    await prisma.payment.create({
      data: { userId: suspended.id, type: "RENTAL", amount: 40, status: "FAILED", createdAt: T0 },
    });
    d = await decideScanAction(prisma, suspended.id, court.id, T0);
    expect(d).toMatchObject({ eligibility: { ok: false, error: "HAS_DEBT" } });
    const r = await borrowWithToken(prisma, {
      userId: suspended.id,
      token: await tokenFor(court.id),
      at: T0,
    });
    expect(r).toMatchObject({ ok: false, error: "HAS_DEBT" });
    // 失敗不會消耗 token
    expect(await prisma.kioskToken.count({ where: { usedAt: { not: null } } })).toBe(0);

    const ok = await createTestUser(prisma, T0);
    await borrowWithToken(prisma, {
      userId: ok.id,
      token: await tokenFor(court.id, at(MIN)),
      at: at(MIN),
    });
    const late = await createTestUser(prisma, T0);
    d = await decideScanAction(prisma, late.id, court.id, T0);
    expect(d).toMatchObject({ eligibility: { ok: false, error: "NO_BALL" } });
  });

  it("T-K3：已借球者在其他場地掃碼 → 顯示請至原場地歸還；同場地 → 還球流程", async () => {
    const [c1, c2] = [await createTestCourt(prisma, 2), await createTestCourt(prisma, 2)];
    const user = await createTestUser(prisma, T0);
    await borrowWithToken(prisma, { userId: user.id, token: await tokenFor(c1.id), at: T0 });

    const other = await decideScanAction(prisma, user.id, c2.id, T0);
    expect(other).toMatchObject({ kind: "WRONG_COURT", borrow: { court: { code: c1.code } } });
    const ret = await returnWithToken(prisma, {
      userId: user.id,
      token: await tokenFor(c2.id, at(10 * MIN)),
      condition: "NORMAL",
      description: "",
      at: at(10 * MIN),
    });
    expect(ret).toMatchObject({ ok: false, error: "WRONG_COURT" });
    expect(await decideScanAction(prisma, user.id, c1.id, T0)).toMatchObject({ kind: "RETURN" });
  });
});

describe("還球與計費（FR-5、E2E-1 資料面）", () => {
  beforeEach(() => clearDatabase(prisma));

  async function borrowed(opts: { nccu?: boolean; credit?: number } = {}) {
    const court = await createTestCourt(prisma, 2);
    const user = await createTestUser(prisma, T0, {
      isNccuVerified: opts.nccu ?? false,
      nccuEmail: opts.nccu ? `n${Math.random()}@nccu.edu.tw` : null,
      creditScore: opts.credit ?? 90,
      points: 120,
    });
    const r = await borrowWithToken(prisma, {
      userId: user.id,
      token: await tokenFor(court.id),
      at: T0,
    });
    if (!r.ok) throw new Error(r.message);
    return { court, user, borrow: r };
  }

  it("政大會員 75 分鐘準時還球（正常）：NT$30 待付款、信用 +2、點數 +3、球回到可借", async () => {
    const { court, user } = await borrowed({ nccu: true });
    const when = at(75 * MIN);
    const r = await returnWithToken(prisma, {
      userId: user.id,
      token: await tokenFor(court.id, when),
      condition: "NORMAL",
      description: "",
      at: when,
    });
    expect(r).toMatchObject({
      ok: true,
      fee: 30,
      creditDelta: CREDIT.ON_TIME_RETURN,
      pointsAwarded: POINTS.ON_TIME_RETURN,
    });
    if (!r.ok) return;
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: r.paymentId! } });
    expect(payment).toMatchObject({ amount: 30, status: "PENDING", type: "RENTAL" });
    const u = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(u).toMatchObject({ creditScore: 92, points: 123 });
    const ball = await prisma.ball.findFirstOrThrow({
      where: { courtId: court.id, slotNo: r.slotNo },
    });
    expect(ball.status).toBe("AVAILABLE");
  });

  it("信用 100 準時還球不超過上限（T-C1）", async () => {
    const { court, user } = await borrowed({ credit: CREDIT.MAX });
    await returnWithToken(prisma, {
      userId: user.id,
      token: await tokenFor(court.id, at(MIN)),
      condition: "NORMAL",
      description: "",
      at: at(MIN),
    });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).creditScore).toBe(
      CREDIT.MAX,
    );
  });

  it("逾期 61 分鐘還球：扣 15 分、不加點、照常計費（含逾期時間）", async () => {
    const { court, user } = await borrowed({ credit: 90 });
    const when = at((BORROW.MAX_BORROW_MIN + 61) * MIN);
    const r = await returnWithToken(prisma, {
      userId: user.id,
      token: await tokenFor(court.id, when),
      condition: "NORMAL",
      description: "",
      at: when,
    });
    expect(r).toMatchObject({ ok: true, creditDelta: -15, pointsAwarded: 0, overdueMinutes: 61 });
    // 241 分鐘 → 9 單位 × 20
    expect(r.ok && r.fee).toBe(9 * BORROW.RATE_GENERAL);
    const u = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(u).toMatchObject({ creditScore: 75, points: 120 });
    expect(await prisma.creditEvent.findFirst({ where: { userId: user.id } })).toMatchObject({
      reason: "OVERDUE",
      delta: -15,
    });
  });

  it("逾期使信用跌破 60 → 記錄停權時間", async () => {
    const { court, user } = await borrowed({ credit: 62 });
    const when = at((BORROW.MAX_BORROW_MIN + 5) * MIN);
    await returnWithToken(prisma, {
      userId: user.id,
      token: await tokenFor(court.id, when),
      condition: "NORMAL",
      description: "",
      at: when,
    });
    const u = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(u.creditScore).toBe(57);
    expect(u.suspendedAt?.toISOString()).toBe(when.toISOString());
  });

  it("還球回報損壞：球待檢查、建立 RETURN 損壞回報、不加信用與點數", async () => {
    const { court, user } = await borrowed();
    const r = await returnWithToken(prisma, {
      userId: user.id,
      token: await tokenFor(court.id, at(MIN)),
      condition: "DAMAGED",
      description: "球皮裂開",
      at: at(MIN),
    });
    expect(r).toMatchObject({ ok: true, creditDelta: 0, pointsAwarded: 0 });
    const report = await prisma.damageReport.findFirstOrThrow();
    expect(report).toMatchObject({
      source: "RETURN",
      suspectUserId: user.id,
      status: "PENDING",
      description: "球皮裂開",
    });
    expect((await prisma.ball.findUniqueOrThrow({ where: { id: report.ballId } })).status).toBe(
      "PENDING_INSPECTION",
    );
  });
});

describe("回報球有問題（FR-4.4、T-P4）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("5 分鐘內回報：免費取消、球待檢查、記錄上一位借用者；回報者不扣分；可改借另一顆", async () => {
    const court = await createTestCourt(prisma, 2);
    const prev = await createTestUser(prisma, T0, { creditScore: 90 });
    const me = await createTestUser(prisma, T0, { creditScore: 90 });

    // 上一位借用者借了 1 號球並歸還
    await borrowWithToken(prisma, { userId: prev.id, token: await tokenFor(court.id), at: T0 });
    await returnWithToken(prisma, {
      userId: prev.id,
      token: await tokenFor(court.id, at(MIN)),
      condition: "NORMAL",
      description: "",
      at: at(MIN),
    });
    await prisma.payment.updateMany({ data: { status: "PAID" } });

    const t2 = at(10 * MIN);
    const b = await borrowWithToken(prisma, {
      userId: me.id,
      token: await tokenFor(court.id, t2),
      at: t2,
    });
    if (!b.ok) throw new Error(b.message);
    expect(b.slotNo).toBe(1);

    const r = await reportProblem(prisma, {
      userId: me.id,
      borrowId: b.borrowId,
      problemType: "LEAK",
      description: "沒氣",
      at: at(12 * MIN),
    });
    expect(r).toMatchObject({ ok: true, slotNo: 1 });
    const cancelled = await prisma.borrow.findUniqueOrThrow({ where: { id: b.borrowId } });
    expect(cancelled).toMatchObject({ status: "CANCELLED_PROBLEM", fee: 0 });
    expect(await prisma.payment.count({ where: { userId: me.id } })).toBe(0);
    const report = await prisma.damageReport.findFirstOrThrow();
    expect(report).toMatchObject({
      source: "PRE_BORROW",
      reporterId: me.id,
      suspectUserId: prev.id,
      problemType: "LEAK",
    });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: me.id } })).creditScore).toBe(90);

    const again = await reborrowAfterProblem(prisma, {
      userId: me.id,
      cancelledBorrowId: b.borrowId,
      at: at(13 * MIN),
    });
    expect(again).toMatchObject({ ok: true, slotNo: 2 });
  });

  it("免掃碼改借只限一次：改借來的球再回報後要重新掃碼", async () => {
    const court = await createTestCourt(prisma, 3);
    const me = await createTestUser(prisma, T0);
    const b1 = await borrowWithToken(prisma, {
      userId: me.id,
      token: await tokenFor(court.id),
      at: T0,
    });
    if (!b1.ok) throw new Error(b1.message);
    await reportProblem(prisma, {
      userId: me.id,
      borrowId: b1.borrowId,
      problemType: "LEAK",
      description: "",
      at: at(MIN),
    });
    const b2 = await reborrowAfterProblem(prisma, {
      userId: me.id,
      cancelledBorrowId: b1.borrowId,
      at: at(2 * MIN),
    });
    if (!b2.ok) throw new Error(b2.message);
    await reportProblem(prisma, {
      userId: me.id,
      borrowId: b2.borrowId,
      problemType: "LEAK",
      description: "",
      at: at(3 * MIN),
    });
    const b3 = await reborrowAfterProblem(prisma, {
      userId: me.id,
      cancelledBorrowId: b2.borrowId,
      at: at(4 * MIN),
    });
    expect(b3).toMatchObject({ ok: false, error: "NOT_FOUND" });
    // 重新掃碼仍可借
    const b4 = await borrowWithToken(prisma, {
      userId: me.id,
      token: await tokenFor(court.id, at(5 * MIN)),
      at: at(5 * MIN),
    });
    expect(b4.ok).toBe(true);
  });

  it("超過 5 分鐘不能用回報問題取消", async () => {
    const court = await createTestCourt(prisma, 1);
    const me = await createTestUser(prisma, T0);
    const b = await borrowWithToken(prisma, {
      userId: me.id,
      token: await tokenFor(court.id),
      at: T0,
    });
    if (!b.ok) throw new Error(b.message);
    const r = await reportProblem(prisma, {
      userId: me.id,
      borrowId: b.borrowId,
      problemType: "BROKEN",
      description: "",
      at: at((BORROW.PROBLEM_REPORT_GRACE_MIN + 1) * MIN),
    });
    expect(r).toMatchObject({ ok: false, error: "TOO_LATE" });
  });
});

describe("模擬付款（FR-5.3、5.4）", () => {
  beforeEach(() => clearDatabase(prisma));

  async function pendingPayment(amount = 60, rate = 20) {
    const user = await createTestUser(prisma, T0);
    const court = await createTestCourt(prisma, 1);
    const ball = await prisma.ball.findFirstOrThrow({ where: { courtId: court.id } });
    const borrow = await prisma.borrow.create({
      data: {
        userId: user.id,
        ballId: ball.id,
        courtId: court.id,
        borrowedAt: T0,
        dueAt: at(180 * MIN),
        returnedAt: at(75 * MIN),
        status: "RETURNED",
        rateApplied: rate,
        fee: amount,
      },
    });
    const payment = await prisma.payment.create({
      data: {
        userId: user.id,
        borrowId: borrow.id,
        type: "RENTAL",
        amount,
        status: "PENDING",
        createdAt: at(75 * MIN),
      },
    });
    return { user, payment };
  }

  it("付款失敗列入欠款，可再付款成功", async () => {
    const { user, payment } = await pendingPayment();
    const fail = await settlePayment(prisma, {
      userId: user.id,
      paymentId: payment.id,
      outcome: "failure",
      method: "LINEPAY",
      couponId: null,
      at: T0,
    });
    expect(fail).toMatchObject({ ok: true, status: "FAILED" });
    const ok = await settlePayment(prisma, {
      userId: user.id,
      paymentId: payment.id,
      outcome: "success",
      method: "EASYCARD",
      couponId: null,
      at: T0,
    });
    expect(ok).toMatchObject({ ok: true, status: "PAID", payable: 60 });
    const again = await settlePayment(prisma, {
      userId: user.id,
      paymentId: payment.id,
      outcome: "success",
      method: "EASYCARD",
      couponId: null,
      at: T0,
    });
    expect(again).toMatchObject({ ok: false, error: "ALREADY_PAID" });
  });

  it("使用優惠券：成功時標記已使用；失敗時不綁定可再用；別人的付款不能付", async () => {
    const { user, payment } = await pendingPayment(60, 20);
    const coupon = await prisma.coupon.create({
      data: {
        userId: user.id,
        type: "FREE_30MIN",
        expiresAt: at(30 * 24 * 60 * MIN),
        createdAt: T0,
      },
    });
    await settlePayment(prisma, {
      userId: user.id,
      paymentId: payment.id,
      outcome: "failure",
      method: "LINEPAY",
      couponId: coupon.id,
      at: T0,
    });
    expect((await prisma.coupon.findUniqueOrThrow({ where: { id: coupon.id } })).usedAt).toBeNull();

    const stranger = await createTestUser(prisma, T0);
    expect(
      await settlePayment(prisma, {
        userId: stranger.id,
        paymentId: payment.id,
        outcome: "success",
        method: "LINEPAY",
        couponId: null,
        at: T0,
      }),
    ).toMatchObject({ ok: false, error: "NOT_FOUND" });

    const r = await settlePayment(prisma, {
      userId: user.id,
      paymentId: payment.id,
      outcome: "success",
      method: "LINEPAY",
      couponId: coupon.id,
      at: T0,
    });
    expect(r).toMatchObject({ ok: true, status: "PAID", payable: 40 });
    expect(
      (await prisma.coupon.findUniqueOrThrow({ where: { id: coupon.id } })).usedAt,
    ).not.toBeNull();
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({
      discount: 20,
      couponId: coupon.id,
    });
  });

  it("應付 0 元（折價券全額折抵）不需付款方式，直接完成", async () => {
    const { user, payment } = await pendingPayment(10, 10);
    const coupon = await prisma.coupon.create({
      data: { userId: user.id, type: "DISCOUNT_10", expiresAt: at(MIN * 60), createdAt: T0 },
    });
    const r = await settlePayment(prisma, {
      userId: user.id,
      paymentId: payment.id,
      outcome: "success",
      method: null,
      couponId: coupon.id,
      at: T0,
    });
    expect(r).toMatchObject({ ok: true, status: "PAID", payable: 0 });
  });

  it("應付大於 0 時必須選付款方式", async () => {
    const { user, payment } = await pendingPayment();
    const r = await settlePayment(prisma, {
      userId: user.id,
      paymentId: payment.id,
      outcome: "success",
      method: null,
      couponId: null,
      at: T0,
    });
    expect(r).toMatchObject({ ok: false, error: "METHOD_REQUIRED" });
  });
});

describe("code review 回歸測試", () => {
  beforeEach(() => clearDatabase(prisma));

  it("優惠券不能折抵遺失／損壞賠償", async () => {
    const user = await createTestUser(prisma, T0);
    const court = await createTestCourt(prisma, 1);
    const ball = await prisma.ball.findFirstOrThrow({ where: { courtId: court.id } });
    const borrow = await prisma.borrow.create({
      data: {
        userId: user.id,
        ballId: ball.id,
        courtId: court.id,
        borrowedAt: T0,
        dueAt: at(180 * MIN),
        status: "LOST",
        rateApplied: 20,
      },
    });
    const payment = await prisma.payment.create({
      data: {
        userId: user.id,
        borrowId: borrow.id,
        type: "LOST_COMPENSATION",
        amount: 500,
        status: "PENDING",
        createdAt: T0,
      },
    });
    const coupon = await prisma.coupon.create({
      data: { userId: user.id, type: "DISCOUNT_10", expiresAt: at(60 * MIN), createdAt: T0 },
    });
    const r = await settlePayment(prisma, {
      userId: user.id,
      paymentId: payment.id,
      outcome: "success",
      method: "LINEPAY",
      couponId: coupon.id,
      at: T0,
    });
    expect(r).toMatchObject({ ok: false, error: "COUPON_INVALID" });
  });

  it("已過期（排程尚未處理）的保留不能領取，改走一般借球檢查", async () => {
    const court = await createTestCourt(prisma, 1);
    const me = await createTestUser(prisma, T0);
    const group = await prisma.group.create({
      data: {
        organizerId: me.id,
        courtId: court.id,
        startAt: at(-20 * MIN),
        durationMin: 60,
        minPlayers: 2,
        maxPlayers: 2,
        level: "CASUAL",
        status: "FULL",
        createdAt: T0,
      },
    });
    await prisma.groupMember.create({
      data: { groupId: group.id, userId: me.id, status: "JOINED", joinedAt: T0 },
    });
    await prisma.reservation.create({
      data: {
        groupId: group.id,
        courtId: court.id,
        createdById: me.id,
        createdAt: at(-35 * MIN),
        expiresAt: at(-5 * MIN),
        status: "ACTIVE",
      },
    });
    const d = await decideScanAction(prisma, me.id, court.id, T0);
    expect(d.kind).toBe("BORROW");
  });

  it("上一位借用者不含「只是回報問題」的人", async () => {
    const court = await createTestCourt(prisma, 1);
    const [a, b, c] = [
      await createTestUser(prisma, T0),
      await createTestUser(prisma, T0),
      await createTestUser(prisma, T0),
    ];
    // A 正常借還 1 號球
    await borrowWithToken(prisma, { userId: a.id, token: await tokenFor(court.id), at: T0 });
    await returnWithToken(prisma, {
      userId: a.id,
      token: await tokenFor(court.id, at(MIN)),
      condition: "NORMAL",
      description: "",
      at: at(MIN),
    });
    await prisma.payment.updateMany({ data: { status: "PAID" } });
    // B 借了回報問題；管理者檢查後放回可借
    const bb = await borrowWithToken(prisma, {
      userId: b.id,
      token: await tokenFor(court.id, at(2 * MIN)),
      at: at(2 * MIN),
    });
    if (!bb.ok) throw new Error(bb.message);
    await reportProblem(prisma, {
      userId: b.id,
      borrowId: bb.borrowId,
      problemType: "LEAK",
      description: "",
      at: at(3 * MIN),
    });
    await prisma.ball.updateMany({ data: { status: "AVAILABLE" } });
    // C 借了也回報 → 嫌疑人應為 A
    const cb = await borrowWithToken(prisma, {
      userId: c.id,
      token: await tokenFor(court.id, at(10 * MIN)),
      at: at(10 * MIN),
    });
    if (!cb.ok) throw new Error(cb.message);
    await reportProblem(prisma, {
      userId: c.id,
      borrowId: cb.borrowId,
      problemType: "LEAK",
      description: "",
      at: at(11 * MIN),
    });
    const last = await prisma.damageReport.findFirstOrThrow({ where: { reporterId: c.id } });
    expect(last.suspectUserId).toBe(a.id);
  });

  it("固定時鐘下（借、回報、改借同一時間）仍可改借一次", async () => {
    const court = await createTestCourt(prisma, 2);
    const me = await createTestUser(prisma, T0);
    const b = await borrowWithToken(prisma, {
      userId: me.id,
      token: await tokenFor(court.id),
      at: T0,
    });
    if (!b.ok) throw new Error(b.message);
    await reportProblem(prisma, {
      userId: me.id,
      borrowId: b.borrowId,
      problemType: "LEAK",
      description: "",
      at: T0,
    });
    const r = await reborrowAfterProblem(prisma, {
      userId: me.id,
      cancelledBorrowId: b.borrowId,
      at: T0,
    });
    expect(r.ok).toBe(true);
  });

  it("已被標記逾期（時間快轉後又倒回）的借用，還球不給準時獎勵", async () => {
    const court = await createTestCourt(prisma, 1);
    const me = await createTestUser(prisma, T0, { creditScore: 90 });
    const b = await borrowWithToken(prisma, {
      userId: me.id,
      token: await tokenFor(court.id),
      at: T0,
    });
    if (!b.ok) throw new Error(b.message);
    await prisma.borrow.update({ where: { id: b.borrowId }, data: { isOverdue: true } });
    const r = await returnWithToken(prisma, {
      userId: me.id,
      token: await tokenFor(court.id, at(MIN)),
      condition: "NORMAL",
      description: "",
      at: at(MIN),
    });
    expect(r).toMatchObject({ ok: true, creditDelta: 0, pointsAwarded: 0 });
  });
});
