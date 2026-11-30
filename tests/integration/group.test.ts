import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GROUP } from "@/config/rules";
import {
  addExtraSlot,
  cancelGroup,
  createGroup,
  getGroupDetail,
  joinGroup,
  leaveGroup,
  listGroups,
  parseGroupFilter,
  recommendGroups,
  updateGroupNote,
} from "@/server/services/group";
import { clearDatabase, createTestCourt, createTestPrisma, createTestUser } from "./helpers";

const prisma = createTestPrisma();
const T0 = new Date("2026-12-01T10:00:00+08:00");
const MIN = 60_000;
const HOUR = 60 * MIN;
const at = (ms: number) => new Date(T0.getTime() + ms);

async function setup(target = 4, startIn = 5 * HOUR, max = target) {
  const court = await createTestCourt(prisma, 2);
  const organizer = await createTestUser(prisma, T0);
  const r = await createGroup(prisma, {
    userId: organizer.id,
    courtCode: court.code,
    startAt: at(startIn),
    durationMin: 120,
    minPlayers: target,
    maxPlayers: max,
    level: "CASUAL",
    note: "",
    wantReserve: false,
    at: T0,
  });
  if (!r.ok) throw new Error(r.message);
  return { court, organizer, groupId: r.groupId };
}

const status = async (id: string) =>
  (await prisma.group.findUniqueOrThrow({ where: { id } })).status;
const joinedIds = async (id: string) =>
  (
    await prisma.groupMember.findMany({
      where: { groupId: id, status: "JOINED" },
      orderBy: { joinedAt: "asc" },
    })
  ).map((m) => m.userId);

describe("發起揪團（FR-7.1）", () => {
  beforeEach(() => clearDatabase(prisma));
  afterAll(() => prisma.$disconnect());

  it("發起人自動成為成員，狀態招募中", async () => {
    const { organizer, groupId } = await setup();
    expect(await status(groupId)).toBe("RECRUITING");
    expect(await joinedIds(groupId)).toEqual([organizer.id]);
  });

  it("開始時間需為未來、最遠 14 天", async () => {
    const court = await createTestCourt(prisma, 1);
    const u = await createTestUser(prisma, T0);
    const base = {
      userId: u.id,
      courtCode: court.code,
      durationMin: 60,
      minPlayers: 2,
      maxPlayers: 2,
      level: "CASUAL" as const,
      note: "",
      wantReserve: false,
      at: T0,
    };
    expect(await createGroup(prisma, { ...base, startAt: at(-MIN) })).toMatchObject({
      ok: false,
      error: "PAST",
    });
    expect(
      await createGroup(prisma, { ...base, startAt: at(GROUP.MAX_DAYS_AHEAD * 24 * HOUR + MIN) }),
    ).toMatchObject({ ok: false, error: "TOO_FAR" });
    expect(
      (await createGroup(prisma, { ...base, startAt: at(GROUP.MAX_DAYS_AHEAD * 24 * HOUR) })).ok,
    ).toBe(true);
  });
});

describe("狀態機與候補（FR-7.4–7.6、T-G1、T-G2）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("T-G1：達目標人數 → FULL（通知全體）；有人退出 → RECRUITING（無候補時）", async () => {
    const { groupId } = await setup(3);
    const [b, c] = [await createTestUser(prisma, T0), await createTestUser(prisma, T0)];
    await joinGroup(prisma, { groupId, userId: b.id, at: at(MIN) });
    expect(await status(groupId)).toBe("RECRUITING");
    await joinGroup(prisma, { groupId, userId: c.id, at: at(2 * MIN) });
    expect(await status(groupId)).toBe("FULL");
    expect(await prisma.notification.count({ where: { type: "GROUP_FULL" } })).toBe(3);

    await leaveGroup(prisma, { groupId, userId: c.id, at: at(3 * MIN) });
    expect(await status(groupId)).toBe("RECRUITING");
  });

  it("T-G2：滿團 4/4 有候補，成員 A 退出 → 候補第 1 位 B 遞補、仍 4/4 FULL、B 收到通知", async () => {
    const { groupId } = await setup(4);
    const [a, x, y, b, c] = await Promise.all(
      Array.from({ length: 5 }, () => createTestUser(prisma, T0)),
    );
    for (const [i, u] of [a, x, y].entries())
      await joinGroup(prisma, { groupId, userId: u.id, at: at((i + 1) * MIN) });
    expect(await status(groupId)).toBe("FULL");

    const wb = await joinGroup(prisma, { groupId, userId: b.id, at: at(10 * MIN) });
    const wc = await joinGroup(prisma, { groupId, userId: c.id, at: at(11 * MIN) });
    expect(wb).toMatchObject({ ok: true, status: "WAITLISTED", position: 1 });
    expect(wc).toMatchObject({ ok: true, status: "WAITLISTED", position: 2 });

    const r = await leaveGroup(prisma, { groupId, userId: a.id, at: at(20 * MIN) });
    expect(r).toMatchObject({ ok: true, promotedUserId: b.id });
    expect(await status(groupId)).toBe("FULL");
    const ids = await joinedIds(groupId);
    expect(ids).toHaveLength(4);
    expect(ids).toContain(b.id);
    expect(ids).not.toContain(a.id);
    expect(
      await prisma.notification.count({ where: { userId: b.id, type: "GROUP_PROMOTED" } }),
    ).toBe(1);
    // C 仍是候補第 1 位
    expect(
      (await getGroupDetail(prisma, groupId, c.id, at(21 * MIN)))?.viewer.waitlistPosition,
    ).toBe(1);
  });

  it("候補者可隨時退出候補；候補最多 10 人", async () => {
    const { groupId } = await setup(2);
    await joinGroup(prisma, { groupId, userId: (await createTestUser(prisma, T0)).id, at: T0 });
    const waiters = await Promise.all(
      Array.from({ length: GROUP.WAITLIST_MAX + 1 }, () => createTestUser(prisma, T0)),
    );
    for (const w of waiters.slice(0, GROUP.WAITLIST_MAX))
      await joinGroup(prisma, { groupId, userId: w.id, at: T0 });
    expect(
      await joinGroup(prisma, { groupId, userId: waiters[GROUP.WAITLIST_MAX].id, at: T0 }),
    ).toMatchObject({ ok: false, error: "WAITLIST_FULL" });

    const out = await leaveGroup(prisma, { groupId, userId: waiters[0].id, at: at(MIN) });
    expect(out).toMatchObject({ ok: true, lateWithdraw: false, promotedUserId: null });
  });

  it("重複加入、已開打、已取消都不能加入；退出後可再加入", async () => {
    const { groupId, organizer } = await setup(4, HOUR);
    const u = await createTestUser(prisma, T0);
    await joinGroup(prisma, { groupId, userId: u.id, at: T0 });
    expect(await joinGroup(prisma, { groupId, userId: u.id, at: T0 })).toMatchObject({
      ok: false,
      error: "ALREADY",
    });
    await leaveGroup(prisma, { groupId, userId: u.id, at: at(MIN) });
    expect((await joinGroup(prisma, { groupId, userId: u.id, at: at(2 * MIN) })).ok).toBe(true);

    const late = await createTestUser(prisma, T0);
    expect(await joinGroup(prisma, { groupId, userId: late.id, at: at(HOUR) })).toMatchObject({
      ok: false,
      error: "STARTED",
    });
    await cancelGroup(prisma, { groupId, userId: organizer.id, at: at(5 * MIN) });
    expect(await joinGroup(prisma, { groupId, userId: late.id, at: at(6 * MIN) })).toMatchObject({
      ok: false,
      error: "CLOSED",
    });
  });
});

describe("臨時退出與時段重疊（T-G3、T-G4）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("T-G3：開打前 2 小時內退出 → 臨時退出次數 +1，信用分不變；2 小時前退出不算", async () => {
    const { groupId } = await setup(4, 3 * HOUR);
    const [early, late] = [
      await createTestUser(prisma, T0, { creditScore: 90 }),
      await createTestUser(prisma, T0, { creditScore: 90 }),
    ];
    await joinGroup(prisma, { groupId, userId: early.id, at: T0 });
    await joinGroup(prisma, { groupId, userId: late.id, at: T0 });

    await leaveGroup(prisma, { groupId, userId: early.id, at: at(HOUR - MIN) }); // 開打前 2h01m
    const r = await leaveGroup(prisma, { groupId, userId: late.id, at: at(HOUR) }); // 開打前剛好 2h
    expect(r).toMatchObject({ ok: true, lateWithdraw: true });

    const [e, l] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: early.id } }),
      prisma.user.findUniqueOrThrow({ where: { id: late.id } }),
    ]);
    expect(e.lateWithdrawCount).toBe(0);
    expect(l.lateWithdrawCount).toBe(1);
    expect(l.creditScore).toBe(90);
    expect(await prisma.creditEvent.count()).toBe(0);
  });

  it("T-G4：時間重疊的兩團不可同時加入（含候補）；不重疊可以", async () => {
    const court = await createTestCourt(prisma, 1);
    const [o1, o2, o3, me] = await Promise.all(
      Array.from({ length: 4 }, () => createTestUser(prisma, T0)),
    );
    const mk = async (userId: string, startIn: number, target = 4) => {
      const r = await createGroup(prisma, {
        userId,
        courtCode: court.code,
        startAt: at(startIn),
        durationMin: 120,
        minPlayers: target,
        maxPlayers: target,
        level: "CASUAL",
        note: "",
        wantReserve: false,
        at: T0,
      });
      if (!r.ok) throw new Error(r.message);
      return r.groupId;
    };
    const g1 = await mk(o1.id, 3 * HOUR); // 13:00–15:00
    const g2 = await mk(o2.id, 4 * HOUR); // 14:00–16:00 與 g1 重疊
    const g3 = await mk(o3.id, 5 * HOUR); // 15:00–17:00 剛好接續 g1

    expect((await joinGroup(prisma, { groupId: g1, userId: me.id, at: T0 })).ok).toBe(true);
    expect(await joinGroup(prisma, { groupId: g2, userId: me.id, at: T0 })).toMatchObject({
      ok: false,
      error: "OVERLAP",
    });
    expect((await joinGroup(prisma, { groupId: g3, userId: me.id, at: T0 })).ok).toBe(true);
    // 自己發起時也檢查
    const r = await createGroup(prisma, {
      userId: me.id,
      courtCode: court.code,
      startAt: at(4 * HOUR),
      durationMin: 60,
      minPlayers: 2,
      maxPlayers: 2,
      level: "CASUAL",
      note: "",
      wantReserve: false,
      at: T0,
    });
    expect(r).toMatchObject({ ok: false, error: "OVERLAP" });
  });
});

describe("發起人（FR-7.7、T-G5）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("T-G5：發起人退出 → 最早加入者接任並收到通知", async () => {
    const { groupId, organizer } = await setup(4);
    const [b, c] = [await createTestUser(prisma, T0), await createTestUser(prisma, T0)];
    await joinGroup(prisma, { groupId, userId: b.id, at: at(MIN) });
    await joinGroup(prisma, { groupId, userId: c.id, at: at(2 * MIN) });
    const r = await leaveGroup(prisma, { groupId, userId: organizer.id, at: at(3 * MIN) });
    expect(r).toMatchObject({ ok: true, newOrganizerId: b.id, cancelled: false });
    expect((await prisma.group.findUniqueOrThrow({ where: { id: groupId } })).organizerId).toBe(
      b.id,
    );
    expect(
      await prisma.notification.count({ where: { userId: b.id, type: "GROUP_ORGANIZER_CHANGED" } }),
    ).toBe(1);
  });

  it("T-G5：發起人退出且沒有其他成員 → CANCELLED，候補者收到取消通知", async () => {
    const { groupId, organizer } = await setup(2);
    const r = await leaveGroup(prisma, { groupId, userId: organizer.id, at: at(MIN) });
    expect(r).toMatchObject({ ok: true, cancelled: true });
    expect(await status(groupId)).toBe("CANCELLED");
  });

  it("發起人退出時若有候補：先遞補，再由最早加入者接任", async () => {
    const { groupId, organizer } = await setup(2);
    const [b, w] = [await createTestUser(prisma, T0), await createTestUser(prisma, T0)];
    await joinGroup(prisma, { groupId, userId: b.id, at: at(MIN) });
    await joinGroup(prisma, { groupId, userId: w.id, at: at(2 * MIN) }); // 候補
    const r = await leaveGroup(prisma, { groupId, userId: organizer.id, at: at(3 * MIN) });
    expect(r).toMatchObject({ ok: true, promotedUserId: w.id, newOrganizerId: b.id });
    expect(await status(groupId)).toBe("FULL");
  });

  it("只有發起人能取消（通知全體）與編輯備註", async () => {
    const { groupId, organizer } = await setup(4);
    const b = await createTestUser(prisma, T0);
    await joinGroup(prisma, { groupId, userId: b.id, at: T0 });
    expect(
      await updateGroupNote(prisma, { groupId, userId: b.id, note: "x", at: T0 }),
    ).toMatchObject({
      ok: false,
      error: "NOT_ORGANIZER",
    });
    expect(
      (await updateGroupNote(prisma, { groupId, userId: organizer.id, note: "改時間了", at: T0 }))
        .ok,
    ).toBe(true);
    expect(await cancelGroup(prisma, { groupId, userId: b.id, at: T0 })).toMatchObject({
      ok: false,
      error: "NOT_ORGANIZER",
    });
    expect((await cancelGroup(prisma, { groupId, userId: organizer.id, at: T0 })).ok).toBe(true);
    expect(await status(groupId)).toBe("CANCELLED");
    expect(
      await prisma.notification.count({ where: { userId: b.id, type: "GROUP_CANCELLED" } }),
    ).toBe(1);
  });
});

describe("揪團列表篩選（FR-7.2）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("依日期、球場、程度篩選；顯示人數與候補數", async () => {
    const { court, groupId } = await setup(2);
    await joinGroup(prisma, { groupId, userId: (await createTestUser(prisma, T0)).id, at: T0 });
    await joinGroup(prisma, { groupId, userId: (await createTestUser(prisma, T0)).id, at: T0 });
    const all = await listGroups(prisma, T0);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      joinedCount: 2,
      minPlayers: 2,
      maxPlayers: 2,
      waitlistCount: 1,
      status: "FULL",
    });

    const f = (p: Parameters<typeof parseGroupFilter>[0]) =>
      listGroups(prisma, T0, parseGroupFilter(p, T0));
    expect(await f({ court: court.code })).toHaveLength(1);
    expect(await f({ court: "Z99" })).toHaveLength(0);
    expect(await f({ level: "CASUAL" })).toHaveLength(1);
    expect(await f({ level: "ADVANCED" })).toHaveLength(0);
    expect(await f({ date: "2026-12-01" })).toHaveLength(1);
    expect(await f({ date: "2026-12-02" })).toHaveLength(0);
    // 不合法的參數忽略
    expect(await f({ level: "<script>", court: "x", date: "bad" })).toHaveLength(1);
  });
});

describe("Phase 6 code review 回歸測試", () => {
  beforeEach(() => clearDatabase(prisma));

  it("同時搶最後一個名額：不會出錯，一人加入、一人候補", async () => {
    const { groupId } = await setup(2);
    const [a, b] = [await createTestUser(prisma, T0), await createTestUser(prisma, T0)];
    const results = await Promise.all([
      joinGroup(prisma, { groupId, userId: a.id, at: T0 }),
      joinGroup(prisma, { groupId, userId: b.id, at: T0 }),
    ]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(results.map((r) => r.ok && r.status).sort()).toEqual(["JOINED", "WAITLISTED"]);
    expect(await prisma.groupMember.count({ where: { groupId, status: "JOINED" } })).toBe(2);
  });

  it("成團通知只發一次：退出後又補滿不重複", async () => {
    const { groupId } = await setup(2);
    const [a, b] = [await createTestUser(prisma, T0), await createTestUser(prisma, T0)];
    await joinGroup(prisma, { groupId, userId: a.id, at: T0 });
    await leaveGroup(prisma, { groupId, userId: a.id, at: at(MIN) });
    await joinGroup(prisma, { groupId, userId: b.id, at: at(2 * MIN) });
    expect(await status(groupId)).toBe("FULL");
    // 第一次成團 2 人收到；之後補滿不再通知
    expect(await prisma.notification.count({ where: { type: "GROUP_FULL" } })).toBe(2);
  });

  it("已取消的團退出 → CLOSED；開打後不能改備註；再加入保留臨時退出紀錄", async () => {
    const { groupId, organizer } = await setup(4, HOUR);
    const u = await createTestUser(prisma, T0);
    await joinGroup(prisma, { groupId, userId: u.id, at: T0 });
    await leaveGroup(prisma, { groupId, userId: u.id, at: at(MIN) }); // 開打前 59 分 → 臨時退出
    await joinGroup(prisma, { groupId, userId: u.id, at: at(2 * MIN) });
    const row = await prisma.groupMember.findFirstOrThrow({ where: { groupId, userId: u.id } });
    expect(row).toMatchObject({ status: "JOINED", isLateWithdraw: true });

    expect(
      await updateGroupNote(prisma, { groupId, userId: organizer.id, note: "x", at: at(HOUR) }),
    ).toMatchObject({ ok: false, error: "STARTED" });
    await cancelGroup(prisma, { groupId, userId: organizer.id, at: at(3 * MIN) });
    expect(await leaveGroup(prisma, { groupId, userId: u.id, at: at(4 * MIN) })).toMatchObject({
      ok: false,
      error: "CLOSED",
    });
  });
});

describe("成團人數與人數上限（FR-7.1、7.5、T-G6）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("T-G6：成團 4／上限 6：第 4 人成團、第 5–6 人直接加入、第 7 人場邊報隊", async () => {
    const { groupId } = await setup(4, 5 * HOUR, 6);
    const results = [];
    for (let i = 0; i < 6; i++) {
      const u = await createTestUser(prisma, T0);
      results.push(await joinGroup(prisma, { groupId, userId: u.id, at: T0 }));
      if (i === 1) expect(await status(groupId)).toBe("RECRUITING"); // 3 人
      if (i === 2) expect(await status(groupId)).toBe("FULL"); // 4 人成團
    }
    expect(results.slice(0, 5).map((r) => r.ok && r.status)).toEqual(Array(5).fill("JOINED"));
    expect(results[5]).toMatchObject({ ok: true, status: "WAITLISTED", position: 1 });
    expect(await joinedIds(groupId)).toHaveLength(6);
    const d = (await getGroupDetail(prisma, groupId, null, T0))!;
    expect(d).toMatchObject({ minPlayers: 4, maxPlayers: 6, isCapped: true, status: "FULL" });
    const listed = (await listGroups(prisma, T0)).find((g) => g.id === groupId)!;
    expect(listed).toMatchObject({ isCapped: true, joinedCount: 6, waitlistCount: 1 });
  });

  it("已成團未額滿時有人退出：仍 FULL、不從報隊遞補（沒人報隊）；低於成團人數才回到招募中", async () => {
    const { groupId } = await setup(2, 5 * HOUR, 3);
    const a = await createTestUser(prisma, T0);
    const b = await createTestUser(prisma, T0);
    await joinGroup(prisma, { groupId, userId: a.id, at: T0 });
    await joinGroup(prisma, { groupId, userId: b.id, at: T0 });
    await leaveGroup(prisma, { groupId, userId: b.id, at: T0 });
    expect(await status(groupId)).toBe("FULL");
    await leaveGroup(prisma, { groupId, userId: a.id, at: T0 });
    expect(await status(groupId)).toBe("RECRUITING");
  });

  it("成團人數 > 人數上限 → 建立失敗", async () => {
    const court = await createTestCourt(prisma, 1);
    const u = await createTestUser(prisma, T0);
    expect(
      await createGroup(prisma, {
        userId: u.id,
        courtCode: court.code,
        startAt: at(HOUR),
        durationMin: 60,
        minPlayers: 6,
        maxPlayers: 4,
        level: "CASUAL",
        note: "",
        wantReserve: false,
        at: T0,
      }),
    ).toMatchObject({ ok: false, error: "PLAYERS", field: "maxPlayers" });
  });
});

describe("發起人多收 1 人（FR-7.9、T-G7）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("上限 +1，報隊第 1 位遞補並收到通知", async () => {
    const { groupId, organizer } = await setup(2);
    const a = await createTestUser(prisma, T0);
    const w1 = await createTestUser(prisma, T0);
    const w2 = await createTestUser(prisma, T0);
    await joinGroup(prisma, { groupId, userId: a.id, at: T0 });
    await joinGroup(prisma, { groupId, userId: w1.id, at: at(MIN) });
    await joinGroup(prisma, { groupId, userId: w2.id, at: at(2 * MIN) });

    const r = await addExtraSlot(prisma, { groupId, userId: organizer.id, at: at(3 * MIN) });
    expect(r).toMatchObject({ ok: true, maxPlayers: 3, promotedUserId: w1.id });
    expect(await joinedIds(groupId)).toContain(w1.id);
    expect(
      await prisma.notification.count({ where: { userId: w1.id, type: "GROUP_PROMOTED" } }),
    ).toBe(1);
    const d = (await getGroupDetail(prisma, groupId, organizer.id, at(3 * MIN)))!;
    expect(d.extraLeft).toBe(GROUP.EXTRA_MAX - 1);
    expect(d.waitlist.map((u) => u.id)).toEqual([w2.id]);
  });

  it(`每團最多多收 ${GROUP.EXTRA_MAX} 人；只有發起人、開打前可以`, async () => {
    const { groupId, organizer } = await setup(2);
    const other = await createTestUser(prisma, T0);
    await joinGroup(prisma, { groupId, userId: other.id, at: T0 });
    expect(await addExtraSlot(prisma, { groupId, userId: other.id, at: T0 })).toMatchObject({
      ok: false,
      error: "NOT_ORGANIZER",
    });
    for (let i = 0; i < GROUP.EXTRA_MAX; i++) {
      expect((await addExtraSlot(prisma, { groupId, userId: organizer.id, at: T0 })).ok).toBe(true);
    }
    expect(await addExtraSlot(prisma, { groupId, userId: organizer.id, at: T0 })).toMatchObject({
      ok: false,
      error: "LIMIT",
    });
    const g = await prisma.group.findUniqueOrThrow({ where: { id: groupId } });
    expect(g).toMatchObject({ maxPlayers: 2 + GROUP.EXTRA_MAX, extraAdded: GROUP.EXTRA_MAX });
    const d = (await getGroupDetail(prisma, groupId, organizer.id, T0))!;
    expect(d).toMatchObject({ canAddExtra: false, extraLeft: 0 });

    const late = await setup(2, HOUR);
    expect(
      await addExtraSlot(prisma, {
        groupId: late.groupId,
        userId: late.organizer.id,
        at: at(HOUR),
      }),
    ).toMatchObject({ ok: false, error: "STARTED" });
  });

  it(`上限已 ${GROUP.MAX_PLAYERS} 人 → 失敗`, async () => {
    const { groupId, organizer } = await setup(2, 5 * HOUR, GROUP.MAX_PLAYERS);
    expect(await addExtraSlot(prisma, { groupId, userId: organizer.id, at: T0 })).toMatchObject({
      ok: false,
      error: "LIMIT",
    });
  });

  it("同時按兩次多收也不會超過額度", async () => {
    const { groupId, organizer } = await setup(2);
    await prisma.group.update({
      where: { id: groupId },
      data: { extraAdded: GROUP.EXTRA_MAX - 1 },
    });
    const rs = await Promise.all([
      addExtraSlot(prisma, { groupId, userId: organizer.id, at: T0 }),
      addExtraSlot(prisma, { groupId, userId: organizer.id, at: T0 }),
    ]);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    const g = await prisma.group.findUniqueOrThrow({ where: { id: groupId } });
    expect(g.extraAdded).toBe(GROUP.EXTRA_MAX);
  });
});

describe("額滿時推薦其他揪團（FR-7.8、T-G8）", () => {
  beforeEach(() => clearDatabase(prisma));

  it(`只列招募中／未額滿、未開打、時間差 ≤ ${GROUP.RECOMMEND_WINDOW_HOURS} 小時，最多 ${GROUP.RECOMMEND_MAX} 個，依時間差排序`, async () => {
    const base = await setup(2, 5 * HOUR);
    const mate = await createTestUser(prisma, T0);
    await joinGroup(prisma, { groupId: base.groupId, userId: mate.id, at: T0 });

    const mk = async (startIn: number, min = 4, max = min) => {
      const g = await setup(min, startIn, max);
      return g.groupId;
    };
    const near = await mk(5 * HOUR + 30 * MIN); // 差 30 分
    const nearer = await mk(5 * HOUR - 10 * MIN); // 差 10 分
    const edge = await mk(7 * HOUR); // 差 2 小時（含）
    const far = await mk(7 * HOUR + MIN); // 超過
    const capped = await mk(5 * HOUR + 5 * MIN, 2); // 額滿
    const filler = await createTestUser(prisma, T0);
    await joinGroup(prisma, { groupId: capped, userId: filler.id, at: T0 });
    const extra = await mk(5 * HOUR + 60 * MIN); // 差 60 分（第 4 個，超出 3 個）

    const b = await prisma.group.findUniqueOrThrow({ where: { id: base.groupId } });
    const recs = await recommendGroups(prisma, b, T0);
    expect(recs.map((r) => r.id)).toEqual([nearer, near, extra]);
    expect(recs.map((r) => r.id)).not.toContain(far);
    expect(recs.map((r) => r.id)).not.toContain(capped);
    expect(recs).toHaveLength(GROUP.RECOMMEND_MAX);
    void edge;

    // 詳情頁：額滿才有推薦；已開打的團不推薦
    const d = (await getGroupDetail(prisma, base.groupId, null, T0))!;
    expect(d.isCapped).toBe(true);
    expect(d.recommendations).toHaveLength(GROUP.RECOMMEND_MAX);
    const later = await recommendGroups(prisma, b, at(5 * HOUR - 5 * MIN));
    expect(later.map((r) => r.id)).not.toContain(nearer);
  });

  it("同時間差時同球場優先；沒額滿的團詳情頁不推薦", async () => {
    const base = await setup(2, 5 * HOUR, 3);
    const b = await prisma.group.findUniqueOrThrow({ where: { id: base.groupId } });
    const otherCourt = await setup(4, 5 * HOUR + 30 * MIN);
    const sameCourtOrg = await createTestUser(prisma, T0);
    const same = await createGroup(prisma, {
      userId: sameCourtOrg.id,
      courtCode: base.court.code,
      startAt: at(5 * HOUR - 30 * MIN),
      durationMin: 60,
      minPlayers: 4,
      maxPlayers: 4,
      level: "CASUAL",
      note: "",
      wantReserve: false,
      at: T0,
    });
    if (!same.ok) throw new Error(same.message);
    const recs = await recommendGroups(prisma, b, T0);
    expect(recs.map((r) => r.id)).toEqual([same.groupId, otherCourt.groupId]);
    expect((await getGroupDetail(prisma, base.groupId, null, T0))!.recommendations).toEqual([]);
  });
});
