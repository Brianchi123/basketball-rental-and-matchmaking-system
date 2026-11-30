import type { Prisma } from "@/generated/prisma/client";

/**
 * 刪除所有資料（依外鍵相依順序）。seed、重設 demo 資料、整合測試共用。
 * 可傳入 transaction client，與後續 seed 放在同一個 transaction。
 */
export async function clearDatabase(db: Prisma.TransactionClient) {
  await db.notification.deleteMany();
  await db.pointTransaction.deleteMany();
  await db.payment.deleteMany();
  await db.coupon.deleteMany();
  await db.damageReport.deleteMany();
  await db.borrow.deleteMany();
  await db.reservation.deleteMany();
  await db.joinRequest.deleteMany();
  await db.groupMember.deleteMany();
  await db.group.deleteMany();
  await db.crowdReport.deleteMany();
  await db.creditEvent.deleteMany();
  await db.ballEvent.deleteMany();
  await db.kioskToken.deleteMany();
  await db.ball.deleteMany();
  await db.court.deleteMany();
  await db.emailVerification.deleteMany();
  await db.session.deleteMany();
  await db.user.deleteMany();
  await db.appSetting.deleteMany();
}
