import type { Db, Tx } from "@/server/types";

/**
 * 站內通知（FR-11）。目前只寫入 Notification；通知中心介面與 Email 於 Phase 8 加入，
 * 屆時在這裡一併呼叫 EmailAdapter，呼叫端不必修改。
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
