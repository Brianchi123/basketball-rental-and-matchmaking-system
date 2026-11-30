import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { COUPONS, CREDIT, GROUP, POINTS } from "@/config/rules";
import { MemoryEmailAdapter } from "@/lib/email/memory";
import { borrowWithToken, returnWithToken } from "@/server/services/borrow";
import { applyCreditChange } from "@/server/services/credit";
import { reportCrowd } from "@/server/services/crowd";
import {
  addExtraSlot,
  cancelGroup,
  createGroup,
  getGroupDetail,
  joinGroup,
  leaveGroup,
  requestJoin,
  respondJoinRequest,
} from "@/server/services/group";
import { currentKioskToken } from "@/server/services/kiosk";
import {
  countUnread,
  listNotifications,
  markAllRead,
  markRead,
  notify,
  sendPendingEmails,
} from "@/server/services/notification";
import { settlePayment } from "@/server/services/payment";
import { getRewards, redeemCoupon } from "@/server/services/rewards";
import { runScheduledTasks } from "@/server/services/scheduler";
import { clearDatabase, createTestCourt, createTestPrisma, createTestUser } from "./helpers";

const prisma = createTestPrisma();
const T0 = new Date("2026-12-01T10:00:00+08:00");
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const at = (ms: number) => new Date(T0.getTime() + ms);

afterAll(() => prisma.$disconnect());

async function borrowAndReturn(userId: string, courtId: string, when: Date, minutes = 30) {
  const t1 = (await currentKioskToken(prisma, courtId, when)).token;
  const b = await borrowWithToken(prisma, { userId, token: t1, at: when });
  if (!b.ok) throw new Error(b.message);
  const back = new Date(when.getTime() + minutes * MIN);
  const t2 = (await currentKioskToken(prisma, courtId, back)).token;
  const r = await returnWithToken(prisma, {
    userId,
    token: t2,
    condition: "NORMAL",
    description: "",
    at: back,
  });
  if (!r.ok) throw new Error(r.message);
  return r;
}

// ── 人潮回報（FR-9、§4.5）────────────────────────────────────────

describe("人潮回報計點（T-X1、T-X2）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("T-X1：3 小時內在此場地有借還紀錄 → +5 點；無紀錄且無定位 → 0 點但回報成功", async () => {
    const court = await createTestCourt(prisma, 2);
    const a = await createTestUser(prisma, T0);
    const b = await createTestUser(prisma, T0);
    await borrowAndReturn(a.id, court.id, T0);
    const before = (await prisma.user.findUniqueOrThrow({ where: { id: a.id } })).points;

    const ra = await reportCrowd(prisma, {
      userId: a.id,
      courtCode: court.code,
      level: "CROWDED",
      position: null,
      at: at(2 * HOUR),
    });
    expect(ra).toMatchObject({
      ok: true,
      pointsAwarded: POINTS.CROWD_REPORT,
      eligibility: "RECENT_BORROW",
      points: before + POINTS.CROWD_REPORT,
    });
    const rb = await reportCrowd(prisma, {
      userId: b.id,
      courtCode: court.code,
      level: "FULL",
      position: null,
      at: at(2 * HOUR),
    });
    expect(rb).toMatchObject({ ok: true, pointsAwarded: 0, eligibility: null });
    expect(rb.ok && rb.noPointsReason).toMatch(/沒有取得定位/);
    expect(await prisma.crowdReport.count({ where: { courtId: court.id } })).toBe(2);
    expect(
      await prisma.pointTransaction.count({ where: { userId: a.id, type: "CROWD_REPORT" } }),
    ).toBe(1);
  });

  it("超過 3 小時的借還不算；定位在 300 公尺內算、外不算", async () => {
    const court = await createTestCourt(prisma, 2);
    const u = await createTestUser(prisma, T0);
    await borrowAndReturn(u.id, court.id, T0, 30);
    const late = await reportCrowd(prisma, {
      userId: u.id,
      courtCode: court.code,
      level: "NORMAL",
      position: null,
      at: at(30 * MIN + POINTS.CROWD_ELIGIBLE_RECENT_BORROW_HOURS * HOUR + MIN),
    });
    expect(late).toMatchObject({ ok: true, pointsAwarded: 0 });

    const v = await createTestUser(prisma, T0);
    // 約 0.0045 度緯度 ≈ 500 m
    const far = await reportCrowd(prisma, {
      userId: v.id,
      courtCode: court.code,
      level: "NORMAL",
      position: { lat: court.lat + 0.0045, lng: court.lng },
      at: T0,
    });
    expect(far).toMatchObject({ ok: true, pointsAwarded: 0 });
    expect(far.ok && far.noPointsReason).toMatch(/300 公尺/);
    const near = await reportCrowd(prisma, {
      userId: v.id,
      courtCode: court.code,
      level: "NORMAL",
      position: { lat: court.lat + 0.001, lng: court.lng },
      at: at(MIN),
    });
    expect(near).toMatchObject({
      ok: true,
      pointsAwarded: POINTS.CROWD_REPORT,
      eligibility: "NEARBY",
    });
  });

  it("T-X2：同場地 60 分鐘內第二次 → 不計點；當日第 4 次 → 不計點", async () => {
    const courts = [];
    for (let i = 0; i < 4; i++) courts.push(await createTestCourt(prisma, 1));
    const u = await createTestUser(prisma, T0);
    const near = (c: { lat: number; lng: number }) => ({ lat: c.lat, lng: c.lng });

    const first = await reportCrowd(prisma, {
      userId: u.id,
      courtCode: courts[0].code,
      level: "NORMAL",
      position: near(courts[0]),
      at: T0,
    });
    expect(first.ok && first.pointsAwarded).toBe(POINTS.CROWD_REPORT);
    const again = await reportCrowd(prisma, {
      userId: u.id,
      courtCode: courts[0].code,
      level: "CROWDED",
      position: near(courts[0]),
      at: at(POINTS.CROWD_REPORT_COOLDOWN_MIN * MIN - MIN),
    });
    expect(again).toMatchObject({ ok: true, pointsAwarded: 0 });
    expect(again.ok && again.noPointsReason).toMatch(/60 分鐘內已經計過點/);
    // 冷卻過後同場地可再計點（第 2 次）
    const after = await reportCrowd(prisma, {
      userId: u.id,
      courtCode: courts[0].code,
      level: "CROWDED",
      position: near(courts[0]),
      at: at(POINTS.CROWD_REPORT_COOLDOWN_MIN * MIN + MIN),
    });
    expect(after.ok && after.pointsAwarded).toBe(POINTS.CROWD_REPORT);
    // 第 3 次（其他場地）
    expect(
      (
        await reportCrowd(prisma, {
          userId: u.id,
          courtCode: courts[1].code,
          level: "EMPTY",
          position: near(courts[1]),
          at: at(2 * HOUR),
        })
      ).ok,
    ).toBe(true);
    const fourth = await reportCrowd(prisma, {
      userId: u.id,
      courtCode: courts[2].code,
      level: "EMPTY",
      position: near(courts[2]),
      at: at(3 * HOUR),
    });
    expect(fourth).toMatchObject({ ok: true, pointsAwarded: 0 });
    expect(fourth.ok && fourth.noPointsReason).toMatch(/今天已經計點 3 次/);
    expect(
      await prisma.crowdReport.count({ where: { userId: u.id, pointsAwarded: { gt: 0 } } }),
    ).toBe(POINTS.CROWD_REPORT_DAILY_MAX);
    // 隔天（台北時間）重新計算
    const nextDay = await reportCrowd(prisma, {
      userId: u.id,
      courtCode: courts[3].code,
      level: "EMPTY",
      position: near(courts[3]),
      at: at(DAY),
    });
    expect(nextDay.ok && nextDay.pointsAwarded).toBe(POINTS.CROWD_REPORT);
  });

  it("同時送出兩次也只計點一次；回報會成為球場最新人潮", async () => {
    const court = await createTestCourt(prisma, 1);
    const u = await createTestUser(prisma, T0);
    const input = {
      userId: u.id,
      courtCode: court.code,
      level: "FULL" as const,
      position: { lat: court.lat, lng: court.lng },
      at: T0,
    };
    const rs = await Promise.all([reportCrowd(prisma, input), reportCrowd(prisma, input)]);
    expect(rs.map((r) => r.ok && r.pointsAwarded).sort()).toEqual([0, POINTS.CROWD_REPORT]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).points).toBe(
      POINTS.CROWD_REPORT,
    );
  });
});

// ── 點數兌換（FR-10）────────────────────────────────────────────

describe("點數兌換（T-X3）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("50 點兌換折價券 → 點數 −50、產生 30 天有效券；點數不足 → 拒絕", async () => {
    const u = await createTestUser(prisma, T0, { points: 60 });
    const r = await redeemCoupon(prisma, { userId: u.id, type: "DISCOUNT_10", at: T0 });
    expect(r).toMatchObject({ ok: true, points: 10 });
    const coupon = await prisma.coupon.findFirstOrThrow({ where: { userId: u.id } });
    expect(coupon).toMatchObject({ type: "DISCOUNT_10", usedAt: null });
    expect(coupon.expiresAt.getTime()).toBe(at(COUPONS.DISCOUNT_10.validDays * DAY).getTime());
    const tx = await prisma.pointTransaction.findFirstOrThrow({ where: { userId: u.id } });
    expect(tx).toMatchObject({ delta: -50, type: "REDEEM", refId: coupon.id });

    const no = await redeemCoupon(prisma, { userId: u.id, type: "DISCOUNT_10", at: T0 });
    expect(no).toMatchObject({ ok: false, error: "INSUFFICIENT" });
    expect(no.ok || no.message).toMatch(/你有 10 點/);
    expect(await prisma.coupon.count({ where: { userId: u.id } })).toBe(1);

    const view = await getRewards(prisma, u.id, T0);
    expect(view).toMatchObject({ points: 10 });
    expect(view.coupons).toHaveLength(1);
  });

  it("同時兌換兩張只夠一張 → 只成功一次，點數不會變負", async () => {
    const u = await createTestUser(prisma, T0, { points: 120 });
    const rs = await Promise.all([
      redeemCoupon(prisma, { userId: u.id, type: "FREE_30MIN", at: T0 }),
      redeemCoupon(prisma, { userId: u.id, type: "FREE_30MIN", at: T0 }),
    ]);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).points).toBe(20);
  });
});

// ── 請求加入（FR-7.10、T-G9）─────────────────────────────────────

async function cappedGroup(startIn = 5 * HOUR) {
  const court = await createTestCourt(prisma, 1);
  const organizer = await createTestUser(prisma, T0);
  const g = await createGroup(prisma, {
    userId: organizer.id,
    courtCode: court.code,
    startAt: at(startIn),
    durationMin: 60,
    minPlayers: 2,
    maxPlayers: 2,
    level: "CASUAL",
    note: "",
    wantReserve: false,
    at: T0,
  });
  if (!g.ok) throw new Error(g.message);
  const mate = await createTestUser(prisma, T0);
  await joinGroup(prisma, { groupId: g.groupId, userId: mate.id, at: T0 });
  const w1 = await createTestUser(prisma, T0);
  const w2 = await createTestUser(prisma, T0);
  await joinGroup(prisma, { groupId: g.groupId, userId: w1.id, at: at(MIN) });
  await joinGroup(prisma, { groupId: g.groupId, userId: w2.id, at: at(2 * MIN) });
  return { groupId: g.groupId, organizer, mate, w1, w2 };
}
const statusOf = async (groupId: string, userId: string) =>
  (
    await prisma.groupMember.findUniqueOrThrow({
      where: { groupId_userId: { groupId, userId } },
    })
  ).status;

describe("請求加入（T-G9）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("請求 → 發起人收到通知；讓他加入 → 上限 +1、請求者成為成員（不看報隊順位）", async () => {
    const { groupId, organizer, w1, w2 } = await cappedGroup();
    const r = await requestJoin(prisma, {
      groupId,
      userId: w2.id,
      note: "我一個人，打後衛，可以補位",
      at: at(10 * MIN),
    });
    expect(r.ok).toBe(true);
    const n = await prisma.notification.findFirstOrThrow({
      where: { userId: organizer.id, type: "JOIN_REQUEST" },
    });
    expect(n.body).toContain("我一個人，打後衛，可以補位");
    expect(n.link).toBe(`/groups/${groupId}#requests`);

    const d = (await getGroupDetail(prisma, groupId, organizer.id, at(11 * MIN)))!;
    expect(d.pendingJoinRequests).toHaveLength(1);
    const req = d.pendingJoinRequests[0];
    // 其他人看不到附言與請求
    const other = (await getGroupDetail(prisma, groupId, w1.id, at(11 * MIN)))!;
    expect(other.pendingJoinRequests).toEqual([]);
    expect(other.myJoinRequest).toBeNull();

    const res = await respondJoinRequest(prisma, {
      requestId: req.id,
      userId: organizer.id,
      accept: true,
      at: at(12 * MIN),
    });
    expect(res).toMatchObject({ ok: true, accepted: true });
    expect(await statusOf(groupId, w2.id)).toBe("JOINED");
    expect(await statusOf(groupId, w1.id)).toBe("WAITLISTED");
    const g = await prisma.group.findUniqueOrThrow({ where: { id: groupId } });
    expect(g).toMatchObject({ maxPlayers: 3, extraAdded: 1 });
    expect(
      await prisma.notification.count({ where: { userId: w2.id, type: "JOIN_REQUEST_ACCEPTED" } }),
    ).toBe(1);
  });

  it("婉拒 → 維持報隊並通知；同一人第二次請求 → 失敗；非發起人不能回覆", async () => {
    const { groupId, organizer, mate, w1 } = await cappedGroup();
    await requestJoin(prisma, { groupId, userId: w1.id, note: "", at: at(10 * MIN) });
    const req = await prisma.joinRequest.findFirstOrThrow({ where: { groupId } });
    expect(
      await respondJoinRequest(prisma, {
        requestId: req.id,
        userId: mate.id,
        accept: true,
        at: T0,
      }),
    ).toMatchObject({ ok: false, error: "NOT_ORGANIZER" });
    const res = await respondJoinRequest(prisma, {
      requestId: req.id,
      userId: organizer.id,
      accept: false,
      at: at(11 * MIN),
    });
    expect(res).toMatchObject({ ok: true, accepted: false });
    expect(await statusOf(groupId, w1.id)).toBe("WAITLISTED");
    expect(
      await prisma.notification.count({ where: { userId: w1.id, type: "JOIN_REQUEST_DECLINED" } }),
    ).toBe(1);
    expect(
      await requestJoin(prisma, { groupId, userId: w1.id, note: "再拜託一次", at: at(12 * MIN) }),
    ).toMatchObject({ ok: false, error: "ALREADY" });
    const view = (await getGroupDetail(prisma, groupId, w1.id, at(12 * MIN)))!;
    expect(view).toMatchObject({ canRequestJoin: false, myJoinRequest: { status: "DECLINED" } });
  });

  it("多收額度（與多收 1 人合計 5 人）用完 → 不能請求、也不能讓他加入", async () => {
    const { groupId, organizer, w1, w2 } = await cappedGroup();
    await requestJoin(prisma, { groupId, userId: w2.id, note: "", at: at(10 * MIN) });
    // 發起人按多收用掉額度：第 1 次讓 w1 遞補，之後空位留著
    for (let i = 0; i < GROUP.EXTRA_MAX; i++) {
      expect(
        (await addExtraSlot(prisma, { groupId, userId: organizer.id, at: at(11 * MIN) })).ok,
      ).toBe(true);
    }
    // w2 在第 2 次多收時已自動遞補 → 請求失效
    expect(await statusOf(groupId, w1.id)).toBe("JOINED");
    expect(await statusOf(groupId, w2.id)).toBe("JOINED");
    expect((await prisma.joinRequest.findFirstOrThrow({ where: { groupId } })).status).toBe(
      "EXPIRED",
    );

    // 另一團：額度用完後才請求 → LIMIT；先請求、額度用完再按讓他加入 → LIMIT
    const b = await cappedGroup(8 * HOUR);
    await requestJoin(prisma, { groupId: b.groupId, userId: b.w2.id, note: "", at: at(10 * MIN) });
    await prisma.group.update({
      where: { id: b.groupId },
      data: { extraAdded: GROUP.EXTRA_MAX },
    });
    const req = await prisma.joinRequest.findFirstOrThrow({ where: { groupId: b.groupId } });
    expect(
      await respondJoinRequest(prisma, {
        requestId: req.id,
        userId: b.organizer.id,
        accept: true,
        at: at(11 * MIN),
      }),
    ).toMatchObject({ ok: false, error: "LIMIT" });
    expect(
      await requestJoin(prisma, {
        groupId: b.groupId,
        userId: b.w1.id,
        note: "",
        at: at(12 * MIN),
      }),
    ).toMatchObject({ ok: false, error: "LIMIT" });
  });

  it("開打後未處理 → EXPIRED；退出報隊、揪團取消時也失效", async () => {
    const a = await cappedGroup(HOUR);
    await requestJoin(prisma, { groupId: a.groupId, userId: a.w1.id, note: "", at: T0 });
    await runScheduledTasks(prisma, at(HOUR));
    expect(
      (await prisma.joinRequest.findFirstOrThrow({ where: { groupId: a.groupId } })).status,
    ).toBe("EXPIRED");

    const b = await cappedGroup(5 * HOUR);
    await requestJoin(prisma, { groupId: b.groupId, userId: b.w1.id, note: "", at: T0 });
    await leaveGroup(prisma, { groupId: b.groupId, userId: b.w1.id, at: at(MIN) });
    expect(
      (
        await prisma.joinRequest.findFirstOrThrow({
          where: { groupId: b.groupId, userId: b.w1.id },
        })
      ).status,
    ).toBe("EXPIRED");
    await requestJoin(prisma, { groupId: b.groupId, userId: b.w2.id, note: "", at: at(2 * MIN) });
    await cancelGroup(prisma, { groupId: b.groupId, userId: b.organizer.id, at: at(3 * MIN) });
    expect(
      (
        await prisma.joinRequest.findFirstOrThrow({
          where: { groupId: b.groupId, userId: b.w2.id },
        })
      ).status,
    ).toBe("EXPIRED");
  });

  it("多收額度剛好用完時，其他待處理的請求自動失效並通知請求者", async () => {
    const { groupId, organizer, w1, w2 } = await cappedGroup();
    await prisma.group.update({
      where: { id: groupId },
      data: { extraAdded: GROUP.EXTRA_MAX - 1 },
    });
    await requestJoin(prisma, { groupId, userId: w1.id, note: "", at: at(10 * MIN) });
    await requestJoin(prisma, { groupId, userId: w2.id, note: "", at: at(11 * MIN) });
    const r1 = await prisma.joinRequest.findFirstOrThrow({ where: { groupId, userId: w2.id } });
    expect(
      await respondJoinRequest(prisma, {
        requestId: r1.id,
        userId: organizer.id,
        accept: true,
        at: at(12 * MIN),
      }),
    ).toMatchObject({ ok: true, accepted: true });
    const other = await prisma.joinRequest.findFirstOrThrow({ where: { groupId, userId: w1.id } });
    expect(other.status).toBe("EXPIRED");
    expect(
      await prisma.notification.count({ where: { userId: w1.id, type: "JOIN_REQUEST_EXPIRED" } }),
    ).toBe(1);
    expect(await statusOf(groupId, w1.id)).toBe("WAITLISTED");
  });

  it("只有場邊報隊中的人可以請求", async () => {
    const { groupId, mate } = await cappedGroup();
    const outsider = await createTestUser(prisma, T0);
    expect(await requestJoin(prisma, { groupId, userId: mate.id, note: "", at: T0 })).toMatchObject(
      { ok: false, error: "NOT_WAITLISTED" },
    );
    expect(
      await requestJoin(prisma, { groupId, userId: outsider.id, note: "", at: T0 }),
    ).toMatchObject({ ok: false, error: "NOT_WAITLISTED" });
  });
});

// ── 通知與 Email（FR-11）─────────────────────────────────────────

describe("通知中心與 Email（FR-11）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("借球成功、付款成功／失敗都會通知", async () => {
    const court = await createTestCourt(prisma, 1);
    const u = await createTestUser(prisma, T0);
    await borrowAndReturn(u.id, court.id, T0, 30);
    expect(
      await prisma.notification.count({ where: { userId: u.id, type: "BORROW_SUCCESS" } }),
    ).toBe(1);
    const pay = await prisma.payment.findFirstOrThrow({ where: { userId: u.id } });
    await settlePayment(prisma, {
      paymentId: pay.id,
      userId: u.id,
      method: "LINEPAY",
      couponId: null,
      outcome: "failure",
      at: at(HOUR),
    });
    await settlePayment(prisma, {
      paymentId: pay.id,
      userId: u.id,
      method: "LINEPAY",
      couponId: null,
      outcome: "success",
      at: at(HOUR + MIN),
    });
    const types = (await listNotifications(prisma, u.id)).map((n) => n.type);
    expect(types).toEqual(expect.arrayContaining(["PAYMENT_FAILED", "PAYMENT_PAID"]));
  });

  it("信用等級跌到停權 → 通知本人（任何原因）；呼叫端可關閉", async () => {
    const u = await createTestUser(prisma, T0, { creditScore: CREDIT.SUSPEND_BELOW + 5 });
    await prisma.$transaction((tx) =>
      applyCreditChange(tx, { userId: u.id, delta: -10, reason: "OVERDUE", note: "逾期", at: T0 }),
    );
    const n = await prisma.notification.findFirstOrThrow({
      where: { userId: u.id, type: "CREDIT_LEVEL_CHANGED" },
    });
    expect(n.title).toBe("帳號暫時停權");
    await prisma.$transaction((tx) =>
      applyCreditChange(tx, {
        userId: u.id,
        delta: 30,
        reason: "ADMIN_ADJUST",
        note: "test",
        at: T0,
        notifyLevelChange: false,
      }),
    );
    expect(
      await prisma.notification.count({ where: { userId: u.id, type: "CREDIT_LEVEL_CHANGED" } }),
    ).toBe(1);
  });

  it("停權回到警示 → 通知「停權已解除」（不是「變為警示」）", async () => {
    const u = await createTestUser(prisma, T0, { creditScore: CREDIT.SUSPEND_BELOW - 5 });
    await prisma.$transaction((tx) =>
      applyCreditChange(tx, { userId: u.id, delta: 10, reason: "ON_TIME", note: "測試", at: T0 }),
    );
    const n = await prisma.notification.findFirstOrThrow({
      where: { userId: u.id, type: "CREDIT_LEVEL_CHANGED" },
    });
    expect(n.title).toBe("停權已解除");
    expect(n.body).toContain("可以再借球了");
  });

  it("判定遺失讓等級改變時，只收到一則遺失通知（含等級變化），不重複", async () => {
    const court = await createTestCourt(prisma, 1);
    const u = await createTestUser(prisma, T0, { creditScore: 70 });
    const t = (await currentKioskToken(prisma, court.id, T0)).token;
    expect((await borrowWithToken(prisma, { userId: u.id, token: t, at: T0 })).ok).toBe(true);
    await runScheduledTasks(prisma, at(3 * HOUR + 25 * HOUR));
    const types = (await listNotifications(prisma, u.id)).map((n) => n.type);
    expect(types).toContain("BORROW_LOST");
    expect(types).not.toContain("CREDIT_LEVEL_CHANGED");
    const lost = await prisma.notification.findFirstOrThrow({
      where: { userId: u.id, type: "BORROW_LOST" },
    });
    expect(lost.body).toContain("信用等級：");
  });

  it("未讀數、標示已讀只動自己的通知、全部已讀", async () => {
    const a = await createTestUser(prisma, T0);
    const b = await createTestUser(prisma, T0);
    for (let i = 0; i < 3; i++) {
      await notify(prisma, { userId: a.id, type: "T", title: `a${i}`, body: "", at: at(i * MIN) });
    }
    await notify(prisma, { userId: b.id, type: "T", title: "b", body: "", at: T0 });
    expect(await countUnread(prisma, a.id)).toBe(3);
    const [newest] = await listNotifications(prisma, a.id);
    expect(newest.title).toBe("a2");
    const bNote = (await listNotifications(prisma, b.id))[0];
    expect(await markRead(prisma, a.id, bNote.id, T0)).toBe(0); // 不是自己的
    expect(await countUnread(prisma, b.id)).toBe(1);
    expect(await markRead(prisma, a.id, newest.id, T0)).toBe(1);
    expect(await countUnread(prisma, a.id)).toBe(2);
    await markAllRead(prisma, a.id, T0);
    expect(await countUnread(prisma, a.id)).toBe(0);
  });

  it("Email：排程寄出未寄的通知（寄到帳號 Email、含連結），只寄一次；時間快轉後照樣補寄", async () => {
    const u = await createTestUser(prisma, T0, { email: "mail@test.local", nickname: "收信人" });
    await notify(prisma, {
      userId: u.id,
      type: "T",
      title: "揪團成團了！",
      body: "人到齊了",
      link: "/groups/x",
      at: T0,
    });
    await notify(prisma, {
      userId: u.id,
      type: "T",
      title: "快轉前產生",
      body: "",
      at: at(-MIN),
    });
    const mailer = new MemoryEmailAdapter();
    // 時間快轉 1 天後才跑排程：快轉前產生的通知照樣寄出
    expect(await sendPendingEmails(prisma, mailer, at(DAY), "http://demo")).toBe(2);
    expect(mailer.sent).toHaveLength(2);
    expect(mailer.sent.find((m) => m.subject.includes("揪團成團了"))).toMatchObject({
      to: "mail@test.local",
      subject: "【球場籃球】揪團成團了！",
    });
    const mail = mailer.sent.find((m) => m.subject.includes("揪團成團了"))!;
    expect(mail.text).toContain("收信人 你好");
    expect(mail.text).toContain("http://demo/groups/x");
    expect(await sendPendingEmails(prisma, mailer, at(DAY + MIN), "http://demo")).toBe(0);
    expect(await prisma.notification.count({ where: { emailSentAt: null } })).toBe(0);
  });

  it("Email 寄送失敗 → 下一輪重試", async () => {
    const u = await createTestUser(prisma, T0);
    await notify(prisma, { userId: u.id, type: "T", title: "x", body: "", at: T0 });
    const broken = {
      send: async () => {
        throw new Error("SMTP down");
      },
    };
    const orig = console.error;
    console.error = () => {};
    try {
      expect(await sendPendingEmails(prisma, broken, T0, "http://demo")).toBe(0);
    } finally {
      console.error = orig;
    }
    const mailer = new MemoryEmailAdapter();
    expect(await sendPendingEmails(prisma, mailer, at(MIN), "http://demo")).toBe(1);
  });
});
