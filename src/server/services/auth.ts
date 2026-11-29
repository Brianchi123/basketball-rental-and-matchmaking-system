import { createHmac, randomBytes } from "node:crypto";
import { ACCOUNT, CREDIT } from "@/config/rules";
import { getSessionSecret } from "@/lib/env";
import { hashPassword, verifyPassword } from "@/lib/password";
import type { RegisterInput } from "@/lib/validation/auth";
import { type Db, type Result, fail, isUniqueViolation } from "@/server/types";

const DAY_MS = 24 * 60 * 60 * 1000;

/** session 使用者（伺服器端用，含 email；不可直接回傳到公開頁面）。 */
export const sessionUserSelect = {
  id: true,
  email: true,
  nickname: true,
  role: true,
  isNccuVerified: true,
} as const;
export type SessionUser = {
  id: string;
  email: string;
  nickname: string;
  role: string;
  isNccuVerified: boolean;
};

// ── 註冊／登入 ───────────────────────────────────────────────────

export async function registerUser(
  db: Db,
  input: RegisterInput,
  at: Date,
): Promise<Result<{ user: SessionUser }, "EMAIL_TAKEN" | "NICKNAME_TAKEN">> {
  const [emailUser, nickUser] = await Promise.all([
    db.user.findUnique({ where: { email: input.email }, select: { id: true } }),
    db.user.findUnique({ where: { nickname: input.nickname }, select: { id: true } }),
  ]);
  if (emailUser) return fail("EMAIL_TAKEN", "這個 email 已經註冊過了，直接登入吧", "email");
  if (nickUser) return fail("NICKNAME_TAKEN", "這個暱稱有人用了，換一個試試", "nickname");

  try {
    const user = await db.user.create({
      data: {
        email: input.email,
        nickname: input.nickname,
        passwordHash: await hashPassword(input.password),
        creditScore: CREDIT.INITIAL,
        createdAt: at,
      },
      select: sessionUserSelect,
    });
    return { ok: true, user };
  } catch (e) {
    // 兩人同時註冊同一 email／暱稱：重新查詢是哪個欄位撞到
    if (!isUniqueViolation(e)) throw e;
    const emailTaken = await db.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });
    return emailTaken
      ? fail("EMAIL_TAKEN", "這個 email 已經註冊過了，直接登入吧", "email")
      : fail("NICKNAME_TAKEN", "這個暱稱有人用了，換一個試試", "nickname");
  }
}

// 帳號不存在時仍跑一次 bcrypt，避免從回應時間判斷帳號是否存在。
const DUMMY_HASH = "$2b$10$zJG4roXKP0GoxRnkyEgAUOOS6k/IjOE3WFfUK6gzo6YDCAQhHkxeu";

export type LoginError = "INVALID" | "LOCKED";

/**
 * 驗證帳密。連續失敗 ACCOUNT.LOGIN_MAX_FAILURES 次鎖定 ACCOUNT.LOGIN_LOCK_MIN 分鐘；
 * 鎖定期間即使密碼正確也拒絕，成功登入後失敗次數歸零。
 */
export async function authenticateUser(
  db: Db,
  email: string,
  password: string,
  at: Date,
): Promise<Result<{ user: SessionUser }, LoginError>> {
  const user = await db.user.findUnique({
    where: { email },
    select: { ...sessionUserSelect, passwordHash: true, loginLockedUntil: true },
  });
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  const invalid = fail("INVALID", "email 或密碼不對，再檢查一下");
  if (!user) return invalid;

  if (user.loginLockedUntil && user.loginLockedUntil.getTime() > at.getTime()) {
    return lockedResult(user.loginLockedUntil, at);
  }
  if (!ok) {
    const { failedLoginCount } = await db.user.update({
      where: { id: user.id },
      data: { failedLoginCount: { increment: 1 } },
      select: { failedLoginCount: true },
    });
    if (failedLoginCount >= ACCOUNT.LOGIN_MAX_FAILURES) {
      const until = new Date(at.getTime() + ACCOUNT.LOGIN_LOCK_MIN * 60_000);
      await db.user.update({
        where: { id: user.id },
        data: { failedLoginCount: 0, loginLockedUntil: until },
      });
      return lockedResult(until, at);
    }
    return invalid;
  }

  await db.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, loginLockedUntil: null },
  });
  const { id, email: e, nickname, role, isNccuVerified } = user;
  return { ok: true, user: { id, email: e, nickname, role, isNccuVerified } };
}

function lockedResult(until: Date, at: Date) {
  const minutes = Math.max(1, Math.ceil((until.getTime() - at.getTime()) / 60_000));
  return fail("LOCKED" as const, `密碼錯太多次，帳號先鎖 ${minutes} 分鐘，稍後再試`);
}

// ── Session ──────────────────────────────────────────────────────

/** DB 只存 token 的 HMAC，資料庫外洩也無法直接拿來登入。 */
export function hashSessionToken(token: string): string {
  return createHmac("sha256", getSessionSecret()).update(token).digest("base64url");
}

export async function createSession(db: Db, userId: string, at: Date) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(at.getTime() + ACCOUNT.SESSION_DAYS * DAY_MS);
  await db.session.create({
    data: { id: hashSessionToken(token), userId, expiresAt, createdAt: at },
  });
  return { token, expiresAt };
}

export async function getSessionUser(
  db: Db,
  token: string | undefined,
  at: Date,
): Promise<SessionUser | null> {
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { id: hashSessionToken(token) },
    select: { id: true, expiresAt: true, user: { select: sessionUserSelect } },
  });
  if (!session) return null;
  if (session.expiresAt.getTime() <= at.getTime()) {
    await db.session.deleteMany({ where: { id: session.id } });
    return null;
  }
  return session.user;
}

export async function deleteSession(db: Db, token: string | undefined) {
  if (!token) return;
  await db.session.deleteMany({ where: { id: hashSessionToken(token) } });
}

/** 排程清除過期 session。 */
export async function deleteExpiredSessions(db: Db, at: Date) {
  const { count } = await db.session.deleteMany({ where: { expiresAt: { lte: at } } });
  return count;
}
