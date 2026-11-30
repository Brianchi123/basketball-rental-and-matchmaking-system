import { UNPAID_PAYMENT_STATUSES } from "@/lib/enums";
import { BORROW, COUPON, CREDIT, GROUP } from "@/config/rules";
import { formatTime } from "@/lib/format";
import { deleteExpiredSessions } from "@/server/services/auth";
import { applyCreditChange, levelChangeNote } from "@/server/services/credit";
import { deleteExpiredKioskTokens } from "@/server/services/kiosk";
import { notify, notifyAdmins } from "@/server/services/notification";
import { expireStartedJoinRequests } from "@/server/services/group";
import { expireReservations, runAutoReservations } from "@/server/services/reservation";
import { getWeatherProvider, type WeatherProvider } from "@/lib/weather";
import { runRainAlerts } from "@/server/services/rain";
import type { Db } from "@/server/types";

/**
 * 排程（spec.md §9）：冪等，可重複執行。每一步都以狀態或時間戳記判斷是否已處理過。
 * 觸發：instrumentation 每 30 秒、時間快轉後、管理後台「立即執行排程」、測試直接呼叫。
 */

const MIN_MS = 60_000;
const HOUR_MS = 60 * MIN_MS;
const DAY_MS = 24 * HOUR_MS;

export interface SchedulerResult {
  dueReminders: number;
  overdueMarked: number;
  overdueNotices: number;
  lost: number;
  autoReserved: number;
  reservationsExpired: number;
  joinRequestsExpired: number;
  groupsEnded: number;
  restored: number;
  couponReminders: number;
  rainAlerts: number;
  tokensDeleted: number;
  sessionsDeleted: number;
}

export async function runScheduledTasks(
  db: Db,
  at: Date,
  weather: WeatherProvider = getWeatherProvider(db),
): Promise<SchedulerResult> {
  const result: SchedulerResult = {
    dueReminders: 0,
    overdueMarked: 0,
    overdueNotices: 0,
    lost: 0,
    autoReserved: 0,
    reservationsExpired: 0,
    joinRequestsExpired: 0,
    groupsEnded: 0,
    restored: 0,
    couponReminders: 0,
    rainAlerts: 0,
    tokensDeleted: 0,
    sessionsDeleted: 0,
  };
  const t = at.getTime();

  // 1a. 到期前 15 分鐘提醒
  const reminderFrom = new Date(t + BORROW.DUE_REMINDER_BEFORE_MIN * MIN_MS);
  const dueSoon = await db.borrow.findMany({
    where: { status: "ACTIVE", dueReminderSentAt: null, dueAt: { gt: at, lte: reminderFrom } },
    select: { id: true, userId: true, dueAt: true, court: { select: { name: true } } },
  });
  for (const b of dueSoon) {
    const { count } = await db.borrow.updateMany({
      where: { id: b.id, dueReminderSentAt: null },
      data: { dueReminderSentAt: at },
    });
    if (count !== 1) continue;
    await notify(db, {
      userId: b.userId,
      type: "BORROW_DUE_SOON",
      title: "球快到期了",
      body: `請在 ${formatTime(b.dueAt)} 前還到 ${b.court.name}，逾期會扣信用分數。`,
      link: "/borrow/current",
      at,
    });
    result.dueReminders++;
  }

  // 1b. 逾期標記與通知（逾期當下＋每 30 分鐘一次，最多 3 次；FR-6.1）
  const overdue = await db.borrow.findMany({
    where: { status: "ACTIVE", dueAt: { lte: at } },
    select: {
      id: true,
      userId: true,
      dueAt: true,
      isOverdue: true,
      overdueNotifyCount: true,
      court: { select: { name: true } },
    },
  });
  for (const b of overdue) {
    if (!b.isOverdue) {
      await db.borrow.update({ where: { id: b.id }, data: { isOverdue: true } });
      result.overdueMarked++;
    }
    const nextNoticeAt =
      b.dueAt.getTime() + b.overdueNotifyCount * BORROW.OVERDUE_NOTIFY_INTERVAL_MIN * MIN_MS;
    if (b.overdueNotifyCount < BORROW.OVERDUE_NOTIFY_MAX && t >= nextNoticeAt) {
      const { count } = await db.borrow.updateMany({
        where: { id: b.id, overdueNotifyCount: b.overdueNotifyCount },
        data: { overdueNotifyCount: { increment: 1 } },
      });
      if (count === 1) {
        const lateMin = Math.floor((t - b.dueAt.getTime()) / MIN_MS);
        await notify(db, {
          userId: b.userId,
          type: "BORROW_OVERDUE",
          title: "球已逾期",
          body: `已逾期 ${lateMin} 分鐘，請盡快還到 ${b.court.name}。逾期會持續計費並扣信用分數。`,
          link: "/borrow/current",
          at,
        });
        result.overdueNotices++;
      }
    }
  }

  // 2. 遺失判定：逾期超過 24 小時（FR-6.2）
  const lostBefore = new Date(t - BORROW.LOST_AFTER_OVERDUE_HOURS * HOUR_MS);
  const lostCandidates = await db.borrow.findMany({
    where: { status: "ACTIVE", dueAt: { lte: lostBefore } },
    select: { id: true },
  });
  for (const { id } of lostCandidates) {
    const done = await db.$transaction(async (tx) => {
      const { count } = await tx.borrow.updateMany({
        where: { id, status: "ACTIVE" },
        data: { status: "LOST", isOverdue: true },
      });
      if (count !== 1) return false;
      const b = await tx.borrow.findUniqueOrThrow({
        where: { id },
        select: {
          userId: true,
          ballId: true,
          ball: { select: { code: true, status: true } },
          court: { select: { name: true } },
        },
      });
      await tx.ball.update({ where: { id: b.ballId }, data: { status: "LOST" } });
      await tx.ballEvent.create({
        data: {
          ballId: b.ballId,
          fromStatus: b.ball.status,
          toStatus: "LOST",
          reason: `逾期超過 ${BORROW.LOST_AFTER_OVERDUE_HOURS} 小時，系統判定遺失`,
          createdAt: at,
        },
      });
      const credit = await applyCreditChange(tx, {
        userId: b.userId,
        delta: CREDIT.LOST,
        reason: "LOST",
        note: `逾期超過 ${BORROW.LOST_AFTER_OVERDUE_HOURS} 小時未還，判定遺失`,
        refId: id,
        at,
        notifyLevelChange: false, // 等級變化併入下方的遺失通知
      });
      await tx.payment.create({
        data: {
          userId: b.userId,
          borrowId: id,
          type: "LOST_COMPENSATION",
          amount: BORROW.LOST_COMPENSATION,
          status: "PENDING",
          createdAt: at,
        },
      });
      await notify(tx, {
        userId: b.userId,
        type: "BORROW_LOST",
        title: "球已判定遺失",
        body: `在 ${b.court.name} 借的球逾期超過 ${BORROW.LOST_AFTER_OVERDUE_HOURS} 小時未還，已判定遺失：信用 ${CREDIT.LOST}、需賠償 NT$${BORROW.LOST_COMPENSATION}。${levelChangeNote(credit)}如果球還在手上，請聯絡管理者。`,
        link: "/me",
        at,
      });
      await notifyAdmins(tx, {
        type: "ADMIN_BALL_LOST",
        title: `球 ${b.ball.code} 判定遺失`,
        body: `${b.court.name} 的球逾期超過 ${BORROW.LOST_AFTER_OVERDUE_HOURS} 小時未還。`,
        link: "/admin/balls?status=LOST",
        at,
      });
      return true;
    });
    if (done) result.lost++;
  }

  // 3. 自動保留：勾選「希望保留球」的團進入開打前 15 分鐘（FR-8.1）
  result.autoReserved = await runAutoReservations(db, at);

  // 4. 保留過期：開打後 15 分鐘未領取（FR-8.5、8.6）
  result.reservationsExpired = await expireReservations(db, at);

  // 4b. 已開打的團：未處理的請求加入自動失效（FR-7.10）
  result.joinRequestsExpired = await expireStartedJoinRequests(db, at);

  // 5. 揪團自動結束：開打後 120 分鐘（FR-7.4）
  const endBefore = new Date(t - GROUP.AUTO_CLOSE_AFTER_MIN * MIN_MS);
  const { count: ended } = await db.group.updateMany({
    where: { status: { in: ["RECRUITING", "FULL"] }, startAt: { lte: endBefore } },
    data: { status: "ENDED", endedAt: at },
  });
  result.groupsEnded = ended;

  // 6. 停權自動恢復：停權滿 14 天且無欠款 → 60 分（§4.4）
  const suspendedBefore = new Date(t - CREDIT.SUSPEND_AUTO_RESTORE_DAYS * DAY_MS);
  const restorable = await db.user.findMany({
    where: {
      suspendedAt: { lte: suspendedBefore },
      creditScore: { lt: CREDIT.SUSPEND_BELOW },
      payments: { none: { status: { in: [...UNPAID_PAYMENT_STATUSES] } } },
    },
    select: { id: true },
  });
  for (const u of restorable) {
    const done = await db.$transaction(async (tx) => {
      // 在 transaction 內重新確認（可能剛被管理者解除、或另一輪排程處理過）
      const fresh = await tx.user.findFirst({
        where: {
          id: u.id,
          suspendedAt: { lte: suspendedBefore },
          creditScore: { lt: CREDIT.SUSPEND_BELOW },
          payments: { none: { status: { in: [...UNPAID_PAYMENT_STATUSES] } } },
        },
        select: { creditScore: true },
      });
      if (!fresh) return false;
      await applyCreditChange(tx, {
        userId: u.id,
        delta: CREDIT.AUTO_RESTORE_SCORE - fresh.creditScore,
        reason: "AUTO_RESTORE",
        note: `停權滿 ${CREDIT.SUSPEND_AUTO_RESTORE_DAYS} 天且無欠款，自動恢復`,
        at,
        notifyLevelChange: false,
      });
      await notify(tx, {
        userId: u.id,
        type: "CREDIT_RESTORED",
        title: "停權已解除",
        body: `信用分數恢復為 ${CREDIT.AUTO_RESTORE_SCORE}，可以再借球了。準時還球可以慢慢加回來。`,
        link: "/me",
        at,
      });
      return true;
    });
    if (done) result.restored++;
  }

  // 7. 優惠券到期前 3 天提醒
  const couponSoon = new Date(t + COUPON.EXPIRY_REMINDER_DAYS * DAY_MS);
  const coupons = await db.coupon.findMany({
    where: { usedAt: null, expiryNotifiedAt: null, expiresAt: { gt: at, lte: couponSoon } },
    select: { id: true, userId: true },
  });
  for (const c of coupons) {
    const { count } = await db.coupon.updateMany({
      where: { id: c.id, expiryNotifiedAt: null },
      data: { expiryNotifiedAt: at },
    });
    if (count !== 1) continue;
    await notify(db, {
      userId: c.userId,
      type: "COUPON_EXPIRING",
      title: "優惠券快到期了",
      body: `你有優惠券將在 ${COUPON.EXPIRY_REMINDER_DAYS} 天內到期，借球結帳時記得使用。`,
      link: "/me",
      at,
    });
    result.couponReminders++;
  }

  // 8. 降雨提醒：開打前 3 小時內、降雨機率 ≥ 60%（FR-13.1）
  result.rainAlerts = (await runRainAlerts(db, weather, at)).notified;

  // 9. 清除過期 KioskToken 與 session
  result.tokensDeleted = await deleteExpiredKioskTokens(db, at);
  result.sessionsDeleted = await deleteExpiredSessions(db, at);

  return result;
}

/** 用於後台「立即執行排程」的結果摘要。 */
export function summarizeScheduler(r: SchedulerResult): string {
  const parts = [
    r.dueReminders && `到期提醒 ${r.dueReminders}`,
    r.overdueMarked && `新逾期 ${r.overdueMarked}`,
    r.overdueNotices && `逾期通知 ${r.overdueNotices}`,
    r.lost && `判定遺失 ${r.lost}`,
    r.autoReserved && `自動保留嘗試 ${r.autoReserved}`,
    r.reservationsExpired && `保留過期 ${r.reservationsExpired}`,
    r.groupsEnded && `揪團結束 ${r.groupsEnded}`,
    r.restored && `停權恢復 ${r.restored}`,
    r.couponReminders && `優惠券提醒 ${r.couponReminders}`,
    r.rainAlerts && `降雨提醒 ${r.rainAlerts}`,
  ].filter(Boolean);
  return parts.length ? parts.join("、") : "沒有需要處理的項目";
}
