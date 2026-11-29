import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { ACCOUNT } from "@/config/rules";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { shouldUseSecureCookies } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { safeNextPath } from "@/lib/safe-redirect";
import {
  type SessionUser,
  createSession,
  deleteSession,
  getSessionUser,
} from "@/server/services/auth";

export const SESSION_COOKIE = "session";

/** 目前登入的使用者（同一次 render 只查一次 DB）；未登入回傳 null。 */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  await ensureClockSynced();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return getSessionUser(prisma, token, now());
});

/** 需要登入：未登入導向 /login?next=<目前路徑>。 */
export async function requireUser(nextPath: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(safeNextPath(nextPath))}`);
  return user;
}

export function isAdmin(user: SessionUser | null): boolean {
  return user?.role === "ADMIN";
}

/**
 * 管理者頁面／Server Action 用。layout 在用戶端換頁時不一定重新執行，
 * 所以每個 admin page 與 action 都要自己呼叫，不能只靠 admin/layout.tsx。
 */
export async function requireAdmin(nextPath: string): Promise<SessionUser> {
  const user = await requireUser(nextPath);
  if (!isAdmin(user)) redirect("/admin");
  return user;
}

/** 登入並設定 HttpOnly session cookie（Server Action／Route Handler 內呼叫）。 */
export async function startSession(userId: string) {
  await ensureClockSynced();
  const { token } = await createSession(prisma, userId, now());
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookies(),
    path: "/",
    // 用秒數而非絕對時間：瀏覽器時鐘與時間快轉無關
    maxAge: ACCOUNT.SESSION_DAYS * 24 * 60 * 60,
  });
}

export async function endSession() {
  const store = await cookies();
  await deleteSession(prisma, store.get(SESSION_COOKIE)?.value);
  store.delete(SESSION_COOKIE);
}
