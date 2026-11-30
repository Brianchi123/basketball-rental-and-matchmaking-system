import { BADGES, type BadgeKey } from "@/config/rules";
import type { Db } from "@/server/types";

/**
 * 徽章（FR-13.2）：由既有紀錄即時計算，不另存資料表（紀錄本身就是唯一依據，不會不同步）。
 * - 初次借球：任何一筆借用
 * - 準時達人：準時還球的信用事件（ON_TIME）次數
 * - 人潮情報員：有拿到點數的人潮回報次數（使用者決定：避免連續回報洗次數；每天最多 3 次給點）
 * - 揪團王：目前由自己擔任發起人、曾經成團且沒有取消的揪團數
 *   （發起人退出由他人接任時，徽章進度跟著團走，算在接任者身上）
 */
export async function getBadges(db: Db, userId: string) {
  const [borrows, onTime, reports, organized] = await Promise.all([
    db.borrow.count({ where: { userId } }),
    db.creditEvent.count({ where: { userId, reason: "ON_TIME" } }),
    db.crowdReport.count({ where: { userId, pointsAwarded: { gt: 0 } } }),
    db.group.count({
      where: { organizerId: userId, fullNotifiedAt: { not: null }, status: { not: "CANCELLED" } },
    }),
  ]);
  const progress: Record<BadgeKey, number> = {
    FIRST_BORROW: borrows,
    ON_TIME_10: onTime,
    CROWD_REPORTER_10: reports,
    ORGANIZER_5: organized,
  };
  return (Object.keys(BADGES) as BadgeKey[]).map((key) => {
    const b = BADGES[key];
    return {
      key,
      label: b.label,
      hint: b.hint,
      goal: b.goal,
      progress: Math.min(progress[key], b.goal),
      earned: progress[key] >= b.goal,
    };
  });
}
export type Badge = Awaited<ReturnType<typeof getBadges>>[number];
