import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { BADGES, POINTS, WEATHER } from "@/config/rules";
import {
  CwaWeatherProvider,
  MockWeatherProvider,
  parseCwaRainSlots,
  setMockRainProbability,
} from "@/lib/weather";
import { getBadges } from "@/server/services/badges";
import { createGroup, getGroupDetail, joinGroup } from "@/server/services/group";
import { runScheduledTasks } from "@/server/services/scheduler";
import { clearDatabase, createTestCourt, createTestPrisma, createTestUser } from "./helpers";

const prisma = createTestPrisma();
const T0 = new Date("2026-12-01T10:00:00+08:00");
const MIN = 60_000;
const HOUR = 60 * MIN;
const at = (ms: number) => new Date(T0.getTime() + ms);

afterAll(() => prisma.$disconnect());

async function groupAt(startIn: number) {
  const court = await createTestCourt(prisma, 1);
  const org = await createTestUser(prisma, T0);
  const r = await createGroup(prisma, {
    userId: org.id,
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
  if (!r.ok) throw new Error(r.message);
  const mate = await createTestUser(prisma, T0);
  const wait = await createTestUser(prisma, T0);
  await joinGroup(prisma, { groupId: r.groupId, userId: mate.id, at: T0 });
  await joinGroup(prisma, { groupId: r.groupId, userId: wait.id, at: T0 });
  return { groupId: r.groupId, org, mate, wait };
}
const rainNotes = (userId: string) =>
  prisma.notification.count({ where: { userId, type: "RAIN_ALERT" } });

describe("降雨提醒（FR-13.1）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("開打前 3 小時內、降雨機率 ≥ 60% → 通知成員與場邊報隊一次，揪團頁顯示提示", async () => {
    const soon = await groupAt(2 * HOUR);
    const later = await groupAt(WEATHER.RAIN_CHECK_BEFORE_HOURS * HOUR + 30 * MIN);
    const weather = new MockWeatherProvider(prisma);

    await setMockRainProbability(prisma, WEATHER.RAIN_PROBABILITY_THRESHOLD - 1);
    expect((await runScheduledTasks(prisma, T0, weather)).rainAlerts).toBe(0);
    expect(await rainNotes(soon.mate.id)).toBe(0);
    expect((await getGroupDetail(prisma, soon.groupId, null, T0))!.rainProbability).toBeNull();

    await setMockRainProbability(prisma, 70);
    expect((await runScheduledTasks(prisma, at(MIN), weather)).rainAlerts).toBe(1);
    for (const u of [soon.org, soon.mate, soon.wait]) expect(await rainNotes(u.id)).toBe(1);
    expect(await rainNotes(later.mate.id)).toBe(0); // 還沒進入 3 小時
    expect((await getGroupDetail(prisma, soon.groupId, null, at(MIN)))!.rainProbability).toBe(70);

    // 再跑不重複通知；之後進入 3 小時的團才通知
    await runScheduledTasks(prisma, at(2 * MIN), weather);
    expect(await rainNotes(soon.mate.id)).toBe(1);
    await runScheduledTasks(prisma, at(31 * MIN), weather);
    expect(await rainNotes(later.mate.id)).toBe(1);

    // 已開打的團不顯示提示
    expect(
      (await getGroupDetail(prisma, soon.groupId, null, at(2 * HOUR)))!.rainProbability,
    ).toBeNull();
  });

  it("提醒發出後才加入或報隊的人也會收到；提示只在開打前 3 小時內顯示", async () => {
    const g = await groupAt(2 * HOUR);
    const weather = new MockWeatherProvider(prisma);
    await setMockRainProbability(prisma, 80);
    await runScheduledTasks(prisma, T0, weather);
    const late = await createTestUser(prisma, T0);
    await joinGroup(prisma, { groupId: g.groupId, userId: late.id, at: at(10 * MIN) });
    expect(await rainNotes(late.id)).toBe(1);
    // 時間倒回（例如回到真實時間）比查詢時間早、或還沒進入 3 小時 → 不顯示
    expect((await getGroupDetail(prisma, g.groupId, null, at(-MIN)))!.rainProbability).toBeNull();
    expect(
      (await getGroupDetail(prisma, g.groupId, null, at(-2 * HOUR)))!.rainProbability,
    ).toBeNull();
  });

  it("取不到降雨機率時保留上一次的結果（不覆蓋成沒有資料）", async () => {
    const g = await groupAt(HOUR);
    await setMockRainProbability(prisma, 70);
    await runScheduledTasks(prisma, T0, new MockWeatherProvider(prisma));
    const broken = { name: "cwa" as const, rainProbability: async () => null };
    await runScheduledTasks(prisma, at(MIN), broken);
    expect((await getGroupDetail(prisma, g.groupId, null, at(2 * MIN)))!.rainProbability).toBe(70);
  });

  it("取不到降雨機率（例如氣象署失敗）→ 不發提醒", async () => {
    const g = await groupAt(HOUR);
    const broken = { name: "cwa" as const, rainProbability: async () => null };
    await runScheduledTasks(prisma, T0, broken);
    expect(await rainNotes(g.mate.id)).toBe(0);
  });
});

describe("中央氣象署資料解析（CwaWeatherProvider）", () => {
  const newFormat = {
    records: {
      Locations: [
        {
          Location: [
            {
              LocationName: "文山區",
              WeatherElement: [
                { ElementName: "溫度", Time: [] },
                {
                  ElementName: "3小時降雨機率",
                  Time: [
                    {
                      StartTime: "2026-12-01T09:00:00+08:00",
                      EndTime: "2026-12-01T12:00:00+08:00",
                      ElementValue: [{ ProbabilityOfPrecipitation: "20" }],
                    },
                    {
                      StartTime: "2026-12-01T12:00:00+08:00",
                      EndTime: "2026-12-01T15:00:00+08:00",
                      ElementValue: [{ ProbabilityOfPrecipitation: "80" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  };
  const oldFormat = {
    records: {
      locations: [
        {
          location: [
            {
              locationName: "文山區",
              weatherElement: [
                {
                  elementName: "PoP6h",
                  time: [
                    {
                      startTime: "2026-12-01 12:00:00",
                      endTime: "2026-12-01 18:00:00",
                      elementValue: [{ value: "60", measures: "百分比" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  };

  it("新版與舊版欄位都能解析；找不到地區回空陣列", () => {
    expect(parseCwaRainSlots(newFormat, "文山區").map((s) => s.value)).toEqual([20, 80]);
    const old = parseCwaRainSlots(oldFormat, "文山區");
    expect(old.map((s) => s.value)).toEqual([60]);
    // 沒有時區的時間視為台北時間
    expect(old[0].start).toBe(Date.parse("2026-12-01T12:00:00+08:00"));
    expect(parseCwaRainSlots(newFormat, "大安區")).toEqual([]);
    expect(parseCwaRainSlots({ success: "false" }, "文山區")).toEqual([]);
    // 沒有資料的時段（空白）略過，不當成 0%
    const blank = structuredClone(oldFormat);
    blank.records.locations[0].location[0].weatherElement[0].time[0].elementValue[0].value = " ";
    expect(parseCwaRainSlots(blank, "文山區")).toEqual([]);
  });

  it("依開打時間取對應時段；HTTP 失敗回 null；30 分鐘內不重複呼叫", async () => {
    let calls = 0;
    const fakeFetch = (async () => {
      calls++;
      return new Response(JSON.stringify(newFormat), { status: 200 });
    }) as unknown as typeof fetch;
    const p = new CwaWeatherProvider("test-key", fakeFetch);
    expect(await p.rainProbability(new Date("2026-12-01T13:00:00+08:00"))).toBe(80);
    expect(await p.rainProbability(new Date("2026-12-01T10:00:00+08:00"))).toBe(20);
    expect(await p.rainProbability(new Date("2026-12-02T10:00:00+08:00"))).toBeNull();
    expect(calls).toBe(1);

    const warn = console.warn;
    console.warn = () => {};
    try {
      const failing = new CwaWeatherProvider(
        "bad",
        (async () => new Response("unauthorized", { status: 401 })) as unknown as typeof fetch,
      );
      let failCalls = 0;
      const counting = new CwaWeatherProvider("bad", (async () => {
        failCalls++;
        throw new Error("timeout");
      }) as unknown as typeof fetch);
      expect(await failing.rainProbability(new Date("2026-12-01T13:00:00+08:00"))).toBeNull();
      // 失敗後退避期間內不再呼叫（多個揪團不會各等一次逾時）
      await counting.rainProbability(new Date("2026-12-01T13:00:00+08:00"));
      await counting.rainProbability(new Date("2026-12-01T14:00:00+08:00"));
      expect(failCalls).toBe(1);
    } finally {
      console.warn = warn;
    }
  });
});

describe("徽章（FR-13.2）", () => {
  beforeEach(() => clearDatabase(prisma));

  it("依紀錄計算進度：初次借球、準時還球、有計點的回報、成團的揪團", async () => {
    const u = await createTestUser(prisma, T0);
    let badges = await getBadges(prisma, u.id);
    expect(badges.every((b) => !b.earned)).toBe(true);
    expect(badges.map((b) => b.key)).toEqual(Object.keys(BADGES));

    const court = await createTestCourt(prisma, 1);
    const ball = await prisma.ball.findFirstOrThrow({ where: { courtId: court.id } });
    for (let i = 0; i < BADGES.ON_TIME_10.goal; i++) {
      const b = await prisma.borrow.create({
        data: {
          userId: u.id,
          ballId: ball.id,
          courtId: court.id,
          borrowedAt: at(i * HOUR),
          dueAt: at(i * HOUR + 3 * HOUR),
          returnedAt: at(i * HOUR + 30 * MIN),
          status: "RETURNED",
          rateApplied: 20,
        },
      });
      if (i < BADGES.ON_TIME_10.goal - 1) {
        await prisma.creditEvent.create({
          data: { userId: u.id, delta: 2, reason: "ON_TIME", refId: b.id, note: "", createdAt: T0 },
        });
      }
    }
    for (let i = 0; i < 3; i++) {
      await prisma.crowdReport.create({
        data: {
          courtId: court.id,
          userId: u.id,
          level: "NORMAL",
          pointsAwarded: i === 0 ? 0 : POINTS.CROWD_REPORT,
          createdAt: at(i * MIN),
        },
      });
    }
    badges = await getBadges(prisma, u.id);
    const byKey = Object.fromEntries(badges.map((b) => [b.key, b]));
    expect(byKey.FIRST_BORROW).toMatchObject({ earned: true, progress: 1 });
    expect(byKey.ON_TIME_10).toMatchObject({ earned: false, progress: BADGES.ON_TIME_10.goal - 1 });
    expect(byKey.CROWD_REPORTER_10).toMatchObject({ earned: false, progress: 2 }); // 不計點的不算
    expect(byKey.ORGANIZER_5).toMatchObject({ earned: false, progress: 0 });

    // 發起並成團 5 次（第一次成團時記錄 fullNotifiedAt）
    for (let i = 0; i < BADGES.ORGANIZER_5.goal; i++) {
      const r = await createGroup(prisma, {
        userId: u.id,
        courtCode: court.code,
        startAt: at((i + 1) * 24 * HOUR),
        durationMin: 60,
        minPlayers: 2,
        maxPlayers: 2,
        level: "CASUAL",
        note: "",
        wantReserve: false,
        at: T0,
      });
      if (!r.ok) throw new Error(r.message);
      const mate = await createTestUser(prisma, T0);
      await joinGroup(prisma, { groupId: r.groupId, userId: mate.id, at: T0 });
    }
    const organizer = (await getBadges(prisma, u.id)).find((b) => b.key === "ORGANIZER_5")!;
    expect(organizer).toMatchObject({ earned: true, progress: BADGES.ORGANIZER_5.goal });

    // 取消的團不算
    const one = await prisma.group.findFirstOrThrow({ where: { organizerId: u.id } });
    await prisma.group.update({ where: { id: one.id }, data: { status: "CANCELLED" } });
    const after = (await getBadges(prisma, u.id)).find((b) => b.key === "ORGANIZER_5")!;
    expect(after).toMatchObject({ earned: false, progress: BADGES.ORGANIZER_5.goal - 1 });
  });
});
