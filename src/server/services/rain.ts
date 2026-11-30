import { WEATHER } from "@/config/rules";
import { formatDateTime } from "@/lib/format";
import type { WeatherProvider } from "@/lib/weather";
import { notify } from "@/server/services/notification";
import type { Db, Tx } from "@/server/types";

/**
 * 降雨提醒（FR-13.1）：開打前 3 小時內的揪團，每輪排程更新降雨機率；
 * 達 60% 時通知已報名者（成員＋場邊報隊）一次，揪團頁同時顯示提示。
 */

const HOUR_MS = 60 * 60 * 1000;

export function isRainy(probability: number | null | undefined): boolean {
  return probability != null && probability >= WEATHER.RAIN_PROBABILITY_THRESHOLD;
}

/** 降雨提醒通知內容（排程與晚報名的人共用）。 */
export function notifyRainAlert(
  tx: Tx,
  input: {
    userId: string;
    groupId: string;
    courtName: string;
    startAt: Date;
    probability: number;
    at: Date;
  },
) {
  return notify(tx, {
    userId: input.userId,
    type: "RAIN_ALERT",
    title: "開打時可能會下雨",
    body: `${input.courtName} ${formatDateTime(input.startAt)} 的降雨機率 ${input.probability}%。出門前看一下天氣，要改期可以和團友在揪團頁討論。`,
    link: `/groups/${input.groupId}`,
    at: input.at,
  });
}

export async function runRainAlerts(
  db: Db,
  weather: WeatherProvider,
  at: Date,
): Promise<{ checked: number; notified: number }> {
  const until = new Date(at.getTime() + WEATHER.RAIN_CHECK_BEFORE_HOURS * HOUR_MS);
  const groups = await db.group.findMany({
    where: { status: { in: ["RECRUITING", "FULL"] }, startAt: { gt: at, lte: until } },
    select: { id: true, startAt: true },
  });
  let notified = 0;
  for (const g of groups) {
    const probability = await weather.rainProbability(g.startAt);
    // 取不到（例如氣象署暫時失敗）時保留上一次的結果，不覆蓋成「沒有資料」
    if (probability === null) continue;
    await db.group.update({
      where: { id: g.id },
      data: { rainProbability: probability, rainCheckedAt: at },
    });
    if (!isRainy(probability)) continue;
    const sent = await db.$transaction(async (tx) => {
      const { count } = await tx.group.updateMany({
        where: { id: g.id, rainNotifiedAt: null },
        data: { rainNotifiedAt: at },
      });
      if (count !== 1) return false;
      const group = await tx.group.findUniqueOrThrow({
        where: { id: g.id },
        select: {
          startAt: true,
          court: { select: { name: true } },
          members: {
            where: { status: { in: ["JOINED", "WAITLISTED"] } },
            select: { userId: true },
          },
        },
      });
      for (const m of group.members) {
        await notifyRainAlert(tx, {
          userId: m.userId,
          groupId: g.id,
          courtName: group.court.name,
          startAt: group.startAt,
          probability,
          at,
        });
      }
      return true;
    });
    if (sent) notified++;
  }
  return { checked: groups.length, notified };
}
