import { GROUP } from "@/config/rules";
import { publicUserSelect } from "@/server/public-user";
import type { Db } from "@/server/types";

/**
 * 公開揪團列表（訪客可看，FR-7.2 唯讀）。只回傳暱稱與政大標記，不含 email（T-A2）。
 * Phase 6 會加入篩選與加入／退出。
 */
export async function listPublicGroups(db: Db, at: Date) {
  const groups = await db.group.findMany({
    where: {
      status: { in: ["RECRUITING", "FULL"] },
      // 進行中（開打後未滿自動結束時間）與未來的揪團
      startAt: { gt: new Date(at.getTime() - GROUP.AUTO_CLOSE_AFTER_MIN * 60_000) },
    },
    orderBy: { startAt: "asc" },
    select: {
      id: true,
      startAt: true,
      durationMin: true,
      targetPlayers: true,
      level: true,
      note: true,
      wantReserve: true,
      status: true,
      court: { select: { code: true, name: true } },
      organizer: { select: publicUserSelect },
      members: {
        where: { status: { in: ["JOINED", "WAITLISTED"] } },
        orderBy: { joinedAt: "asc" },
        select: { status: true, user: { select: publicUserSelect } },
      },
    },
  });

  return groups.map(({ members, ...g }) => {
    const joined = members.filter((m) => m.status === "JOINED").map((m) => m.user);
    const waitlist = members.filter((m) => m.status === "WAITLISTED").map((m) => m.user);
    return { ...g, members: joined, joinedCount: joined.length, waitlistCount: waitlist.length };
  });
}
