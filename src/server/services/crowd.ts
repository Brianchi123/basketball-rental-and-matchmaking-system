import { POINTS, type CrowdLevel } from "@/config/rules";
import { taipeiDayRange } from "@/lib/format";
import { distanceMeters, type LatLng } from "@/lib/geo";
import { awardPoints } from "@/server/services/points";
import { type Db, type Result, fail } from "@/server/types";

/** 人潮回報（FR-9）與計點資格（§4.5）。 */

const MIN_MS = 60_000;
const HOUR_MS = 60 * MIN_MS;

export type CrowdEligibility = "RECENT_BORROW" | "NEARBY";

export interface CrowdReportResult {
  pointsAwarded: number;
  /** 計點依據；不計點時為 null */
  eligibility: CrowdEligibility | null;
  /** 不計點的原因（給使用者看） */
  noPointsReason: string | null;
  /** 回報後的點數餘額 */
  points: number;
}

/**
 * 送出人潮回報。回報一律成功（會更新球場人潮顯示）；是否給點依序判斷：
 * 1. 資格：3 小時內在此場地有借還紀錄，或定位在球場 300 公尺內
 * 2. 同一場地 60 分鐘內已計點 → 不計點
 * 3. 今天（台北時間）已計點 3 次 → 不計點
 */
export async function reportCrowd(
  db: Db,
  input: {
    userId: string;
    courtCode: string;
    level: CrowdLevel;
    /** 瀏覽器定位；取得失敗或拒絕授權為 null */
    position: LatLng | null;
    at: Date;
  },
): Promise<Result<CrowdReportResult, "NOT_FOUND">> {
  const court = await db.court.findUnique({
    where: { code: input.courtCode },
    select: { id: true, lat: true, lng: true },
  });
  if (!court) return fail("NOT_FOUND", "找不到這個球場");
  const t = input.at.getTime();

  return db.$transaction(async (tx) => {
    // 先對使用者做一次寫入取得寫入鎖：同時送出兩次也只會判斷一次冷卻、計點一次
    await tx.$executeRaw`UPDATE "User" SET "points" = "points" WHERE "id" = ${input.userId}`;

    const since = new Date(t - POINTS.CROWD_ELIGIBLE_RECENT_BORROW_HOURS * HOUR_MS);
    const recentBorrow = await tx.borrow.findFirst({
      where: {
        userId: input.userId,
        courtId: court.id,
        OR: [
          { borrowedAt: { gte: since, lte: input.at } },
          { returnedAt: { gte: since, lte: input.at } },
        ],
      },
      select: { id: true },
    });
    const nearby =
      input.position !== null &&
      distanceMeters(input.position, court) <= POINTS.CROWD_ELIGIBLE_DISTANCE_M;
    const eligibility: CrowdEligibility | null = recentBorrow
      ? "RECENT_BORROW"
      : nearby
        ? "NEARBY"
        : null;

    let noPointsReason: string | null = null;
    if (!eligibility) {
      noPointsReason =
        input.position === null
          ? `近 ${POINTS.CROWD_ELIGIBLE_RECENT_BORROW_HOURS} 小時沒有在這裡借還球，也沒有取得定位`
          : `近 ${POINTS.CROWD_ELIGIBLE_RECENT_BORROW_HOURS} 小時沒有在這裡借還球，定位也不在球場 ${POINTS.CROWD_ELIGIBLE_DISTANCE_M} 公尺內`;
    } else {
      const cooldown = await tx.crowdReport.findFirst({
        where: {
          userId: input.userId,
          courtId: court.id,
          pointsAwarded: { gt: 0 },
          createdAt: { gt: new Date(t - POINTS.CROWD_REPORT_COOLDOWN_MIN * MIN_MS), lte: input.at },
        },
        select: { id: true },
      });
      if (cooldown) {
        noPointsReason = `這個球場 ${POINTS.CROWD_REPORT_COOLDOWN_MIN} 分鐘內已經計過點`;
      } else {
        const day = taipeiDayRange(input.at)!;
        const today = await tx.crowdReport.count({
          where: {
            userId: input.userId,
            pointsAwarded: { gt: 0 },
            createdAt: { gte: day.start, lt: day.end },
          },
        });
        if (today >= POINTS.CROWD_REPORT_DAILY_MAX) {
          noPointsReason = `今天已經計點 ${POINTS.CROWD_REPORT_DAILY_MAX} 次了，明天再來`;
        }
      }
    }

    const pointsAwarded = noPointsReason ? 0 : POINTS.CROWD_REPORT;
    const report = await tx.crowdReport.create({
      data: {
        courtId: court.id,
        userId: input.userId,
        level: input.level,
        pointsAwarded,
        eligibilityReason: pointsAwarded > 0 ? eligibility : null,
        createdAt: input.at,
      },
      select: { id: true },
    });
    let points: number;
    if (pointsAwarded > 0) {
      points = (
        await awardPoints(tx, {
          userId: input.userId,
          delta: pointsAwarded,
          type: "CROWD_REPORT",
          note: "人潮回報",
          refId: report.id,
          at: input.at,
        })
      ).points;
    } else {
      points = (
        await tx.user.findUniqueOrThrow({ where: { id: input.userId }, select: { points: true } })
      ).points;
    }
    return {
      ok: true as const,
      pointsAwarded,
      eligibility: pointsAwarded > 0 ? eligibility : null,
      noPointsReason,
      points,
    };
  });
}
