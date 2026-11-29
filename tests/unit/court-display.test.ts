import { describe, expect, it } from "vitest";
import { MAP } from "@/config/rules";
import { fanOffsets, shortLabel } from "@/lib/court-pins";
import { formatDate, formatDateTime, formatNT, formatTime } from "@/lib/format";
import { distanceMeters, formatDistance } from "@/lib/geo";
import {
  type CourtSummary,
  markerColor,
  needsRecommendation,
  recommendNearby,
} from "@/server/services/court";

describe("標記顏色（FR-2.1）", () => {
  it("≥3 綠、1–2 黃、0 紅", () => {
    expect(markerColor(6)).toBe("green");
    expect(markerColor(MAP.GREEN_MIN_AVAILABLE)).toBe("green");
    expect(markerColor(2)).toBe("yellow");
    expect(markerColor(MAP.YELLOW_MIN_AVAILABLE)).toBe("yellow");
    expect(markerColor(0)).toBe("red");
  });
});

describe("時間格式（Asia/Taipei，與執行環境時區無關）", () => {
  // 2026-11-29 15:05 UTC = 11/29（日）23:05 台北；跨日檢查
  const d = new Date("2026-11-29T15:05:00Z");
  it("日期時間含星期", () => {
    expect(formatDateTime(d)).toBe("11/29（日）23:05");
    expect(formatDateTime(new Date("2026-11-29T16:30:00Z"))).toBe("11/30（一）00:30");
  });
  it("日期、時間、金額", () => {
    expect(formatDate(d)).toBe("2026/11/29");
    expect(formatTime(d)).toBe("23:05");
    expect(formatNT(1200)).toBe("NT$1,200");
    expect(formatNT(30)).toBe("NT$30");
  });
});

describe("距離", () => {
  it("河堤 A1 到 A2 約 19 公尺、A1 到 A10 約 1.3 公里", () => {
    const a1 = { lat: 24.995368, lng: 121.573929 };
    const a2 = { lat: 24.995483, lng: 121.573791 };
    const a10 = { lat: 24.983418, lng: 121.571091 };
    expect(distanceMeters(a1, a2)).toBeGreaterThan(15);
    expect(distanceMeters(a1, a2)).toBeLessThan(25);
    expect(distanceMeters(a1, a10)).toBeGreaterThan(1250);
    expect(distanceMeters(a1, a10)).toBeLessThan(1400);
  });
  it("顯示格式", () => {
    expect(formatDistance(347)).toBe("350 m");
    expect(formatDistance(1349)).toBe("1.3 km");
  });
});

describe("地圖標記排列", () => {
  it("短名稱：取名稱最後的代號，否則用球場代號", () => {
    expect(shortLabel({ code: "C01", name: "河堤籃球場 A1" })).toBe("A1");
    expect(shortLabel({ code: "C10", name: "河堤籃球場 A10" })).toBe("A10");
    expect(shortLabel({ code: "C03", name: "政大體育館" })).toBe("C03");
  });

  it("相近的球場左右排開、遠的不動；鏈狀相近也併成一組", () => {
    const courts = [
      { code: "A", lat: 25, lng: 121 },
      { code: "B", lat: 25.0001, lng: 121 }, // 距 A 約 11 m
      { code: "C", lat: 25.0011, lng: 121 }, // 距 B 約 111 m、距 A 約 122 m
      { code: "D", lat: 25.01, lng: 121 }, // 很遠
    ];
    const off = fanOffsets(courts, 115, 50);
    expect(off.D).toBe(0);
    expect([off.A, off.B, off.C]).toEqual([-50, 0, 50]);
  });
});

describe("附近推薦（FR-2.5）", () => {
  const base = { total: 6, color: "green", groupsLive: 0, groupsUpcoming: 0 } as const;
  const court = (
    code: string,
    lat: number,
    available: number,
    crowd: CourtSummary["crowd"] = null,
  ): CourtSummary => ({ ...base, code, name: code, lat, lng: 121.57, available, crowd });

  const courts = [
    court("X", 25.0, 0, { level: "FULL", minutesAgo: 3 }),
    court("NEAR_BUSY", 25.0005, 6, { level: "CROWDED", minutesAgo: 1 }), // 擁擠 → 不推薦
    court("NEAR_EMPTY", 25.001, 0), // 沒球 → 不推薦
    court("A", 25.002, 3, { level: "NORMAL", minutesAgo: 10 }),
    court("B", 25.003, 1), // 沒回報 → 可推薦
    court("C", 25.004, 6, { level: "EMPTY", minutesAgo: 5 }),
    court("D", 25.005, 6),
  ];

  it("沒球或擁擠／滿場時才需要推薦", () => {
    expect(needsRecommendation(courts[0])).toBe(true);
    expect(needsRecommendation(courts[1])).toBe(true);
    expect(needsRecommendation(courts[3])).toBe(false);
    expect(needsRecommendation(courts[4])).toBe(false);
  });

  it("依距離取最近 3 個：可借 > 0 且人潮 ≤ 普通，排除自己", () => {
    const r = recommendNearby(courts, "X");
    expect(r.map((c) => c.code)).toEqual(["A", "B", "C"]);
    expect(r[0].distance).toBeLessThan(r[1].distance);
  });

  it("沒有符合條件的球場時回傳空陣列", () => {
    expect(recommendNearby([courts[0], courts[1]], "X")).toEqual([]);
  });
});

describe("距離格式邊界", () => {
  it("996 m 顯示為 1.0 km 而非 1000 m", () => {
    expect(formatDistance(994)).toBe("990 m");
    expect(formatDistance(996)).toBe("1.0 km");
  });
});

describe("跨日時間顯示", () => {
  it("同一天只顯示時間，跨日加上日期", async () => {
    const { formatTimeFrom } = await import("@/lib/format");
    const ref = new Date("2026-12-01T21:16:00+08:00");
    expect(formatTimeFrom(new Date("2026-12-01T23:50:00+08:00"), ref)).toBe("23:50");
    expect(formatTimeFrom(new Date("2026-12-02T00:16:00+08:00"), ref)).toBe("12/2（三）00:16");
  });
});

describe("不存在的日期一律拒絕", () => {
  it("2/30、2/31 等日期不會被進位到下個月", async () => {
    const { parseTaipeiLocal, taipeiDayRange } = await import("@/lib/format");
    expect(parseTaipeiLocal("2026-02-30T19:00")).toBeNull();
    expect(parseTaipeiLocal("2026-04-31T08:00")).toBeNull();
    expect(parseTaipeiLocal("2026-12-01T19:30")?.toISOString()).toBe("2026-12-01T11:30:00.000Z");
    expect(taipeiDayRange(new Date(), "2026-02-31")).toBeNull();
  });
});
