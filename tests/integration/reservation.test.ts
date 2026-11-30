import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { RESERVATION } from "@/config/rules";
import { borrowWithToken, decideScanAction } from "@/server/services/borrow";
import { getAvailableCount } from "@/server/services/court";
import {
  cancelGroup,
  createGroup,
  getGroupDetail,
  joinGroup,
  leaveGroup,
} from "@/server/services/group";
import { currentKioskToken } from "@/server/services/kiosk";
import { reserveManually } from "@/server/services/reservation";
import { runScheduledTasks } from "@/server/services/scheduler";
import { clearDatabase, createTestCourt, createTestPrisma, createTestUser } from "./helpers";

const prisma = createTestPrisma();
const T0 = new Date("2026-12-01T10:00:00+08:00");
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const START_IN = 30 * MIN;
const at = (ms: number) => new Date(T0.getTime() + ms);
/** 開打前 n 分鐘 */
const beforeStart = (n: number) => at(START_IN - n * MIN);

type CreditOverride = { organizerCredit?: number };

/** 建一個 30 分鐘後開打、目標 target 人的揪團，並讓成員加入到滿團 */
async function fullGroup(
  opts: {
    balls?: number;
    target?: number;
    wantReserve?: boolean;
    full?: boolean;
  } & CreditOverride = {},
) {
  const { balls = 2, target = 3, wantReserve = true, full = true } = opts;
  const court = await createTestCourt(prisma, balls);
  const organizer = await createTestUser(prisma, T0, {
    creditScore: opts.organizerCredit ?? 100,
  });
  const r = await createGroup(prisma, {
    userId: organizer.id,
    courtCode: court.code,
    startAt: at(START_IN),
    durationMin: 120,
    minPlayers: target,
    maxPlayers: target,
    level: "CASUAL",
    note: "",
    wantReserve,
    at: T0,
  });
  if (!r.ok) throw new Error(r.message);
  const members = [organizer];
  for (let i = 1; i < (full ? target : target - 1); i++) {
    const u = await createTestUser(prisma, T0);
    const j = await joinGroup(prisma, { groupId: r.groupId, userId: u.id, at: T0 });
    if (!j.ok) throw new Error(j.message);
    members.push(u);
  }
  return { court, organizer, members, groupId: r.groupId };
}

const reservations = (groupId: string) =>
  prisma.reservation.findMany({ where: { groupId }, orderBy: { createdAt: "asc" } });
const status = async (id: string) =>
  (await prisma.group.findUniqueOrThrow({ where: { id } })).status;
const notes = (userId: string, type: string) =>
  prisma.notification.count({ where: { userId, type } });

describe("保留球（FR-8）", () => {
  beforeEach(() => clearDatabase(prisma));
  afterAll(() => prisma.$disconnect());

  it("T-R1：開打前 16 分鐘按保留 → 未開放；前 15 分鐘 → 成功，有效至開打後 15 分鐘", async () => {
    const { members, groupId } = await fullGroup({ wantReserve: false });
    const member = members[1];
    expect(
      await reserveManually(prisma, { groupId, userId: member.id, at: beforeStart(16) }),
    ).toMatchObject({ ok: false, error: "NOT_OPEN" });
    const r = await reserveManually(prisma, {
      groupId,
      userId: member.id,
      at: beforeStart(RESERVATION.OPEN_BEFORE_MIN),
    });
    expect(r.ok).toBe(true);
    const [res] = await reservations(groupId);
    expect(res).toMatchObject({ status: "ACTIVE", createdById: member.id });
    expect(res.expiresAt.getTime()).toBe(at(START_IN + RESERVATION.HOLD_AFTER_MIN * MIN).getTime());
    // 全體成員收到保留通知
    for (const m of members) expect(await notes(m.id, "RESERVATION_CREATED")).toBe(1);
    // 開打後不能再按
    expect(
      await reserveManually(prisma, { groupId, userId: member.id, at: at(START_IN + MIN) }),
    ).toMatchObject({ ok: false });
  });

  it("手動保留的限制：只有成員、需已成團、按下者信用 ≥ 80、禁保留期間不可", async () => {
    const half = await fullGroup({ full: false });
    expect(
      await reserveManually(prisma, {
        groupId: half.groupId,
        userId: half.organizer.id,
        at: beforeStart(10),
      }),
    ).toMatchObject({ ok: false, error: "NOT_FULL" });

    const { groupId, members } = await fullGroup();
    const outsider = await createTestUser(prisma, T0);
    expect(
      await reserveManually(prisma, { groupId, userId: outsider.id, at: beforeStart(10) }),
    ).toMatchObject({ ok: false, error: "NOT_MEMBER" });

    await prisma.user.update({
      where: { id: members[1].id },
      data: { creditScore: RESERVATION.MIN_CREDIT - 1 },
    });
    expect(
      await reserveManually(prisma, { groupId, userId: members[1].id, at: beforeStart(10) }),
    ).toMatchObject({ ok: false, error: "CREDIT_LOW" });

    await prisma.user.update({
      where: { id: members[2].id },
      data: { reserveBannedUntil: at(DAY) },
    });
    expect(
      await reserveManually(prisma, { groupId, userId: members[2].id, at: beforeStart(10) }),
    ).toMatchObject({ ok: false, error: "BANNED" });

    // 信用剛好 80 可以
    await prisma.user.update({
      where: { id: members[1].id },
      data: { creditScore: RESERVATION.MIN_CREDIT },
    });
    expect(
      (await reserveManually(prisma, { groupId, userId: members[1].id, at: beforeStart(10) })).ok,
    ).toBe(true);
  });

  it("T-R2：勾選自動保留＋FULL＋有球 → 排程於開打前 15 分建立保留（只嘗試一次）", async () => {
    const { court, groupId, members, organizer } = await fullGroup({ balls: 2 });
    await runScheduledTasks(prisma, beforeStart(16));
    expect(await reservations(groupId)).toHaveLength(0);

    const r = await runScheduledTasks(prisma, beforeStart(15));
    expect(r.autoReserved).toBe(1);
    const [res] = await reservations(groupId);
    expect(res).toMatchObject({ status: "ACTIVE", createdById: organizer.id });
    expect(await getAvailableCount(prisma, court.id, T0)).toBe(1);
    for (const m of members) expect(await notes(m.id, "RESERVATION_CREATED")).toBe(1);

    // 再跑一次不會重複
    expect((await runScheduledTasks(prisma, beforeStart(14))).autoReserved).toBe(0);
    expect(await reservations(groupId)).toHaveLength(1);
  });

  it("T-R2：無球 → 不建立保留，全體成員收到失敗通知（含剩餘球數）", async () => {
    const { court, groupId, members } = await fullGroup({ balls: 1 });
    await prisma.ball.updateMany({ where: { courtId: court.id }, data: { status: "MAINTENANCE" } });
    await runScheduledTasks(prisma, beforeStart(15));
    expect(await reservations(groupId)).toHaveLength(0);
    for (const m of members) expect(await notes(m.id, "RESERVATION_FAILED")).toBe(1);
    const n = await prisma.notification.findFirstOrThrow({
      where: { userId: members[0].id, type: "RESERVATION_FAILED" },
    });
    expect(n.body).toContain("剩 0 顆");
  });

  it("T-R2：發起人信用 < 80 → 自動保留失敗並通知；其他成員之後仍可手動保留", async () => {
    const { groupId, members } = await fullGroup({ organizerCredit: RESERVATION.MIN_CREDIT - 1 });
    await runScheduledTasks(prisma, beforeStart(15));
    expect(await reservations(groupId)).toHaveLength(0);
    expect(await notes(members[1].id, "RESERVATION_FAILED")).toBe(1);
    expect(
      (await reserveManually(prisma, { groupId, userId: members[1].id, at: beforeStart(12) })).ok,
    ).toBe(true);
  });

  it("自動保留時尚未成團 → 不保留也不通知；之後成團可手動保留", async () => {
    const { groupId, members } = await fullGroup({ full: false });
    await runScheduledTasks(prisma, beforeStart(15));
    expect(await reservations(groupId)).toHaveLength(0);
    expect(await notes(members[0].id, "RESERVATION_FAILED")).toBe(0);
    const late = await createTestUser(prisma, T0);
    await joinGroup(prisma, { groupId, userId: late.id, at: beforeStart(10) });
    expect(
      (await reserveManually(prisma, { groupId, userId: late.id, at: beforeStart(9) })).ok,
    ).toBe(true);
  });

  it("T-R3：保留中有人退出、人數不足 → RELEASED，可借球數 +1，成員收到通知", async () => {
    const { court, groupId, members } = await fullGroup({ balls: 2 });
    await runScheduledTasks(prisma, beforeStart(15));
    expect(await getAvailableCount(prisma, court.id, T0)).toBe(1);

    await leaveGroup(prisma, { groupId, userId: members[2].id, at: beforeStart(10) });
    const [res] = await reservations(groupId);
    expect(res.status).toBe("RELEASED");
    expect(res.releaseReason).toContain("人數不足");
    expect(await getAvailableCount(prisma, court.id, T0)).toBe(2);
    expect(await notes(members[0].id, "RESERVATION_RELEASED")).toBe(1);
  });

  it("有候補遞補、人數仍滿 → 保留維持 ACTIVE", async () => {
    const { groupId, members } = await fullGroup();
    const wait = await createTestUser(prisma, T0);
    await joinGroup(prisma, { groupId, userId: wait.id, at: T0 });
    await runScheduledTasks(prisma, beforeStart(15));
    await leaveGroup(prisma, { groupId, userId: members[2].id, at: beforeStart(10) });
    expect((await reservations(groupId))[0].status).toBe("ACTIVE");
  });

  it("揪團取消 → 保留 RELEASED", async () => {
    const { court, groupId, organizer } = await fullGroup();
    await runScheduledTasks(prisma, beforeStart(15));
    await cancelGroup(prisma, { groupId, userId: organizer.id, at: beforeStart(10) });
    expect((await reservations(groupId))[0]).toMatchObject({
      status: "RELEASED",
      releaseReason: "揪團取消",
    });
    expect(await getAvailableCount(prisma, court.id, T0)).toBe(2);
    // 取消的人自己不會收到「保留已釋出」
    expect(await notes(organizer.id, "RESERVATION_RELEASED")).toBe(0);
  });

  it("保留的建立者退出、候補遞補人數仍滿 → 釋出（不記到已離團的人），其他成員可再保留", async () => {
    const { groupId, organizer, members } = await fullGroup();
    const wait = await createTestUser(prisma, T0);
    await joinGroup(prisma, { groupId, userId: wait.id, at: T0 });
    await runScheduledTasks(prisma, beforeStart(15)); // 以發起人身分自動保留
    await leaveGroup(prisma, { groupId, userId: organizer.id, at: beforeStart(10) });
    const [res] = await reservations(groupId);
    expect(res.status).toBe("RELEASED");
    expect(await status(groupId)).toBe("FULL");
    expect(
      (await reserveManually(prisma, { groupId, userId: members[1].id, at: beforeStart(9) })).ok,
    ).toBe(true);
    // 過期時記在按下的成員身上，不是已離團的發起人
    await runScheduledTasks(prisma, at(START_IN + RESERVATION.HOLD_AFTER_MIN * MIN));
    const noShow = async (id: string) =>
      (await prisma.user.findUniqueOrThrow({ where: { id } })).reservationNoShowCount;
    expect(await noShow(organizer.id)).toBe(0);
    expect(await noShow(members[1].id)).toBe(1);
  });

  it("排程沒在保留時間窗內執行到（例如快轉跳過）→ 不保留，已成團的團通知成員一次", async () => {
    const { groupId, members } = await fullGroup();
    const r = await runScheduledTasks(prisma, at(START_IN + 5 * MIN));
    expect(r.autoReserved).toBe(0);
    expect(await reservations(groupId)).toHaveLength(0);
    expect(await notes(members[1].id, "RESERVATION_FAILED")).toBe(1);
    await runScheduledTasks(prisma, at(START_IN + 6 * MIN));
    expect(await notes(members[1].id, "RESERVATION_FAILED")).toBe(1);
  });

  it("T-R4：開打後 15 分鐘未領 → EXPIRED、建立者 noShow +1；30 天內 3 次 → 14 天不可保留", async () => {
    const creator = await createTestUser(prisma, T0, { creditScore: 100 });
    const court = await createTestCourt(prisma, 3);
    // 先放兩筆 30 天內已過期的紀錄
    for (const d of [20, 10]) {
      const g = await prisma.group.create({
        data: {
          courtId: court.id,
          organizerId: creator.id,
          startAt: at(-d * DAY),
          durationMin: 60,
          minPlayers: 2,
          maxPlayers: 2,
          level: "CASUAL",
          status: "ENDED",
          createdAt: at(-d * DAY - DAY),
        },
      });
      await prisma.reservation.create({
        data: {
          groupId: g.id,
          courtId: court.id,
          createdById: creator.id,
          createdAt: at(-d * DAY),
          expiresAt: at(-d * DAY + 15 * MIN),
          status: "EXPIRED",
          closedAt: at(-d * DAY + 15 * MIN),
        },
      });
    }
    const r = await createGroup(prisma, {
      userId: creator.id,
      courtCode: court.code,
      startAt: at(START_IN),
      durationMin: 60,
      minPlayers: 2,
      maxPlayers: 2,
      level: "CASUAL",
      note: "",
      wantReserve: true,
      at: T0,
    });
    if (!r.ok) throw new Error(r.message);
    const mate = await createTestUser(prisma, T0);
    await joinGroup(prisma, { groupId: r.groupId, userId: mate.id, at: T0 });
    await runScheduledTasks(prisma, beforeStart(15));
    expect(await getAvailableCount(prisma, court.id, T0)).toBe(2);

    // 開打後 14 分鐘還在
    await runScheduledTasks(prisma, at(START_IN + 14 * MIN));
    expect((await reservations(r.groupId))[0].status).toBe("ACTIVE");

    const res = await runScheduledTasks(prisma, at(START_IN + RESERVATION.HOLD_AFTER_MIN * MIN));
    expect(res.reservationsExpired).toBe(1);
    expect((await reservations(r.groupId))[0].status).toBe("EXPIRED");
    expect(await getAvailableCount(prisma, court.id, T0)).toBe(3);
    const u = await prisma.user.findUniqueOrThrow({ where: { id: creator.id } });
    expect(u.reservationNoShowCount).toBe(1);
    expect(u.creditScore).toBe(100); // 不扣信用分
    expect(u.reserveBannedUntil?.getTime()).toBe(
      at(
        START_IN + RESERVATION.HOLD_AFTER_MIN * MIN + RESERVATION.NO_SHOW_BAN_DAYS * DAY,
      ).getTime(),
    );
    expect(await notes(creator.id, "RESERVATION_BANNED")).toBe(1);
    expect(await notes(mate.id, "RESERVATION_EXPIRED")).toBe(1);
  });

  it("T-R4：只有 1～2 次過期 → 不禁保留；超過 30 天的紀錄不算", async () => {
    const { groupId, organizer, court } = await fullGroup();
    const old = await prisma.group.create({
      data: {
        courtId: court.id,
        organizerId: organizer.id,
        startAt: at(-40 * DAY),
        durationMin: 60,
        minPlayers: 2,
        maxPlayers: 2,
        level: "CASUAL",
        status: "ENDED",
        createdAt: at(-41 * DAY),
      },
    });
    for (const d of [40, 35]) {
      await prisma.reservation.create({
        data: {
          groupId: old.id,
          courtId: court.id,
          createdById: organizer.id,
          createdAt: at(-d * DAY),
          expiresAt: at(-d * DAY),
          status: "EXPIRED",
          closedAt: at(-d * DAY),
        },
      });
    }
    await runScheduledTasks(prisma, beforeStart(15));
    await runScheduledTasks(prisma, at(START_IN + RESERVATION.HOLD_AFTER_MIN * MIN));
    expect((await reservations(groupId)).at(-1)?.status).toBe("EXPIRED");
    const u = await prisma.user.findUniqueOrThrow({ where: { id: organizer.id } });
    expect(u.reservationNoShowCount).toBe(1);
    expect(u.reserveBannedUntil).toBeNull();
  });

  it("T-R5：每團最多 1 筆有效保留（自動保留後再按、兩人同時按）", async () => {
    const a = await fullGroup({ balls: 3 });
    await runScheduledTasks(prisma, beforeStart(15));
    expect(
      await reserveManually(prisma, {
        groupId: a.groupId,
        userId: a.members[1].id,
        at: beforeStart(10),
      }),
    ).toMatchObject({ ok: false, error: "ALREADY" });

    const b = await fullGroup({ balls: 3, wantReserve: false });
    const results = await Promise.allSettled([
      reserveManually(prisma, { groupId: b.groupId, userId: b.members[1].id, at: beforeStart(10) }),
      reserveManually(prisma, { groupId: b.groupId, userId: b.members[2].id, at: beforeStart(10) }),
    ]);
    // 後到的一方拿到友善的 ALREADY，而不是錯誤頁
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
    const values = results.map((r) => (r.status === "fulfilled" ? r.value : null));
    expect(values.filter((v) => v?.ok)).toHaveLength(1);
    expect(values.find((v) => v && !v.ok)).toMatchObject({ error: "ALREADY" });
    expect(
      await prisma.reservation.count({ where: { groupId: b.groupId, status: "ACTIVE" } }),
    ).toBe(1);
  });

  it("揪團詳情：canReserveNow 只在時間窗內、已成團、成員、尚未保留時為 true", async () => {
    const { groupId, members } = await fullGroup({ wantReserve: false });
    const view = async (userId: string | null, when: Date) =>
      (await getGroupDetail(prisma, groupId, userId, when))!;
    expect((await view(members[1].id, beforeStart(16))).canReserveNow).toBe(false);
    expect((await view(members[1].id, beforeStart(15))).canReserveNow).toBe(true);
    expect((await view(null, beforeStart(10))).canReserveNow).toBe(false);
    await reserveManually(prisma, { groupId, userId: members[1].id, at: beforeStart(10) });
    expect((await view(members[1].id, beforeStart(9))).canReserveNow).toBe(false);
  });

  it("信用不足或禁保留中的成員：按鈕顯示但停用，並說明原因（不必按了才被拒）", async () => {
    const { groupId, members } = await fullGroup({ wantReserve: false });
    await prisma.user.update({
      where: { id: members[1].id },
      data: { creditScore: RESERVATION.MIN_CREDIT - 10 },
    });
    await prisma.user.update({
      where: { id: members[2].id },
      data: { reserveBannedUntil: at(24 * 60 * MIN) },
    });
    const low = (await getGroupDetail(prisma, groupId, members[1].id, beforeStart(10)))!;
    expect(low).toMatchObject({ showReserveButton: true, canReserveNow: false });
    expect(low.reserveBlockedReason).toMatch(/你的信用分數 70，未達 80/);
    const banned = (await getGroupDetail(prisma, groupId, members[2].id, beforeStart(10)))!;
    expect(banned.canReserveNow).toBe(false);
    expect(banned.reserveBlockedReason).toMatch(/前不能保留/);
    const ok = (await getGroupDetail(prisma, groupId, members[0].id, beforeStart(10)))!;
    expect(ok).toMatchObject({ canReserveNow: true, reserveBlockedReason: null });
  });
});

describe("T-K4：可借球數扣除保留；剩 1 顆被保留時非成員借不到、成員領得到", () => {
  beforeEach(() => clearDatabase(prisma));

  it("非成員 NO_BALL；成員走領取流程 → Reservation FULFILLED，領取者為借用負責人", async () => {
    const { court, groupId, members } = await fullGroup({ balls: 1 });
    expect(await getAvailableCount(prisma, court.id, T0)).toBe(1);
    await runScheduledTasks(prisma, beforeStart(15));
    expect(await getAvailableCount(prisma, court.id, T0)).toBe(0);

    const outsider = await createTestUser(prisma, T0);
    const when = beforeStart(5);
    expect(await decideScanAction(prisma, outsider.id, court.id, when)).toMatchObject({
      kind: "BORROW",
      eligibility: { ok: false, error: "NO_BALL" },
    });
    const tok1 = (await currentKioskToken(prisma, court.id, when)).token;
    expect(
      await borrowWithToken(prisma, { userId: outsider.id, token: tok1, at: when }),
    ).toMatchObject({ ok: false, error: "NO_BALL" });

    const claimer = members[1];
    expect(await decideScanAction(prisma, claimer.id, court.id, when)).toMatchObject({
      kind: "CLAIM",
      eligibility: { ok: true },
    });
    const later = at(START_IN - 5 * MIN + 31_000);
    const tok2 = (await currentKioskToken(prisma, court.id, later)).token;
    const r = await borrowWithToken(prisma, { userId: claimer.id, token: tok2, at: later });
    expect(r).toMatchObject({ ok: true, claimed: true });
    const [res] = await reservations(groupId);
    expect(res.status).toBe("FULFILLED");
    const borrow = await prisma.borrow.findFirstOrThrow({ where: { reservationId: res.id } });
    expect(borrow.userId).toBe(claimer.id);
    // 領走後到期不會再被判 EXPIRED
    await runScheduledTasks(prisma, at(START_IN + 20 * MIN));
    expect((await reservations(groupId))[0].status).toBe("FULFILLED");
  });

  it("保留過期後（開打後 15 分鐘）成員不能再領，回到一般借球", async () => {
    const { court, members } = await fullGroup({ balls: 1 });
    await runScheduledTasks(prisma, beforeStart(15));
    const after = at(START_IN + RESERVATION.HOLD_AFTER_MIN * MIN);
    expect((await decideScanAction(prisma, members[1].id, court.id, after)).kind).toBe("BORROW");
  });
});
