import {
  GROUP,
  GROUP_LEVEL_LABELS,
  GROUP_LEVELS,
  RESERVATION,
  WEATHER,
  type GroupLevel,
} from "@/config/rules";
import { canReserveByCredit } from "@/server/services/credit";
import { isRainy, notifyRainAlert } from "@/server/services/rain";
import { formatDateTime, taipeiDayRange } from "@/lib/format";
import { notify } from "@/server/services/notification";
import { publicUserSelect } from "@/server/public-user";
import { inReserveWindow, releaseReservationsInTx } from "@/server/services/reservation";
import { type Db, type Result, type Tx, fail, withConflictRetry } from "@/server/types";

/** 揪團（FR-7）。 */

const MIN_MS = 60_000;
const HOUR_MS = 60 * MIN_MS;
const ACTIVE_GROUP = ["RECRUITING", "FULL"];
const ACTIVE_MEMBER = ["JOINED", "WAITLISTED"];

// ── 查詢 ─────────────────────────────────────────────────────────

/** 從網址參數解析列表篩選（日期 YYYY-MM-DD 以台北時間計）。 */
export function parseGroupFilter(
  params: { court?: string | null; level?: string | null; date?: string | null },
  at: Date,
): GroupFilter {
  const level = GROUP_LEVELS.includes(params.level as GroupLevel)
    ? (params.level as GroupLevel)
    : undefined;
  const courtCode = params.court && /^[A-Z]\d{2}$/.test(params.court) ? params.court : undefined;
  const day = params.date ? (taipeiDayRange(at, params.date) ?? undefined) : undefined;
  return { courtCode, level, day };
}

export interface GroupFilter {
  courtCode?: string;
  level?: GroupLevel;
  /** 台北時間某一天 [start, end) */
  day?: { start: Date; end: Date };
}

/**
 * 公開揪團列表（訪客可看，FR-7.2）。只回傳暱稱與政大標記，不含 email（T-A2）。
 * 進行中（開打後未滿自動結束時間）與未來的團，依開打時間排序。
 */
export async function listGroups(db: Db, at: Date, filter: GroupFilter = {}) {
  const liveSince = new Date(at.getTime() - GROUP.AUTO_CLOSE_AFTER_MIN * MIN_MS);
  const groups = await db.group.findMany({
    where: {
      status: { in: ACTIVE_GROUP },
      startAt: {
        gt: liveSince,
        ...(filter.day ? { gte: filter.day.start, lt: filter.day.end } : {}),
      },
      ...(filter.courtCode ? { court: { code: filter.courtCode } } : {}),
      ...(filter.level ? { level: filter.level } : {}),
    },
    orderBy: { startAt: "asc" },
    take: 100,
    select: {
      id: true,
      startAt: true,
      durationMin: true,
      minPlayers: true,
      maxPlayers: true,
      level: true,
      note: true,
      wantReserve: true,
      status: true,
      court: { select: { code: true, name: true } },
      organizer: { select: publicUserSelect },
      members: {
        where: { status: { in: ACTIVE_MEMBER } },
        orderBy: { joinedAt: "asc" },
        select: { status: true, user: { select: publicUserSelect } },
      },
    },
  });

  return groups
    .filter((g) => g.startAt.getTime() + g.durationMin * MIN_MS > at.getTime())
    .map(({ members, ...g }) => {
      const joined = members.filter((m) => m.status === "JOINED").map((m) => m.user);
      const waitlist = members.filter((m) => m.status === "WAITLISTED").map((m) => m.user);
      return {
        ...g,
        members: joined,
        joinedCount: joined.length,
        waitlistCount: waitlist.length,
        /** 額滿（成員數達人數上限，之後的人場邊報隊） */
        isCapped: joined.length >= g.maxPlayers,
        isLive: g.startAt.getTime() <= at.getTime(),
      };
    });
}
export type GroupListItem = Awaited<ReturnType<typeof listGroups>>[number];

/** 揪團詳情（FR-7.3）：成員、場邊報隊順位、檢視者自己的狀態。 */
export async function getGroupDetail(db: Db, groupId: string, viewerId: string | null, at: Date) {
  const g = await db.group.findUnique({
    where: { id: groupId },
    select: {
      id: true,
      startAt: true,
      durationMin: true,
      minPlayers: true,
      maxPlayers: true,
      extraAdded: true,
      level: true,
      note: true,
      wantReserve: true,
      status: true,
      organizerId: true,
      courtId: true,
      rainProbability: true,
      rainCheckedAt: true,
      court: { select: { code: true, name: true } },
      members: {
        where: { status: { in: ACTIVE_MEMBER } },
        orderBy: { joinedAt: "asc" },
        select: { status: true, joinedAt: true, user: { select: publicUserSelect } },
      },
      joinRequests: {
        where: viewerId ? { OR: [{ status: "PENDING" }, { userId: viewerId }] } : { id: "" },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          note: true,
          status: true,
          createdAt: true,
          userId: true,
          user: { select: publicUserSelect },
        },
      },
      reservations: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { status: true, expiresAt: true, releaseReason: true },
      },
    },
  });
  if (!g) return null;
  const joined = g.members.filter((m) => m.status === "JOINED").map((m) => m.user);
  const waitlist = g.members.filter((m) => m.status === "WAITLISTED").map((m) => m.user);
  const mine = viewerId ? g.members.find((m) => m.user.id === viewerId) : undefined;
  const t = at.getTime();
  const start = g.startAt.getTime();
  const active = g.status === "RECRUITING" || g.status === "FULL";
  const isCapped = joined.length >= g.maxPlayers;
  const isOrganizer = viewerId !== null && viewerId === g.organizerId;
  const extraLeft = Math.max(
    0,
    Math.min(GROUP.EXTRA_MAX - g.extraAdded, GROUP.MAX_PLAYERS - g.maxPlayers),
  );
  const myRequest = viewerId ? g.joinRequests.find((r) => r.userId === viewerId) : undefined;
  // 「立即保留」：時間窗內、已成團、自己是成員、還沒有有效保留時才出現；
  // 信用或禁保留不符時按鈕停用並說明原因（FR-8.2，避免按了才被拒絕）
  const reserveSlot =
    g.status === "FULL" &&
    mine?.status === "JOINED" &&
    inReserveWindow(g.startAt, at) &&
    !["ACTIVE", "FULFILLED"].includes(g.reservations[0]?.status ?? "");
  let reserveBlockedReason: string | null = null;
  if (reserveSlot && viewerId) {
    const me = await db.user.findUniqueOrThrow({
      where: { id: viewerId },
      select: { creditScore: true, reserveBannedUntil: true },
    });
    if (!canReserveByCredit(me.creditScore)) {
      reserveBlockedReason = `你的信用分數 ${me.creditScore}，未達 ${RESERVATION.MIN_CREDIT}，請信用 ≥ ${RESERVATION.MIN_CREDIT} 的成員按保留。`;
    } else if (me.reserveBannedUntil && me.reserveBannedUntil.getTime() > t) {
      reserveBlockedReason = `你近期保留後沒來領，${formatDateTime(me.reserveBannedUntil)} 前不能保留，請其他成員按保留。`;
    }
  }
  return {
    id: g.id,
    startAt: g.startAt,
    durationMin: g.durationMin,
    minPlayers: g.minPlayers,
    maxPlayers: g.maxPlayers,
    /** 額滿：成員數達人數上限 */
    isCapped,
    /** 還能多收幾人（FR-7.9、7.10 合併計算，且不超過 GROUP.MAX_PLAYERS） */
    extraLeft,
    level: g.level as GroupLevel,
    note: g.note,
    wantReserve: g.wantReserve,
    status: g.status,
    court: g.court,
    organizer: joined.find((u) => u.id === g.organizerId) ?? null,
    members: joined,
    waitlist,
    reservation: g.reservations[0] ?? null,
    viewer: {
      id: viewerId,
      isOrganizer,
      memberStatus: (mine?.status ?? null) as "JOINED" | "WAITLISTED" | null,
      waitlistPosition:
        mine?.status === "WAITLISTED" ? waitlist.findIndex((u) => u.id === viewerId) + 1 : null,
    },
    started: start <= t,
    /** 現在退出會被記為臨時退出 */
    lateWithdrawNow: start > t && start - t <= GROUP.LATE_WITHDRAW_HOURS * HOUR_MS,
    canJoin: active && start > t,
    /** 降雨提示（FR-13.1）：開打前 3 小時內查到的降雨機率 ≥ 門檻才有值 */
    rainProbability:
      active &&
      start > t &&
      isRainy(g.rainProbability) &&
      start - t <= WEATHER.RAIN_CHECK_BEFORE_HOURS * HOUR_MS &&
      g.rainCheckedAt !== null &&
      g.rainCheckedAt.getTime() >= start - WEATHER.RAIN_CHECK_BEFORE_HOURS * HOUR_MS &&
      g.rainCheckedAt.getTime() <= t
        ? g.rainProbability
        : null,
    /** 發起人現在可以按「多收 1 人」（FR-7.9） */
    canAddExtra:
      isOrganizer &&
      active &&
      start > t &&
      g.extraAdded < GROUP.EXTRA_MAX &&
      g.maxPlayers < GROUP.MAX_PLAYERS,
    /** 檢視者自己的請求加入（FR-7.10）；附言只給本人與發起人看 */
    myJoinRequest: myRequest ? { status: myRequest.status, note: myRequest.note } : null,
    /** 場邊報隊者現在可以送出請求加入 */
    canRequestJoin:
      mine?.status === "WAITLISTED" && !myRequest && active && start > t && extraLeft > 0,
    /** 發起人看到的待處理請求 */
    pendingJoinRequests: isOrganizer
      ? g.joinRequests
          .filter((r) => r.status === "PENDING")
          .map((r) => ({ id: r.id, note: r.note, createdAt: r.createdAt, user: r.user }))
      : [],
    /** 額滿時推薦的其他揪團（FR-7.8） */
    recommendations:
      isCapped && active && start > t
        ? await recommendGroups(db, { id: g.id, courtId: g.courtId, startAt: g.startAt }, at)
        : [],
    waitlistFull: waitlist.length >= GROUP.WAITLIST_MAX,
    /** 現在在保留時間窗內（開打前 15 分鐘～開打） */
    reserveOpen: inReserveWindow(g.startAt, at),
    /** 「立即保留」按鈕要顯示（FR-8.2） */
    showReserveButton: reserveSlot,
    /** 檢視者現在可以按「立即保留」 */
    canReserveNow: reserveSlot && reserveBlockedReason === null,
    /** 按鈕停用的原因（信用不足、禁保留期間） */
    reserveBlockedReason,
  };
}
export type GroupDetail = NonNullable<Awaited<ReturnType<typeof getGroupDetail>>>;

/**
 * 額滿時推薦其他揪團（FR-7.8）：招募中或已成團未額滿、尚未開打、開始時間相差 2 小時內；
 * 依開始時間差排序，同時間差時同球場優先，最多 3 個。
 */
export async function recommendGroups(
  db: Db,
  base: { id: string; courtId: string; startAt: Date },
  at: Date,
) {
  const range = GROUP.RECOMMEND_WINDOW_HOURS * HOUR_MS;
  const from = Math.max(at.getTime() + 1, base.startAt.getTime() - range);
  const candidates = await db.group.findMany({
    where: {
      id: { not: base.id },
      status: { in: ACTIVE_GROUP },
      startAt: { gte: new Date(from), lte: new Date(base.startAt.getTime() + range) },
    },
    select: {
      id: true,
      startAt: true,
      durationMin: true,
      minPlayers: true,
      maxPlayers: true,
      level: true,
      status: true,
      courtId: true,
      court: { select: { code: true, name: true } },
      _count: { select: { members: { where: { status: "JOINED" } } } },
    },
  });
  return candidates
    .filter((c) => c._count.members < c.maxPlayers)
    .map(({ _count, courtId, ...c }) => ({
      ...c,
      level: c.level as GroupLevel,
      joinedCount: _count.members,
      diff: Math.abs(c.startAt.getTime() - base.startAt.getTime()),
      sameCourt: courtId === base.courtId,
    }))
    .sort((a, b) => a.diff - b.diff || Number(b.sameCourt) - Number(a.sameCourt))
    .slice(0, GROUP.RECOMMEND_MAX)
    .map(({ diff: _diff, ...c }) => c);
}

// ── 共用 ─────────────────────────────────────────────────────────

function label(g: { court: { name: string }; startAt: Date }) {
  return `${g.court.name} ${formatDateTime(g.startAt)}`;
}

/** 使用者在這段時間是否已參加（含場邊報隊）其他進行中的揪團（FR-7.5）。 */
async function findOverlap(
  tx: Tx,
  userId: string,
  startAt: Date,
  durationMin: number,
  excludeGroupId?: string,
) {
  const end = new Date(startAt.getTime() + durationMin * MIN_MS);
  const candidates = await tx.groupMember.findMany({
    where: {
      userId,
      status: { in: ACTIVE_MEMBER },
      group: {
        status: { in: ACTIVE_GROUP },
        startAt: { lt: end },
        ...(excludeGroupId ? { id: { not: excludeGroupId } } : {}),
      },
    },
    select: {
      group: { select: { startAt: true, durationMin: true, court: { select: { name: true } } } },
    },
  });
  return candidates
    .map((c) => c.group)
    .find((g) => g.startAt.getTime() + g.durationMin * MIN_MS > startAt.getTime());
}

/** 依目前 JOINED 人數與成團人數更新 RECRUITING／FULL；第一次成團時通知全體。 */
async function syncGroupStatus(tx: Tx, groupId: string, at: Date) {
  const g = await tx.group.findUniqueOrThrow({
    where: { id: groupId },
    select: {
      status: true,
      minPlayers: true,
      startAt: true,
      fullNotifiedAt: true,
      court: { select: { name: true } },
    },
  });
  if (g.status !== "RECRUITING" && g.status !== "FULL") return;
  const joined = await tx.groupMember.findMany({
    where: { groupId, status: "JOINED" },
    select: { userId: true },
  });
  const next = joined.length >= g.minPlayers ? "FULL" : "RECRUITING";
  if (next === g.status) return;
  const firstFull = next === "FULL" && !g.fullNotifiedAt;
  await tx.group.update({
    where: { id: groupId },
    data: { status: next, ...(firstFull ? { fullNotifiedAt: at } : {}) },
  });
  // 只在第一次成團時通知；之後有人退出又補滿不再重複
  if (firstFull) {
    for (const m of joined) {
      await notify(tx, {
        userId: m.userId,
        type: "GROUP_FULL",
        title: "揪團成團了！",
        body: `${label(g)} 到成團人數了，準備開打！`,
        link: `/groups/${groupId}`,
        at,
      });
    }
  }
}

/** 有空位時（成員退出、多收 1 人）：場邊報隊第一順位自動遞補並通知（FR-7.6）。回傳遞補者 id。 */
async function promoteFromWaitlist(tx: Tx, groupId: string, at: Date): Promise<string | null> {
  const g = await tx.group.findUniqueOrThrow({
    where: { id: groupId },
    select: { maxPlayers: true, startAt: true, court: { select: { name: true } } },
  });
  const joined = await tx.groupMember.count({ where: { groupId, status: "JOINED" } });
  if (joined >= g.maxPlayers) return null;
  const first = await tx.groupMember.findFirst({
    where: { groupId, status: "WAITLISTED" },
    orderBy: { joinedAt: "asc" },
    select: { id: true, userId: true },
  });
  if (!first) return null;
  await tx.groupMember.update({
    where: { id: first.id },
    data: { status: "JOINED", joinedAt: at },
  });
  // 已經遞補上場，未處理的請求加入就不需要了
  await expireJoinRequestsInTx(tx, groupId, at, first.userId);
  await notify(tx, {
    userId: first.userId,
    type: "GROUP_PROMOTED",
    title: "輪到你上場了",
    body: `${label(g)} 有空位了，你已從場邊報隊遞補為正式成員。`,
    link: `/groups/${groupId}`,
    at,
  });
  return first.userId;
}

// ── 發起 ─────────────────────────────────────────────────────────

export interface CreateGroupInput {
  courtCode: string;
  startAt: Date;
  durationMin: number;
  /** 成團人數 */
  minPlayers: number;
  /** 人數上限 */
  maxPlayers: number;
  level: GroupLevel;
  note: string;
  wantReserve: boolean;
}

export type CreateError = "COURT_NOT_FOUND" | "PAST" | "TOO_FAR" | "OVERLAP" | "PLAYERS";

export async function createGroup(
  db: Db,
  input: CreateGroupInput & { userId: string; at: Date },
): Promise<Result<{ groupId: string }, CreateError>> {
  const t = input.at.getTime();
  if (input.minPlayers < GROUP.MIN_PLAYERS || input.minPlayers > GROUP.MAX_PLAYERS) {
    return fail(
      "PLAYERS",
      `成團人數要在 ${GROUP.MIN_PLAYERS}～${GROUP.MAX_PLAYERS} 人之間`,
      "minPlayers",
    );
  }
  if (input.maxPlayers > GROUP.MAX_PLAYERS) {
    return fail("PLAYERS", `人數上限最多 ${GROUP.MAX_PLAYERS} 人`, "maxPlayers");
  }
  if (input.maxPlayers < input.minPlayers) {
    return fail("PLAYERS", "人數上限不能少於成團人數", "maxPlayers");
  }
  if (input.startAt.getTime() <= t) return fail("PAST", "開始時間要在現在之後", "startAt");
  if (input.startAt.getTime() > t + GROUP.MAX_DAYS_AHEAD * 24 * HOUR_MS) {
    return fail("TOO_FAR", `最遠只能揪 ${GROUP.MAX_DAYS_AHEAD} 天後的團`, "startAt");
  }
  return withConflictRetry(
    () => createInTx(db, input),
    () => fail("OVERLAP", "剛剛已經送出過了，請到揪團列表確認"),
  );
}

function createInTx(
  db: Db,
  input: CreateGroupInput & { userId: string; at: Date },
): Promise<Result<{ groupId: string }, CreateError>> {
  return db.$transaction(async (tx) => {
    const court = await tx.court.findUnique({
      where: { code: input.courtCode },
      select: { id: true },
    });
    if (!court) return fail("COURT_NOT_FOUND", "請選擇球場", "courtCode");
    const clash = await findOverlap(tx, input.userId, input.startAt, input.durationMin);
    if (clash) {
      return fail(
        "OVERLAP",
        `這個時段你已經參加了 ${clash.court.name} ${formatDateTime(clash.startAt)} 的團`,
        "startAt",
      );
    }
    const group = await tx.group.create({
      data: {
        organizerId: input.userId,
        courtId: court.id,
        startAt: input.startAt,
        durationMin: input.durationMin,
        minPlayers: input.minPlayers,
        maxPlayers: input.maxPlayers,
        level: input.level,
        note: input.note,
        wantReserve: input.wantReserve,
        status: "RECRUITING",
        createdAt: input.at,
      },
      select: { id: true },
    });
    await tx.groupMember.create({
      data: { groupId: group.id, userId: input.userId, status: "JOINED", joinedAt: input.at },
    });
    return { ok: true as const, groupId: group.id };
  });
}

// ── 加入／場邊報隊 ───────────────────────────────────────────────────

export type JoinError =
  "NOT_FOUND" | "CLOSED" | "STARTED" | "ALREADY" | "OVERLAP" | "WAITLIST_FULL";

/** 加入揪團；額滿（達人數上限）則場邊報隊（FR-7.5、7.6）。 */
export async function joinGroup(
  db: Db,
  input: { groupId: string; userId: string; at: Date },
): Promise<Result<{ status: "JOINED" | "WAITLISTED"; position?: number }, JoinError>> {
  return withConflictRetry(
    () => joinInTx(db, input),
    () => fail("ALREADY", "你已經在這個揪團裡了"),
  );
}

function joinInTx(
  db: Db,
  input: { groupId: string; userId: string; at: Date },
): Promise<Result<{ status: "JOINED" | "WAITLISTED"; position?: number }, JoinError>> {
  return db.$transaction(async (tx) => {
    const g = await tx.group.findUnique({
      where: { id: input.groupId },
      select: {
        id: true,
        status: true,
        startAt: true,
        durationMin: true,
        maxPlayers: true,
        organizerId: true,
        rainNotifiedAt: true,
        rainProbability: true,
        court: { select: { name: true } },
      },
    });
    if (!g) return fail("NOT_FOUND", "找不到這個揪團");
    if (g.status !== "RECRUITING" && g.status !== "FULL")
      return fail("CLOSED", "這個揪團已經取消或結束了");
    if (g.startAt.getTime() <= input.at.getTime()) return fail("STARTED", "已經開打了，不能再加入");

    const existing = await tx.groupMember.findUnique({
      where: { groupId_userId: { groupId: g.id, userId: input.userId } },
      select: { id: true, status: true },
    });
    if (existing && existing.status !== "LEFT") return fail("ALREADY", "你已經在這個揪團裡了");

    const clash = await findOverlap(tx, input.userId, g.startAt, g.durationMin, g.id);
    if (clash) {
      return fail(
        "OVERLAP",
        `這個時段你已經參加了 ${clash.court.name} ${formatDateTime(clash.startAt)} 的團`,
      );
    }

    const joined = await tx.groupMember.count({ where: { groupId: g.id, status: "JOINED" } });
    let status: "JOINED" | "WAITLISTED" = "JOINED";
    if (joined >= g.maxPlayers) {
      const waiting = await tx.groupMember.count({
        where: { groupId: g.id, status: "WAITLISTED" },
      });
      if (waiting >= GROUP.WAITLIST_MAX)
        return fail("WAITLIST_FULL", `場邊報隊已滿（最多 ${GROUP.WAITLIST_MAX} 人）`);
      status = "WAITLISTED";
    }

    // 退出後再加入沿用同一筆（每人每團一筆）
    if (existing) {
      await tx.groupMember.update({
        where: { id: existing.id },
        // isLateWithdraw 保留（臨時退出的紀錄不因再加入而消失）
        data: { status, joinedAt: input.at, leftAt: null },
      });
    } else {
      await tx.groupMember.create({
        data: { groupId: g.id, userId: input.userId, status, joinedAt: input.at },
      });
    }
    // 降雨提醒已經發過：晚報名（加入或場邊報隊）的人也要收到（FR-13.1 通知已報名者）
    if (g.rainNotifiedAt && isRainy(g.rainProbability)) {
      await notifyRainAlert(tx, {
        userId: input.userId,
        groupId: g.id,
        courtName: g.court.name,
        startAt: g.startAt,
        probability: g.rainProbability!,
        at: input.at,
      });
    }

    if (status === "JOINED") {
      const me = await tx.user.findUniqueOrThrow({
        where: { id: input.userId },
        select: { nickname: true },
      });
      if (g.organizerId !== input.userId) {
        await notify(tx, {
          userId: g.organizerId,
          type: "GROUP_MEMBER_JOINED",
          title: "有人加入你的揪團",
          body: `${me.nickname} 加入了 ${label(g)}（${joined + 1}/${g.maxPlayers}）`,
          link: `/groups/${g.id}`,
          at: input.at,
        });
      }
      await syncGroupStatus(tx, g.id, input.at);
      return { ok: true as const, status };
    }
    const position = await tx.groupMember.count({ where: { groupId: g.id, status: "WAITLISTED" } });
    return { ok: true as const, status, position };
  });
}

// ── 退出 ─────────────────────────────────────────────────────────

export type LeaveError = "NOT_FOUND" | "NOT_MEMBER" | "STARTED" | "CLOSED";

/**
 * 退出揪團或退出場邊報隊（FR-7.5–7.7）：
 * - 開打前 2 小時內退出（正式成員）→ 臨時退出次數 +1（不扣信用分）
 * - 正式成員退出 → 場邊報隊第一順位遞補
 * - 發起人退出 → 最早加入的成員接任；沒有其他成員 → 取消
 */
export async function leaveGroup(
  db: Db,
  input: { groupId: string; userId: string; at: Date },
): Promise<
  Result<
    {
      lateWithdraw: boolean;
      promotedUserId: string | null;
      newOrganizerId: string | null;
      cancelled: boolean;
    },
    LeaveError
  >
> {
  return withConflictRetry(
    () => leaveInTx(db, input),
    () => fail("NOT_MEMBER", "你不在這個揪團裡"),
  );
}

function leaveInTx(db: Db, input: { groupId: string; userId: string; at: Date }) {
  return db.$transaction(async (tx) => {
    const g = await tx.group.findUnique({
      where: { id: input.groupId },
      select: {
        id: true,
        status: true,
        startAt: true,
        organizerId: true,
        court: { select: { name: true } },
      },
    });
    if (!g) return fail("NOT_FOUND", "找不到這個揪團");
    const member = await tx.groupMember.findUnique({
      where: { groupId_userId: { groupId: g.id, userId: input.userId } },
      select: { id: true, status: true },
    });
    if (g.status !== "RECRUITING" && g.status !== "FULL") {
      return fail("CLOSED", "這個揪團已經取消或結束了");
    }
    if (!member || member.status === "LEFT") return fail("NOT_MEMBER", "你不在這個揪團裡");
    const t = input.at.getTime();
    const start = g.startAt.getTime();
    const wasJoined = member.status === "JOINED";
    // 報隊者可隨時退出；正式成員只能在開打前退出
    if (wasJoined && start <= t) return fail("STARTED", "已經開打了，不能退出");

    const lateWithdraw = wasJoined && start - t <= GROUP.LATE_WITHDRAW_HOURS * HOUR_MS;
    await tx.groupMember.update({
      where: { id: member.id },
      data: { status: "LEFT", leftAt: input.at, isLateWithdraw: lateWithdraw },
    });
    if (lateWithdraw) {
      await tx.user.update({
        where: { id: input.userId },
        data: { lateWithdrawCount: { increment: 1 } },
      });
    }
    if (!wasJoined) {
      await expireJoinRequestsInTx(tx, g.id, input.at, input.userId);
      return {
        ok: true as const,
        lateWithdraw: false,
        promotedUserId: null,
        newOrganizerId: null,
        cancelled: false,
      };
    }

    const promotedUserId = await promoteFromWaitlist(tx, g.id, input.at);
    let newOrganizerId: string | null = null;
    let cancelled = false;

    if (g.organizerId === input.userId) {
      const next = await tx.groupMember.findFirst({
        where: { groupId: g.id, status: "JOINED" },
        orderBy: { joinedAt: "asc" },
        select: { userId: true },
      });
      if (next) {
        newOrganizerId = next.userId;
        await tx.group.update({ where: { id: g.id }, data: { organizerId: next.userId } });
        await notify(tx, {
          userId: next.userId,
          type: "GROUP_ORGANIZER_CHANGED",
          title: "你成為揪團的發起人",
          body: `原發起人退出了 ${label(g)}，由你接任發起人。`,
          link: `/groups/${g.id}`,
          at: input.at,
        });
      } else {
        cancelled = true;
        await cancelInTx(tx, g.id, input.at, "發起人退出且沒有其他成員");
      }
    } else {
      const me = await tx.user.findUniqueOrThrow({
        where: { id: input.userId },
        select: { nickname: true },
      });
      await notify(tx, {
        userId: g.organizerId,
        type: "GROUP_MEMBER_LEFT",
        title: "有人退出你的揪團",
        body: `${me.nickname} 退出了 ${label(g)}${promotedUserId ? "，已由場邊報隊遞補" : ""}。`,
        link: `/groups/${g.id}`,
        at: input.at,
      });
    }
    if (!cancelled) {
      await syncGroupStatus(tx, g.id, input.at);
      // 人數掉到不足（回到招募中）→ 釋出保留球（FR-8.5）
      const after = await tx.group.findUniqueOrThrow({
        where: { id: g.id },
        select: { status: true },
      });
      if (after.status !== "FULL") {
        await releaseReservationsInTx(tx, g.id, input.at, "成員退出，人數不足");
      } else {
        // 有人遞補、人數仍滿，但退出的人是保留的建立者：釋出，避免過期時記到已不在團裡的人身上
        await releaseReservationsInTx(
          tx,
          g.id,
          input.at,
          "保留的人退出了揪團，其他成員可以再按「立即保留」",
          { onlyCreatedBy: input.userId },
        );
      }
    }
    return { ok: true as const, lateWithdraw, promotedUserId, newOrganizerId, cancelled };
  });
}

// ── 發起人：多收 1 人 ────────────────────────────────────────────

export type ExtraError = "NOT_FOUND" | "NOT_ORGANIZER" | "CLOSED" | "STARTED" | "LIMIT";

/**
 * 發起人把人數上限 +1（FR-7.9）。每團發起後最多多收 GROUP.EXTRA_MAX 人（與「讓他加入」合併計算），
 * 上限不超過 GROUP.MAX_PLAYERS；有人場邊報隊時第一順位立即遞補。
 */
export async function addExtraSlot(
  db: Db,
  input: { groupId: string; userId: string; at: Date },
): Promise<Result<{ maxPlayers: number; promotedUserId: string | null }, ExtraError>> {
  return withConflictRetry(
    () => addExtraInTx(db, input),
    () => fail("LIMIT", "請重新整理後再試"),
  );
}

function addExtraInTx(
  db: Db,
  input: { groupId: string; userId: string; at: Date },
): Promise<Result<{ maxPlayers: number; promotedUserId: string | null }, ExtraError>> {
  return db.$transaction(async (tx) => {
    const g = await tx.group.findUnique({
      where: { id: input.groupId },
      select: {
        organizerId: true,
        status: true,
        startAt: true,
        maxPlayers: true,
        extraAdded: true,
      },
    });
    if (!g) return fail("NOT_FOUND", "找不到這個揪團");
    if (g.organizerId !== input.userId) return fail("NOT_ORGANIZER", "只有發起人可以多收人");
    if (g.status !== "RECRUITING" && g.status !== "FULL")
      return fail("CLOSED", "這個揪團已經取消或結束了");
    if (g.startAt.getTime() <= input.at.getTime())
      return fail("STARTED", "已經開打了，不能再調整人數");
    if (g.extraAdded >= GROUP.EXTRA_MAX) {
      return fail("LIMIT", `每團發起後最多多收 ${GROUP.EXTRA_MAX} 人，已經用完了`);
    }
    if (g.maxPlayers >= GROUP.MAX_PLAYERS) {
      return fail("LIMIT", `人數上限最多 ${GROUP.MAX_PLAYERS} 人`);
    }
    // 條件式更新：同時按兩次也不會超過額度
    const { count } = await tx.group.updateMany({
      where: {
        id: input.groupId,
        extraAdded: g.extraAdded,
        maxPlayers: g.maxPlayers,
      },
      data: { maxPlayers: { increment: 1 }, extraAdded: { increment: 1 } },
    });
    if (count !== 1) return fail("LIMIT", "請重新整理後再試");
    const promotedUserId = await promoteFromWaitlist(tx, input.groupId, input.at);
    await syncGroupStatus(tx, input.groupId, input.at);
    await closeRequestsIfNoQuota(tx, input.groupId, input.at);
    return { ok: true as const, maxPlayers: g.maxPlayers + 1, promotedUserId };
  });
}

// ── 請求加入（FR-7.10）────────────────────────────────────────────

/** 讓未處理的請求失效（取消、開打、遞補、退出報隊時）。userId 省略時處理整團。 */
async function expireJoinRequestsInTx(tx: Tx, groupId: string, at: Date, userId?: string) {
  await tx.joinRequest.updateMany({
    where: { groupId, status: "PENDING", ...(userId ? { userId } : {}) },
    data: { status: "EXPIRED", decidedAt: at },
  });
}

/**
 * 多收額度（GROUP.EXTRA_MAX）用完或上限已達 GROUP.MAX_PLAYERS 時，其餘待處理的請求不可能再被接受：
 * 讓它們失效並通知請求者（仍在場邊報隊）。
 */
async function closeRequestsIfNoQuota(tx: Tx, groupId: string, at: Date) {
  const g = await tx.group.findUniqueOrThrow({
    where: { id: groupId },
    select: {
      maxPlayers: true,
      extraAdded: true,
      startAt: true,
      court: { select: { name: true } },
    },
  });
  if (g.extraAdded < GROUP.EXTRA_MAX && g.maxPlayers < GROUP.MAX_PLAYERS) return;
  const pending = await tx.joinRequest.findMany({
    where: { groupId, status: "PENDING" },
    select: { id: true, userId: true },
  });
  for (const r of pending) {
    await tx.joinRequest.update({
      where: { id: r.id },
      data: { status: "EXPIRED", decidedAt: at },
    });
    await notify(tx, {
      userId: r.userId,
      type: "JOIN_REQUEST_EXPIRED",
      title: "請求加入已失效",
      body: `${label(g)} 已經不能再多收人了，你的請求失效；你仍在場邊報隊，有空位會自動遞補。`,
      link: `/groups/${groupId}`,
      at,
    });
  }
}

/** 排程：已開打的團，未處理的請求自動失效。 */
export async function expireStartedJoinRequests(db: Db, at: Date): Promise<number> {
  const { count } = await db.joinRequest.updateMany({
    where: { status: "PENDING", group: { startAt: { lte: at } } },
    data: { status: "EXPIRED", decidedAt: at },
  });
  return count;
}

export type JoinRequestError =
  "NOT_FOUND" | "NOT_WAITLISTED" | "CLOSED" | "STARTED" | "ALREADY" | "LIMIT";

/** 場邊報隊者請求加入（附一句話）。每人每團一次；多收額度用完時不能請求。 */
export async function requestJoin(
  db: Db,
  input: { groupId: string; userId: string; note: string; at: Date },
): Promise<Result<object, JoinRequestError>> {
  const note = input.note.trim().slice(0, GROUP.JOIN_REQUEST_NOTE_MAX);
  return withConflictRetry(
    () =>
      db.$transaction(async (tx) => {
        const g = await tx.group.findUnique({
          where: { id: input.groupId },
          select: {
            id: true,
            status: true,
            startAt: true,
            organizerId: true,
            maxPlayers: true,
            extraAdded: true,
            court: { select: { name: true } },
          },
        });
        if (!g) return fail("NOT_FOUND", "找不到這個揪團");
        if (g.status !== "RECRUITING" && g.status !== "FULL")
          return fail("CLOSED", "這個揪團已經取消或結束了");
        if (g.startAt.getTime() <= input.at.getTime())
          return fail("STARTED", "已經開打了，不能再請求加入");
        const member = await tx.groupMember.findUnique({
          where: { groupId_userId: { groupId: g.id, userId: input.userId } },
          select: { status: true },
        });
        if (member?.status !== "WAITLISTED")
          return fail("NOT_WAITLISTED", "要先場邊報隊才能請求加入");
        const existing = await tx.joinRequest.findUnique({
          where: { groupId_userId: { groupId: g.id, userId: input.userId } },
          select: { id: true },
        });
        if (existing) return fail("ALREADY", "每個團只能請求一次");
        if (g.extraAdded >= GROUP.EXTRA_MAX || g.maxPlayers >= GROUP.MAX_PLAYERS)
          return fail("LIMIT", "這團已經不能再多收人了");

        await tx.joinRequest.create({
          data: {
            groupId: g.id,
            userId: input.userId,
            note,
            status: "PENDING",
            createdAt: input.at,
          },
        });
        const me = await tx.user.findUniqueOrThrow({
          where: { id: input.userId },
          select: { nickname: true },
        });
        await notify(tx, {
          userId: g.organizerId,
          type: "JOIN_REQUEST",
          title: "有人請求加入你的揪團",
          body: `${me.nickname} 想加入 ${label(g)}${note ? `：「${note}」` : ""}。可以到揪團頁「讓他加入」或婉拒。`,
          link: `/groups/${g.id}#requests`,
          at: input.at,
        });
        return { ok: true as const };
      }),
    () => fail("ALREADY", "每個團只能請求一次"),
  );
}

export type RespondError =
  "NOT_FOUND" | "NOT_ORGANIZER" | "CLOSED" | "STARTED" | "HANDLED" | "LIMIT";

/**
 * 發起人回覆請求加入：
 * - 讓他加入 → 人數上限 +1（計入多收額度），請求者直接成為成員（不論報隊順位）
 * - 婉拒 → 維持場邊報隊
 * 兩種都通知請求者。
 */
export async function respondJoinRequest(
  db: Db,
  input: { requestId: string; userId: string; accept: boolean; at: Date },
): Promise<Result<{ accepted: boolean }, RespondError>> {
  return withConflictRetry(
    () =>
      db.$transaction(async (tx) => {
        const req = await tx.joinRequest.findUnique({
          where: { id: input.requestId },
          select: {
            id: true,
            status: true,
            userId: true,
            group: {
              select: {
                id: true,
                status: true,
                startAt: true,
                organizerId: true,
                maxPlayers: true,
                extraAdded: true,
                court: { select: { name: true } },
              },
            },
          },
        });
        if (!req) return fail("NOT_FOUND", "找不到這筆請求");
        const g = req.group;
        if (g.organizerId !== input.userId) return fail("NOT_ORGANIZER", "只有發起人可以回覆");
        if (req.status !== "PENDING") return fail("HANDLED", "這筆請求已經處理過了");
        if (g.status !== "RECRUITING" && g.status !== "FULL")
          return fail("CLOSED", "這個揪團已經取消或結束了");
        if (g.startAt.getTime() <= input.at.getTime()) return fail("STARTED", "已經開打了");
        const member = await tx.groupMember.findUnique({
          where: { groupId_userId: { groupId: g.id, userId: req.userId } },
          select: { id: true, status: true },
        });
        if (member?.status !== "WAITLISTED") {
          // 對方已遞補或退出報隊：請求失效
          await expireJoinRequestsInTx(tx, g.id, input.at, req.userId);
          return fail("HANDLED", "對方已經不在場邊報隊了");
        }

        if (!input.accept) {
          await tx.joinRequest.update({
            where: { id: req.id },
            data: { status: "DECLINED", decidedAt: input.at },
          });
          await notify(tx, {
            userId: req.userId,
            type: "JOIN_REQUEST_DECLINED",
            title: "發起人婉拒了請求",
            body: `${label(g)} 的發起人這次婉拒了你的請求，你仍在場邊報隊，有空位會自動遞補。`,
            link: `/groups/${g.id}`,
            at: input.at,
          });
          return { ok: true as const, accepted: false };
        }

        if (g.extraAdded >= GROUP.EXTRA_MAX || g.maxPlayers >= GROUP.MAX_PLAYERS) {
          await closeRequestsIfNoQuota(tx, g.id, input.at);
          return fail(
            "LIMIT",
            g.extraAdded >= GROUP.EXTRA_MAX
              ? `每團發起後最多多收 ${GROUP.EXTRA_MAX} 人，已經用完了`
              : `人數上限最多 ${GROUP.MAX_PLAYERS} 人`,
          );
        }
        const { count } = await tx.group.updateMany({
          where: { id: g.id, extraAdded: g.extraAdded, maxPlayers: g.maxPlayers },
          data: { maxPlayers: { increment: 1 }, extraAdded: { increment: 1 } },
        });
        if (count !== 1) return fail("LIMIT", "請重新整理後再試");
        await tx.groupMember.update({
          where: { id: member.id },
          data: { status: "JOINED", joinedAt: input.at },
        });
        await tx.joinRequest.update({
          where: { id: req.id },
          data: { status: "ACCEPTED", decidedAt: input.at },
        });
        await syncGroupStatus(tx, g.id, input.at);
        await closeRequestsIfNoQuota(tx, g.id, input.at);
        await notify(tx, {
          userId: req.userId,
          type: "JOIN_REQUEST_ACCEPTED",
          title: "發起人讓你加入了",
          body: `${label(g)} 的發起人多收了你，你已經是正式成員，到時候球場見！`,
          link: `/groups/${g.id}`,
          at: input.at,
        });
        return { ok: true as const, accepted: true };
      }),
    () => fail("HANDLED", "請重新整理後再試"),
  );
}

// ── 發起人：取消、編輯備註 ───────────────────────────────────────

async function cancelInTx(tx: Tx, groupId: string, at: Date, reason: string) {
  const g = await tx.group.findUniqueOrThrow({
    where: { id: groupId },
    select: { organizerId: true, startAt: true, court: { select: { name: true } } },
  });
  await tx.group.update({ where: { id: groupId }, data: { status: "CANCELLED", cancelledAt: at } });
  await expireJoinRequestsInTx(tx, groupId, at);
  const members = await tx.groupMember.findMany({
    where: { groupId, status: { in: ACTIVE_MEMBER } },
    select: { userId: true },
  });
  for (const m of members) {
    if (m.userId === g.organizerId) continue;
    await notify(tx, {
      userId: m.userId,
      type: "GROUP_CANCELLED",
      title: "揪團取消了",
      body: `${label(g)} 已取消（${reason}）。`,
      link: `/groups/${groupId}`,
      at,
    });
  }
  await releaseReservationsInTx(tx, groupId, at, "揪團取消", { skipNotifyUserId: g.organizerId });
}

export type OrganizerError = "NOT_FOUND" | "NOT_ORGANIZER" | "CLOSED" | "STARTED";

export async function cancelGroup(
  db: Db,
  input: { groupId: string; userId: string; at: Date },
): Promise<Result<object, OrganizerError>> {
  return db.$transaction(async (tx) => {
    const g = await tx.group.findUnique({
      where: { id: input.groupId },
      select: { organizerId: true, status: true },
    });
    if (!g) return fail("NOT_FOUND", "找不到這個揪團");
    if (g.organizerId !== input.userId) return fail("NOT_ORGANIZER", "只有發起人可以取消揪團");
    if (g.status !== "RECRUITING" && g.status !== "FULL")
      return fail("CLOSED", "這個揪團已經取消或結束了");
    await cancelInTx(tx, input.groupId, input.at, "發起人取消");
    return { ok: true as const };
  });
}

export async function updateGroupNote(
  db: Db,
  input: { groupId: string; userId: string; note: string; at: Date },
): Promise<Result<object, OrganizerError>> {
  const g = await db.group.findUnique({
    where: { id: input.groupId },
    select: { organizerId: true, status: true, startAt: true },
  });
  if (!g) return fail("NOT_FOUND", "找不到這個揪團");
  if (g.organizerId !== input.userId) return fail("NOT_ORGANIZER", "只有發起人可以編輯備註");
  if (g.status !== "RECRUITING" && g.status !== "FULL")
    return fail("CLOSED", "這個揪團已經取消或結束了");
  if (g.startAt.getTime() <= input.at.getTime()) return fail("STARTED", "已經開打了，不能再改備註");
  await db.group.update({ where: { id: input.groupId }, data: { note: input.note } });
  return { ok: true as const };
}

export function levelLabel(level: string) {
  return GROUP_LEVEL_LABELS[level as GroupLevel] ?? level;
}
