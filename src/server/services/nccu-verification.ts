import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { ACCOUNT, POINTS } from "@/config/rules";
import type { EmailAdapter } from "@/lib/email";
import { getSessionSecret, isDevToolsEnabled } from "@/lib/env";
import { isNccuEmail } from "@/lib/validation/auth";
import { awardPoints } from "@/server/services/points";
import { type Db, type Result, fail, isUniqueViolation } from "@/server/types";

/** 政大信箱驗證（FR-1.3）。 */

const MIN_MS = 60_000;

function hashCode(verificationId: string, code: string): string {
  return createHmac("sha256", getSessionSecret()).update(`${verificationId}:${code}`).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function generateCode(): string {
  return String(randomInt(0, 10 ** ACCOUNT.VERIFY_CODE_LENGTH)).padStart(
    ACCOUNT.VERIFY_CODE_LENGTH,
    "0",
  );
}

export type RequestError =
  "ALREADY_VERIFIED" | "NOT_NCCU_EMAIL" | "EMAIL_TAKEN" | "MAIL_FAILED" | "TOO_SOON";

export async function requestNccuVerification(
  db: Db,
  input: { userId: string; email: string; at: Date; mailer: EmailAdapter },
): Promise<Result<{ email: string; expiresAt: Date }, RequestError>> {
  const email = input.email.trim().toLowerCase();
  if (!isNccuEmail(email)) {
    return fail("NOT_NCCU_EMAIL", `請輸入 @${ACCOUNT.NCCU_EMAIL_DOMAIN} 結尾的政大信箱`, "email");
  }
  const user = await db.user.findUniqueOrThrow({
    where: { id: input.userId },
    select: { isNccuVerified: true },
  });
  if (user.isNccuVerified) return fail("ALREADY_VERIFIED", "你已經完成政大驗證了");

  const taken = await db.user.findFirst({
    where: { nccuEmail: email, id: { not: input.userId } },
    select: { id: true },
  });
  if (taken) return fail("EMAIL_TAKEN", "這個政大信箱已經綁定其他帳號", "email");

  const code = generateCode();
  const expiresAt = new Date(input.at.getTime() + ACCOUNT.VERIFY_CODE_VALID_MIN * MIN_MS);
  const cooldownMs = ACCOUNT.VERIFY_CODE_RESEND_COOLDOWN_SEC * 1000;

  // 冷卻檢查與建立放在同一個 transaction：同時送出兩次也只會寄一封
  const created = await db.$transaction(async (tx) => {
    const last = await tx.emailVerification.findFirst({
      where: { userId: input.userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { createdAt: true },
    });
    const elapsed = last ? input.at.getTime() - last.createdAt.getTime() : Infinity;
    if (elapsed < cooldownMs) return { waitSec: Math.ceil((cooldownMs - elapsed) / 1000) };
    const v = await tx.emailVerification.create({
      data: { userId: input.userId, email, codeHash: "", expiresAt, createdAt: input.at },
    });
    await tx.emailVerification.update({
      where: { id: v.id },
      data: { codeHash: hashCode(v.id, code) },
    });
    return { id: v.id };
  });
  if ("waitSec" in created) return fail("TOO_SOON", `剛寄過了，${created.waitSec} 秒後才能再寄`);

  try {
    await input.mailer.send({
      to: email,
      subject: "【球場籃球】政大信箱驗證碼",
      text: [
        `你的驗證碼是：${code}`,
        "",
        `${ACCOUNT.VERIFY_CODE_VALID_MIN} 分鐘內有效，輸入錯誤 ${ACCOUNT.VERIFY_CODE_MAX_ATTEMPTS} 次需重新申請。`,
        "如果不是你本人操作，請忽略這封信。",
      ].join("\n"),
    });
  } catch (e) {
    // 信沒寄出去：只撤回這組新驗證碼，之前收到的舊驗證碼仍然有效
    await db.emailVerification.deleteMany({ where: { id: created.id } });
    console.error("[email] 驗證信寄送失敗：", e instanceof Error ? e.message : e);
    return fail("MAIL_FAILED", "驗證信寄不出去，請稍後再試");
  }

  // 新驗證碼寄出後，舊的（未使用）一律作廢，確保同一時間只有一組有效
  await db.emailVerification.deleteMany({
    where: { userId: input.userId, consumedAt: null, id: { not: created.id } },
  });
  if (isDevToolsEnabled()) console.info(`[dev] 政大驗證碼 ${email}：${code}`);

  return { ok: true, email, expiresAt };
}

export type VerifyError =
  "NO_PENDING" | "EXPIRED" | "LOCKED" | "WRONG_CODE" | "ALREADY_VERIFIED" | "EMAIL_TAKEN";

export async function verifyNccuCode(
  db: Db,
  input: { userId: string; code: string; at: Date },
): Promise<Result<{ email: string; pointsAwarded: number }, VerifyError>> {
  const max = ACCOUNT.VERIFY_CODE_MAX_ATTEMPTS;
  try {
    return await db.$transaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({
        where: { id: input.userId },
        select: { isNccuVerified: true },
      });
      if (user.isNccuVerified) return fail("ALREADY_VERIFIED", "你已經完成政大驗證了");

      const v = await tx.emailVerification.findFirst({
        where: { userId: input.userId, consumedAt: null },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      if (!v) return fail("NO_PENDING", "請先輸入政大信箱，申請驗證碼");
      if (v.expiresAt.getTime() <= input.at.getTime()) {
        return fail("EXPIRED", "驗證碼過期了，請重新申請");
      }
      if (v.attempts >= max) return fail("LOCKED", "錯誤次數太多，請重新申請驗證碼");

      if (!safeEqual(hashCode(v.id, input.code.trim()), v.codeHash)) {
        const { attempts } = await tx.emailVerification.update({
          where: { id: v.id },
          data: { attempts: { increment: 1 } },
          select: { attempts: true },
        });
        const left = max - attempts;
        return left > 0
          ? fail("WRONG_CODE", `驗證碼不對，還可以再試 ${left} 次`, "code")
          : fail("LOCKED", "錯誤次數太多，請重新申請驗證碼");
      }

      // 只有第一個送出正確驗證碼的請求會成功（連點或重送不會重複給點）
      const { count } = await tx.emailVerification.updateMany({
        where: { id: v.id, consumedAt: null },
        data: { consumedAt: input.at },
      });
      if (count !== 1) return fail("ALREADY_VERIFIED", "你已經完成政大驗證了");
      await tx.user.update({
        where: { id: input.userId },
        data: { isNccuVerified: true, nccuEmail: v.email },
      });
      await awardPoints(tx, {
        userId: input.userId,
        delta: POINTS.NCCU_VERIFIED,
        type: "NCCU_VERIFIED",
        note: "完成政大驗證",
        refId: v.id,
        at: input.at,
      });
      return { ok: true as const, email: v.email, pointsAwarded: POINTS.NCCU_VERIFIED };
    });
  } catch (e) {
    // 同一政大信箱同時被兩個帳號驗證（nccuEmail unique）
    if (isUniqueViolation(e)) return fail("EMAIL_TAKEN", "這個政大信箱已經綁定其他帳號");
    throw e;
  }
}

/** 驗證頁顯示用：是否已驗證、綁定的信箱、目前可輸入的驗證碼。 */
export async function getNccuStatus(db: Db, userId: string, at: Date) {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { isNccuVerified: true, nccuEmail: true },
  });
  const pending = user.isNccuVerified ? null : await getPendingVerification(db, userId, at);
  return { ...user, pending };
}

/** 目前是否有可輸入的驗證碼。 */
export async function getPendingVerification(db: Db, userId: string, at: Date) {
  const v = await db.emailVerification.findFirst({
    where: { userId, consumedAt: null },
    orderBy: { createdAt: "desc" },
    select: { email: true, expiresAt: true, attempts: true },
  });
  if (!v) return null;
  if (v.expiresAt.getTime() <= at.getTime() || v.attempts >= ACCOUNT.VERIFY_CODE_MAX_ATTEMPTS) {
    return null;
  }
  return {
    email: v.email,
    expiresAt: v.expiresAt,
    attemptsLeft: ACCOUNT.VERIFY_CODE_MAX_ATTEMPTS - v.attempts,
  };
}
