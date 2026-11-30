import { NOTIFICATIONS } from "@/config/rules";
import type { EmailAdapter } from "@/lib/email";
import type { Db, Tx } from "@/server/types";

/**
 * 通知（FR-11）。notify() 只寫入 Notification（可在 transaction 內呼叫，rollback 時一起消失）；
 * Email 由排程 sendPendingEmails() 寄出，確保只寄已 commit 的通知（FR-11.2）。
 */
export interface NotifyInput {
  userId: string;
  type: string;
  title: string;
  body: string;
  link?: string;
  at: Date;
}

export async function notify(db: Db | Tx, input: NotifyInput) {
  await db.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      link: input.link,
      createdAt: input.at,
    },
  });
}

/** 通知所有管理者（例如判定遺失）。 */
export async function notifyAdmins(db: Db | Tx, input: Omit<NotifyInput, "userId">) {
  const admins = await db.user.findMany({ where: { role: "ADMIN" }, select: { id: true } });
  for (const a of admins) await notify(db, { ...input, userId: a.id });
}

// ── 通知中心 ─────────────────────────────────────────────────────

export function countUnread(db: Db, userId: string) {
  return db.notification.count({ where: { userId, readAt: null } });
}

/** 最新的通知（通知中心列表）。 */
export function listNotifications(db: Db, userId: string) {
  return db.notification.findMany({
    where: { userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: NOTIFICATIONS.LIST_LIMIT,
    select: {
      id: true,
      type: true,
      title: true,
      body: true,
      link: true,
      readAt: true,
      createdAt: true,
    },
  });
}

/** 標示已讀：只能標自己的通知（id 不是自己的就不會動到）。 */
export async function markRead(db: Db, userId: string, notificationId: string, at: Date) {
  const { count } = await db.notification.updateMany({
    where: { id: notificationId, userId, readAt: null },
    data: { readAt: at },
  });
  return count;
}

export async function markAllRead(db: Db, userId: string, at: Date) {
  const { count } = await db.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: at },
  });
  return count;
}

// ── Email（FR-11.2）─────────────────────────────────────────────

/**
 * 寄出還沒寄的通知 Email（排程每輪呼叫）。
 * 先以條件式更新「認領」再寄，兩輪同時跑也不會重複寄；寄送失敗時清回 null 等下一輪重試。
 * 每輪最多寄 EMAIL_BATCH 封。不以通知時間判斷「太舊不寄」：時間快轉會讓剛產生的通知看起來很舊。
 * （認領後、寄出前 process 當掉的那一封不會重寄：模擬寄信可接受「最多一次」。）
 */
export async function sendPendingEmails(
  db: Db,
  mailer: EmailAdapter,
  at: Date,
  baseUrl: string,
): Promise<number> {
  const pending = await db.notification.findMany({
    where: { emailSentAt: null },
    orderBy: { createdAt: "asc" },
    take: NOTIFICATIONS.EMAIL_BATCH,
    select: {
      id: true,
      title: true,
      body: true,
      link: true,
      user: { select: { email: true, nickname: true } },
    },
  });
  let sent = 0;
  for (const n of pending) {
    const { count } = await db.notification.updateMany({
      where: { id: n.id, emailSentAt: null },
      data: { emailSentAt: at },
    });
    if (count !== 1) continue;
    try {
      await mailer.send({
        to: n.user.email,
        subject: `【球場籃球】${n.title}`,
        text: [
          `${n.user.nickname} 你好：`,
          "",
          n.body,
          ...(n.link ? ["", `查看詳情：${baseUrl}${n.link}`] : []),
          "",
          "（這是系統自動寄出的通知，請勿直接回覆）",
        ].join("\n"),
      });
      sent++;
    } catch (e) {
      console.error("[email] 通知寄送失敗，下一輪重試", n.id, e);
      // 清回未寄；這一步也失敗時只記錄，不中斷其他信件
      await db.notification
        .update({ where: { id: n.id }, data: { emailSentAt: null } })
        .catch((err) => console.error("[email] 無法標記重試", n.id, err));
    }
  }
  return sent;
}
