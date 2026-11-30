import { GROUP, MAP, type CrowdLevel } from "@/config/rules";
import { distanceMeters } from "@/lib/geo";
import type { Db, Tx } from "@/server/types";

/** 球場地圖與即時資訊（FR-2）。 */

const MIN_MS = 60_000;

export type MarkerColor = "green" | "yellow" | "red";

/** FR-2.1：綠（≥3）、黃（1–2）、紅（0）。 */
export function markerColor(available: number): MarkerColor {
  if (available >= MAP.GREEN_MIN_AVAILABLE) return "green";
  if (available >= MAP.YELLOW_MIN_AVAILABLE) return "yellow";
  return "red";
}

/**
 * 可借球數（§5.2）：AVAILABLE 球數 − 有效保留數，最低 0。
 * 借球、保留等 transaction 內也要用這個函式判斷。
 * 已過領取期限、但排程還沒標成 EXPIRED 的保留不再佔球。
 */
export async function getAvailableCount(db: Db | Tx, courtId: string, at: Date): Promise<number> {
  const [available, reserved] = await Promise.all([
    db.ball.count({ where: { courtId, status: "AVAILABLE" } }),
    db.reservation.count({ where: { courtId, status: "ACTIVE", expiresAt: { gt: at } } }),
  ]);
  return Math.max(0, available - reserved);
}

export interface CrowdInfo {
  level: CrowdLevel;
  minutesAgo: number;
}

export interface CourtSummary {
  code: string;
  name: string;
  lat: number;
  lng: number;
  available: number;
  total: number;
  color: MarkerColor;
  /** 60 分鐘內最新一筆人潮回報；無則 null（FR-9.2） */
  crowd: CrowdInfo | null;
  /** 進行中的揪團數 */
  groupsLive: number;
  /** 2 小時內即將開始的揪團數 */
  groupsUpcoming: number;
}

// ── FR-2.5 附近推薦（純函式，用戶端與伺服器共用） ──────────────────

const CALM_CROWD: CrowdLevel[] = ["EMPTY", "NORMAL"];

/** 人潮「擁擠／滿場」或沒球時，卡片要顯示附近推薦。 */
export function needsRecommendation(court: Pick<CourtSummary, "available" | "crowd">): boolean {
  return court.available === 0 || (court.crowd != null && !CALM_CROWD.includes(court.crowd.level));
}

/**
 * 依距離列出最近的球場：可借 > 0 且人潮 ≤ 普通（沒有回報視為未知，也列入）。
 * 回傳附距離（公尺）。
 */
export function recommendNearby(
  courts: CourtSummary[],
  fromCode: string,
  count: number = MAP.RECOMMEND_COUNT,
): Array<CourtSummary & { distance: number }> {
  const from = courts.find((c) => c.code === fromCode);
  if (!from) return [];
  return courts
    .filter(
      (c) =>
        c.code !== fromCode &&
        c.available > 0 &&
        (c.crowd == null || CALM_CROWD.includes(c.crowd.level)),
    )
    .map((c) => ({ ...c, distance: distanceMeters(from, c) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, count);
}

/** 所有球場的即時摘要（地圖首頁、列表、輪詢 API）。 */
export async function listCourtSummaries(db: Db, at: Date): Promise<CourtSummary[]> {
  const t = at.getTime();
  const crowdSince = new Date(t - MAP.CROWD_VALID_MIN * MIN_MS);
  const upcomingUntil = new Date(t + GROUP.UPCOMING_WINDOW_HOURS * 60 * MIN_MS);
  // 進行中的揪團最多開打 AUTO_CLOSE_AFTER_MIN 分鐘前開始
  const liveSince = new Date(t - GROUP.AUTO_CLOSE_AFTER_MIN * MIN_MS);

  const [courts, ballCounts, reservations, crowdReports, groups] = await Promise.all([
    db.court.findMany({
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, lat: true, lng: true },
    }),
    db.ball.groupBy({ by: ["courtId", "status"], _count: { _all: true } }),
    db.reservation.groupBy({
      by: ["courtId"],
      where: { status: "ACTIVE", expiresAt: { gt: at } },
      _count: { _all: true },
    }),
    db.crowdReport.findMany({
      where: { createdAt: { gte: crowdSince, lte: at } },
      orderBy: { createdAt: "desc" },
      select: { courtId: true, level: true, createdAt: true },
    }),
    db.group.findMany({
      where: {
        status: { in: ["RECRUITING", "FULL"] },
        startAt: { gte: liveSince, lte: upcomingUntil },
      },
      select: { courtId: true, startAt: true, durationMin: true },
    }),
  ]);

  return courts.map((c) => {
    const counts = ballCounts.filter((b) => b.courtId === c.id);
    const total = counts.reduce((s, b) => s + b._count._all, 0);
    const availableBalls = counts.find((b) => b.status === "AVAILABLE")?._count._all ?? 0;
    const reserved = reservations.find((r) => r.courtId === c.id)?._count._all ?? 0;
    const available = Math.max(0, availableBalls - reserved);

    const latest = crowdReports.find((r) => r.courtId === c.id);
    const crowd = latest
      ? {
          level: latest.level as CrowdLevel,
          minutesAgo: Math.max(0, Math.floor((t - latest.createdAt.getTime()) / MIN_MS)),
        }
      : null;

    let groupsLive = 0;
    let groupsUpcoming = 0;
    for (const g of groups) {
      if (g.courtId !== c.id) continue;
      const start = g.startAt.getTime();
      const end = start + g.durationMin * MIN_MS;
      if (start <= t && t < end) groupsLive++;
      else if (start > t) groupsUpcoming++;
    }

    return {
      code: c.code,
      name: c.name,
      lat: c.lat,
      lng: c.lng,
      available,
      total,
      color: markerColor(available),
      crowd,
      groupsLive,
      groupsUpcoming,
    };
  });
}

export function findCourtByCode(db: Db, code: string) {
  return db.court.findUnique({ where: { code }, select: { code: true, name: true } });
}

/** 球場詳情：摘要＋此場地尚未結束的揪團。 */
export async function getCourtDetail(db: Db, code: string, at: Date) {
  const court = await db.court.findUnique({
    where: { code },
    select: { id: true, address: true },
  });
  if (!court) return null;
  const summary = (await listCourtSummaries(db, at)).find((c) => c.code === code)!;
  const liveSince = new Date(at.getTime() - GROUP.AUTO_CLOSE_AFTER_MIN * MIN_MS);

  const groups = await db.group.findMany({
    where: {
      courtId: court.id,
      status: { in: ["RECRUITING", "FULL"] },
      startAt: { gte: liveSince },
    },
    orderBy: { startAt: "asc" },
    select: {
      id: true,
      startAt: true,
      durationMin: true,
      minPlayers: true,
      maxPlayers: true,
      level: true,
      status: true,
      wantReserve: true,
      _count: { select: { members: { where: { status: "JOINED" } } } },
    },
  });

  return {
    ...summary,
    address: court.address,
    groups: groups
      // 已結束（超過預計時長）的不列；先過濾再取前 20，避免剛結束的團佔掉名額
      .filter((g) => g.startAt.getTime() + g.durationMin * MIN_MS > at.getTime())
      .slice(0, 20)
      .map(({ _count, ...g }) => ({
        ...g,
        joinedCount: _count.members,
        isCapped: _count.members >= g.maxPlayers,
        isLive: g.startAt.getTime() <= at.getTime(),
      })),
  };
}
export type CourtDetail = NonNullable<Awaited<ReturnType<typeof getCourtDetail>>>;
