import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ACCOUNT, CREDIT } from "@/config/rules";
import { verifyPassword } from "@/lib/password";
import {
  authenticateUser,
  createSession,
  deleteExpiredSessions,
  deleteSession,
  getSessionUser,
  hashSessionToken,
  registerUser,
} from "@/server/services/auth";
import { clearDatabase, createTestPrisma } from "./helpers";

const prisma = createTestPrisma();
const AT = new Date("2026-12-01T10:00:00+08:00");
const DAY = 24 * 60 * 60 * 1000;
const input = { email: "ming@example.com", password: "password123", nickname: "小明" };

describe("註冊（FR-1.1）", () => {
  beforeEach(() => clearDatabase(prisma));
  afterAll(() => prisma.$disconnect());

  it("成功註冊：密碼以 bcrypt 儲存、信用分數為初始值", async () => {
    const r = await registerUser(prisma, input, AT);
    expect(r.ok).toBe(true);
    const u = await prisma.user.findUniqueOrThrow({ where: { email: input.email } });
    expect(u.passwordHash).not.toBe(input.password);
    expect(u.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(await verifyPassword(input.password, u.passwordHash)).toBe(true);
    expect(u.creditScore).toBe(CREDIT.INITIAL);
    expect(u.role).toBe("MEMBER");
    expect(u.createdAt.toISOString()).toBe(AT.toISOString());
  });

  it("重複 email 顯示錯誤", async () => {
    await registerUser(prisma, input, AT);
    const r = await registerUser(prisma, { ...input, nickname: "另一個" }, AT);
    expect(r).toMatchObject({ ok: false, error: "EMAIL_TAKEN", field: "email" });
  });

  it("重複暱稱顯示錯誤", async () => {
    await registerUser(prisma, input, AT);
    const r = await registerUser(prisma, { ...input, email: "other@example.com" }, AT);
    expect(r).toMatchObject({ ok: false, error: "NICKNAME_TAKEN", field: "nickname" });
  });

  it("同時註冊同一暱稱，失敗者看到暱稱重複（不是 email）", async () => {
    const results = await Promise.all([
      registerUser(prisma, input, AT),
      registerUser(prisma, { ...input, email: "other@example.com" }, AT),
    ]);
    const failed = results.filter((r) => !r.ok);
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ error: "NICKNAME_TAKEN", field: "nickname" });
  });

  it("同時註冊同一 email，只有一個成功", async () => {
    const results = await Promise.all([
      registerUser(prisma, input, AT),
      registerUser(prisma, { ...input, nickname: "同時" }, AT),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await prisma.user.count()).toBe(1);
  });
});

describe("登入與 session（FR-1.2）", () => {
  beforeEach(async () => {
    await clearDatabase(prisma);
    await registerUser(prisma, input, AT);
  });

  it("正確密碼登入成功、錯誤密碼或不存在帳號失敗", async () => {
    expect(await authenticateUser(prisma, input.email, input.password, AT)).toMatchObject({
      ok: true,
      user: { nickname: input.nickname },
    });
    expect(await authenticateUser(prisma, input.email, "wrong-password", AT)).toMatchObject({
      ok: false,
      error: "INVALID",
    });
    expect(await authenticateUser(prisma, "nobody@example.com", input.password, AT)).toMatchObject({
      ok: false,
      error: "INVALID",
    });
  });

  it("登入結果不含密碼雜湊與鎖定欄位", async () => {
    const r = await authenticateUser(prisma, input.email, input.password, AT);
    if (!r.ok) throw new Error("應登入成功");
    expect(Object.keys(r.user).sort()).toEqual(
      ["email", "id", "isNccuVerified", "nickname", "role"].sort(),
    );
  });

  it(`連續錯 ${ACCOUNT.LOGIN_MAX_FAILURES} 次鎖定 ${ACCOUNT.LOGIN_LOCK_MIN} 分鐘，期間密碼正確也拒絕`, async () => {
    for (let i = 1; i < ACCOUNT.LOGIN_MAX_FAILURES; i++) {
      const r = await authenticateUser(prisma, input.email, "wrong-password", AT);
      expect(r).toMatchObject({ ok: false, error: "INVALID" });
    }
    const last = await authenticateUser(prisma, input.email, "wrong-password", AT);
    expect(last).toMatchObject({ ok: false, error: "LOCKED" });

    const stillLocked = new Date(AT.getTime() + (ACCOUNT.LOGIN_LOCK_MIN * 60_000 - 1000));
    expect(await authenticateUser(prisma, input.email, input.password, stillLocked)).toMatchObject({
      ok: false,
      error: "LOCKED",
    });

    const unlocked = new Date(AT.getTime() + ACCOUNT.LOGIN_LOCK_MIN * 60_000);
    expect(await authenticateUser(prisma, input.email, input.password, unlocked)).toMatchObject({
      ok: true,
    });
  });

  it("登入成功後失敗次數歸零", async () => {
    for (let i = 1; i < ACCOUNT.LOGIN_MAX_FAILURES; i++) {
      await authenticateUser(prisma, input.email, "wrong-password", AT);
    }
    expect((await authenticateUser(prisma, input.email, input.password, AT)).ok).toBe(true);
    const r = await authenticateUser(prisma, input.email, "wrong-password", AT);
    expect(r).toMatchObject({ error: "INVALID" });
  });

  it("session 有效 7 天；DB 只存 token 的雜湊", async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: input.email } });
    const { token, expiresAt } = await createSession(prisma, user.id, AT);
    expect(expiresAt.getTime() - AT.getTime()).toBe(ACCOUNT.SESSION_DAYS * DAY);

    const row = await prisma.session.findFirstOrThrow({ where: { userId: user.id } });
    expect(row.id).not.toBe(token);
    expect(row.id).toBe(hashSessionToken(token));

    const justBefore = new Date(expiresAt.getTime() - 1000);
    expect(await getSessionUser(prisma, token, justBefore)).toMatchObject({ id: user.id });
    expect(await getSessionUser(prisma, token, expiresAt)).toBeNull();
    // 過期 session 已被刪除
    expect(await prisma.session.count()).toBe(0);
  });

  it("無效 token 或空 token 視為未登入", async () => {
    expect(await getSessionUser(prisma, undefined, AT)).toBeNull();
    expect(await getSessionUser(prisma, "forged-token", AT)).toBeNull();
  });

  it("登出刪除 session；排程可清除過期 session", async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: input.email } });
    const a = await createSession(prisma, user.id, AT);
    await createSession(prisma, user.id, new Date(AT.getTime() - 10 * DAY));
    await deleteSession(prisma, a.token);
    expect(await getSessionUser(prisma, a.token, AT)).toBeNull();
    expect(await deleteExpiredSessions(prisma, AT)).toBe(1);
    expect(await prisma.session.count()).toBe(0);
  });
});
