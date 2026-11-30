import { RESERVATION } from "@/config/rules";
import { formatDateTime, formatTime } from "@/lib/format";
import { getAvailableCount } from "@/server/services/court";
import { canReserveByCredit } from "@/server/services/credit";
import { notify } from "@/server/services/notification";
import { type Db, type Result, type Tx, fail, withConflictRetry } from "@/server/types";

/** 保留球（FR-8）。 */

const MIN_MS = 60_000;
const DAY_MS = 24 * 60 * MIN_MS;

/** 保留時間窗：開打前 15 分鐘 ～ 開打時間（FR-8.2）。 */
export function reserveWindow(startAt: Date) {
  return {
    opensAt: new Date(startAt.getTime() - RESERVATION.OPEN_BEFORE_MIN * MIN_MS),
    closesAt: startAt,
  };
}

export function inReserveWindow(startAt: Date, at: Date): boolean {
  const { opensAt, closesAt } = reserveWindow(startAt);
  return at.getTime() >= opensAt.getTime() && at.getTime() <= closesAt.getTime();
}

/** 保留有效至開打後 15 分鐘。 */
export function reservationExpiresAt(startAt: Date): Date {
  return new Date(startAt.getTime() + RESERVATION.HOLD_AFTER_MIN * MIN_MS);
}

async function notifyMembers(
  tx: Tx,
  groupId: string,
  input: { type: string; title: string; body: string; at: Date },
  skipUserId?: string,
) {
  const members = await tx.groupMember.findMany({
    where: { groupId, status: "JOINED" },
    select: { userId: true },
  });
  for (const m of members) {
    if (m.userId === skipUserId) continue;
    await notify(tx, { ...input, userId: m.userId, link: `/groups/${groupId}` });
  }
}

export type ReserveError =
  | "NOT_FOUND"
  | "NOT_MEMBER"
  | "NOT_FULL"
  | "NOT_OPEN"
  | "CLOSED"
  | "ALREADY"
  | "CREDIT_LOW"
  | "BANNED"
  | "NO_BALL";

/**
 * 在 transaction 內嘗試替揪團保留一顆球（自動與手動共用）。
 * 失敗時回傳原因（含剩餘球數），不寫入任何資料。
 */
async function tryReserveInTx(
  tx: Tx,
  input: { groupId: string; userId: string; at: Date; requireMember: boolean },
): Promise<Result<{ reservationId: string; expiresAt: Date; courtName: string }, ReserveError>> {
  // 先對這個揪團做一次寫入取得寫入鎖：兩人同時按「立即保留」或與排程同時進行時，
  // 後到的 transaction 會等前一個 commit 後才讀資料，不會兩邊都看到「還沒保留」而各建一筆（FR-8.3）
  await tx.$executeRaw`UPDATE "Group" SET "id" = "id" WHERE "id" = ${input.groupId}`;
  const g = await tx.group.findUnique({
    where: { id: input.groupId },
    select: {
      id: true,
      status: true,
      startAt: true,
      courtId: true,
      court: { select: { name: true } },
    },
  });
  if (!g) return fail("NOT_FOUND", "找不到這個揪團");
  if (input.requireMember) {
    const m = await tx.groupMember.findUnique({
      where: { groupId_userId: { groupId: g.id, userId: input.userId } },
      select: { status: true },
    });
    if (m?.status !== "JOINED") return fail("NOT_MEMBER", "只有揪團成員可以保留球");
  }
  if (g.status !== "FULL") return fail("NOT_FULL", "要成團（人數到齊）才能保留球");
  const { opensAt } = reserveWindow(g.startAt);
  if (input.at.getTime() < opensAt.getTime()) {
    return fail(
      "NOT_OPEN",
      `開打前 ${RESERVATION.OPEN_BEFORE_MIN} 分鐘（${formatTime(opensAt)}）才能保留`,
    );
  }
  if (input.at.getTime() > g.startAt.getTime()) return fail("CLOSED", "已經開打，保留時間已過");

  const existing = await tx.reservation.findFirst({
    where: { groupId: g.id, status: { in: ["ACTIVE", "FULFILLED"] } },
    select: { status: true },
  });
  if (existing) {
    return fail(
      "ALREADY",
      existing.status === "ACTIVE" ? "已經替這團保留一顆球了" : "保留的球已經有人領走了",
    );
  }

  const user = await tx.user.findUniqueOrThrow({
    where: { id: input.userId },
    select: { nickname: true, creditScore: true, reserveBannedUntil: true },
  });
  // 手動按的是自己 →「你」；自動保留是替發起人保留 → 顯示發起人暱稱
  const who = input.requireMember ? "你" : `發起人 ${user.nickname} `;
  if (!canReserveByCredit(user.creditScore)) {
    return fail(
      "CREDIT_LOW",
      `${who}的信用分數 ${user.creditScore}，未達 ${RESERVATION.MIN_CREDIT}，不能保留球`,
    );
  }
  if (user.reserveBannedUntil && user.reserveBannedUntil.getTime() > input.at.getTime()) {
    return fail(
      "BANNED",
      `${who}近 ${RESERVATION.NO_SHOW_WINDOW_DAYS} 天保留後未領取 ${RESERVATION.NO_SHOW_LIMIT} 次，${formatDateTime(user.reserveBannedUntil)} 前不能保留`,
    );
  }
  const available = await getAvailableCount(tx, g.courtId, input.at);
  if (available <= 0) return fail("NO_BALL", `${g.court.name} 目前沒有可借的球（剩 0 顆）`);

  const expiresAt = reservationExpiresAt(g.startAt);
  const r = await tx.reservation.create({
    data: {
      groupId: g.id,
      courtId: g.courtId,
      createdById: input.userId,
      createdAt: input.at,
      expiresAt,
      status: "ACTIVE",
    },
    select: { id: true },
  });
  return { ok: true as const, reservationId: r.id, expiresAt, courtName: g.court.name };
}

/** 成員按「立即保留」（FR-8.2）。成功後通知全體成員。 */
export async function reserveManually(
  db: Db,
  input: { groupId: string; userId: string; at: Date },
): Promise<Result<{ expiresAt: Date }, ReserveError>> {
  return withConflictRetry(
    () => reserveManuallyInTx(db, input),
    () => fail("ALREADY", "已經替這團保留一顆球了"),
  );
}

function reserveManuallyInTx(
  db: Db,
  input: { groupId: string; userId: string; at: Date },
): Promise<Result<{ expiresAt: Date }, ReserveError>> {
  return db.$transaction(async (tx) => {
    const r = await tryReserveInTx(tx, { ...input, requireMember: true });
    if (!r.ok) return r;
    await notifyMembers(tx, input.groupId, {
      type: "RESERVATION_CREATED",
      title: "已替團隊保留 1 顆球",
      body: `已保留 1 顆球於 ${r.courtName}，請在 ${formatTime(r.expiresAt)} 前到置物櫃掃碼領取。`,
      at: input.at,
    });
    return { ok: true as const, expiresAt: r.expiresAt };
  });
}

/**
 * 排程：自動保留（FR-8.1）。勾選「希望保留球」的團進入保留時間窗時嘗試一次：
 * - 當下已成團 → 以發起人身分保留，成功或失敗都通知全體成員
 * - 當下未成團 → 不保留（之後成團仍可手動保留）
 * - 排程沒在時間窗內跑到（伺服器暫停、時間快轉跳過）→ 已成團的團通知成員這次沒保留
 * 回傳實際嘗試保留的團數。
 */
export async function runAutoReservations(db: Db, at: Date): Promise<number> {
  const opensBy = new Date(at.getTime() + RESERVATION.OPEN_BEFORE_MIN * MIN_MS);
  const due = await db.group.findMany({
    where: {
      wantReserve: true,
      autoReserveTriedAt: null,
      status: { in: ["RECRUITING", "FULL"] },
      startAt: { lte: opensBy },
    },
    select: { id: true },
  });
  let attempted = 0;
  for (const { id } of due) {
    const tried = await db.$transaction(async (tx) => {
      const { count } = await tx.group.updateMany({
        where: { id, autoReserveTriedAt: null },
        data: { autoReserveTriedAt: at },
      });
      if (count !== 1) return false;
      const g = await tx.group.findUniqueOrThrow({
        where: { id },
        select: {
          status: true,
          startAt: true,
          organizerId: true,
          courtId: true,
          court: { select: { name: true } },
        },
      });
      if (g.status !== "FULL") return false;

      if (g.startAt.getTime() <= at.getTime()) {
        await notifyMembers(tx, id, {
          type: "RESERVATION_FAILED",
          title: "這次沒有自動保留球",
          body: `系統沒在開打前 ${RESERVATION.OPEN_BEFORE_MIN} 分鐘的保留時間內執行到（例如伺服器暫停），這次沒有替你們在 ${g.court.name} 保留球，請直接到置物櫃借球。`,
          at,
        });
        return false;
      }

      const r = await tryReserveInTx(tx, {
        groupId: id,
        userId: g.organizerId,
        at,
        requireMember: false,
      });
      if (r.ok) {
        await notifyMembers(tx, id, {
          type: "RESERVATION_CREATED",
          title: "已替團隊保留 1 顆球",
          body: `已保留 1 顆球於 ${r.courtName}，請在 ${formatTime(r.expiresAt)} 前到置物櫃掃碼領取。`,
          at,
        });
      } else if (r.error === "NO_BALL") {
        await notifyMembers(tx, id, {
          type: "RESERVATION_FAILED",
          title: "自動保留球沒成功",
          body: `${r.message}，看看附近其他球場；有人還球後，成員可以按「立即保留」。`,
          at,
        });
      } else if (r.error !== "ALREADY") {
        const available = await getAvailableCount(tx, g.courtId, at);
        await notifyMembers(tx, id, {
          type: "RESERVATION_FAILED",
          title: "自動保留球沒成功",
          body: `${r.message}。${g.court.name} 目前剩 ${available} 顆可借${available > 0 ? `，可以直接去借，或由信用 ≥ ${RESERVATION.MIN_CREDIT} 的成員按「立即保留」` : ""}。`,
          at,
        });
      }
      return true;
    });
    if (tried) attempted++;
  }
  return attempted;
}

/**
 * 釋出保留（FR-8.5）：揪團人數掉到不足、取消、或保留的人退出。需在 transaction 內呼叫。
 * onlyCreatedBy：只釋出某人建立的保留；skipNotifyUserId：不通知做這個動作的人。
 */
export async function releaseReservationsInTx(
  tx: Tx,
  groupId: string,
  at: Date,
  reason: string,
  opts: { onlyCreatedBy?: string; skipNotifyUserId?: string } = {},
) {
  const active = await tx.reservation.findMany({
    where: {
      groupId,
      status: "ACTIVE",
      ...(opts.onlyCreatedBy ? { createdById: opts.onlyCreatedBy } : {}),
    },
    select: { id: true, court: { select: { name: true } } },
  });
  for (const r of active) {
    await tx.reservation.update({
      where: { id: r.id },
      data: { status: "RELEASED", releaseReason: reason, closedAt: at },
    });
    await notifyMembers(
      tx,
      groupId,
      {
        type: "RESERVATION_RELEASED",
        title: "保留的球已釋出",
        body: `${r.court.name} 替你們保留的球已釋出（${reason}）。`,
        at,
      },
      opts.skipNotifyUserId,
    );
  }
  return active.length;
}

/**
 * 排程：保留過期（開打後 15 分鐘未領取，FR-8.5、8.6）：
 * EXPIRED、通知成員；建立者未領取次數 +1，30 天內累積 3 次 → 14 天不可保留。
 */
export async function expireReservations(db: Db, at: Date): Promise<number> {
  const expired = await db.reservation.findMany({
    where: { status: "ACTIVE", expiresAt: { lte: at } },
    select: { id: true },
  });
  let n = 0;
  for (const { id } of expired) {
    const done = await db.$transaction(async (tx) => {
      const { count } = await tx.reservation.updateMany({
        where: { id, status: "ACTIVE" },
        data: { status: "EXPIRED", releaseReason: "開打後未在時間內領取", closedAt: at },
      });
      if (count !== 1) return false;
      const r = await tx.reservation.findUniqueOrThrow({
        where: { id },
        select: { groupId: true, createdById: true, court: { select: { name: true } } },
      });
      await tx.user.update({
        where: { id: r.createdById },
        data: { reservationNoShowCount: { increment: 1 } },
      });
      const since = new Date(at.getTime() - RESERVATION.NO_SHOW_WINDOW_DAYS * DAY_MS);
      const recent = await tx.reservation.count({
        where: { createdById: r.createdById, status: "EXPIRED", closedAt: { gt: since, lte: at } },
      });
      if (recent >= RESERVATION.NO_SHOW_LIMIT) {
        const until = new Date(at.getTime() + RESERVATION.NO_SHOW_BAN_DAYS * DAY_MS);
        await tx.user.update({ where: { id: r.createdById }, data: { reserveBannedUntil: until } });
        await notify(tx, {
          userId: r.createdById,
          type: "RESERVATION_BANNED",
          title: "暫時不能保留球",
          body: `近 ${RESERVATION.NO_SHOW_WINDOW_DAYS} 天有 ${recent} 次保留後沒來領，${formatDateTime(until)} 前不能替團隊保留球（不扣信用分）。`,
          link: "/me",
          at,
        });
      }
      await notifyMembers(tx, r.groupId, {
        type: "RESERVATION_EXPIRED",
        title: "保留的球已過期",
        body: `${r.court.name} 替你們保留的球超過開打後 ${RESERVATION.HOLD_AFTER_MIN} 分鐘沒人領，已釋出給其他人借。`,
        at,
      });
      return true;
    });
    if (done) n++;
  }
  return n;
}
