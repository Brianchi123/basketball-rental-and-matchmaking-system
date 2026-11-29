import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ACCOUNT, POINTS } from "@/config/rules";
import { MemoryEmailAdapter } from "@/lib/email/memory";
import {
  getPendingVerification,
  requestNccuVerification,
  verifyNccuCode,
} from "@/server/services/nccu-verification";
import { clearDatabase, createTestPrisma, createTestUser } from "./helpers";

const prisma = createTestPrisma();
const AT = new Date("2026-12-01T10:00:00+08:00");
const MIN = 60_000;
const NCCU = "108306001@nccu.edu.tw";

function codeFrom(mailer: MemoryEmailAdapter): string {
  const m = mailer.last()?.text.match(/\d{6}/);
  if (!m) throw new Error("信件中找不到驗證碼");
  return m[0];
}
const wrongCode = (code: string) =>
  String((Number(code) + 1) % 10 ** ACCOUNT.VERIFY_CODE_LENGTH).padStart(6, "0");

describe("政大驗證（FR-1.3、T-A1）", () => {
  let mailer: MemoryEmailAdapter;
  let userId: string;

  beforeEach(async () => {
    await clearDatabase(prisma);
    mailer = new MemoryEmailAdapter();
    userId = (await createTestUser(prisma, AT)).id;
  });
  afterAll(() => prisma.$disconnect());

  const request = (email = NCCU, at = AT, uid = userId) =>
    requestNccuVerification(prisma, { userId: uid, email, at, mailer });

  it("非 @nccu.edu.tw 網域被拒，不寄信", async () => {
    const r = await request("someone@gmail.com");
    expect(r).toMatchObject({ ok: false, error: "NOT_NCCU_EMAIL" });
    expect(mailer.sent).toHaveLength(0);
  });

  it("寄出 6 位數驗證碼到政大信箱；DB 不存明碼", async () => {
    const r = await request(" 108306001@NCCU.edu.tw ");
    expect(r).toMatchObject({ ok: true, email: NCCU });
    expect(mailer.last()?.to).toBe(NCCU);
    const code = codeFrom(mailer);
    const row = await prisma.emailVerification.findFirstOrThrow({ where: { userId } });
    expect(row.codeHash).not.toContain(code);
    expect(row.expiresAt.getTime() - AT.getTime()).toBe(ACCOUNT.VERIFY_CODE_VALID_MIN * MIN);
  });

  it("輸入正確 → isNccuVerified、綁定信箱、+20 點並寫入點數紀錄", async () => {
    await request();
    const r = await verifyNccuCode(prisma, {
      userId,
      code: codeFrom(mailer),
      at: new Date(AT.getTime() + MIN),
    });
    expect(r).toMatchObject({ ok: true, pointsAwarded: POINTS.NCCU_VERIFIED });

    const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(u).toMatchObject({
      isNccuVerified: true,
      nccuEmail: NCCU,
      points: POINTS.NCCU_VERIFIED,
    });
    const tx = await prisma.pointTransaction.findMany({ where: { userId } });
    expect(tx).toEqual([
      expect.objectContaining({ type: "NCCU_VERIFIED", delta: POINTS.NCCU_VERIFIED }),
    ]);

    // 驗證碼不能重複使用，也不會重複給點
    const again = await verifyNccuCode(prisma, { userId, code: codeFrom(mailer), at: AT });
    expect(again).toMatchObject({ ok: false, error: "ALREADY_VERIFIED" });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).points).toBe(
      POINTS.NCCU_VERIFIED,
    );
  });

  it(`錯誤 ${ACCOUNT.VERIFY_CODE_MAX_ATTEMPTS} 次鎖定，之後輸入正確也失敗，需重新申請`, async () => {
    await request();
    const code = codeFrom(mailer);
    for (let i = 1; i < ACCOUNT.VERIFY_CODE_MAX_ATTEMPTS; i++) {
      const r = await verifyNccuCode(prisma, { userId, code: wrongCode(code), at: AT });
      expect(r).toMatchObject({ ok: false, error: "WRONG_CODE" });
    }
    const fifth = await verifyNccuCode(prisma, { userId, code: wrongCode(code), at: AT });
    expect(fifth).toMatchObject({ ok: false, error: "LOCKED" });

    const correct = await verifyNccuCode(prisma, { userId, code, at: AT });
    expect(correct).toMatchObject({ ok: false, error: "LOCKED" });
    expect(await getPendingVerification(prisma, userId, AT)).toBeNull();

    // 重新申請後可用新驗證碼完成（冷卻時間過後）
    const later = new Date(AT.getTime() + ACCOUNT.VERIFY_CODE_RESEND_COOLDOWN_SEC * 1000);
    await request(NCCU, later);
    const r = await verifyNccuCode(prisma, { userId, code: codeFrom(mailer), at: later });
    expect(r.ok).toBe(true);
  });

  it("過期失效", async () => {
    await request();
    const expired = new Date(AT.getTime() + ACCOUNT.VERIFY_CODE_VALID_MIN * MIN);
    const r = await verifyNccuCode(prisma, { userId, code: codeFrom(mailer), at: expired });
    expect(r).toMatchObject({ ok: false, error: "EXPIRED" });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).isNccuVerified).toBe(
      false,
    );
  });

  it("重新申請後，舊驗證碼失效", async () => {
    await request();
    const oldCode = codeFrom(mailer);
    await request(NCCU, new Date(AT.getTime() + MIN));
    const newCode = codeFrom(mailer);
    if (oldCode !== newCode) {
      const r = await verifyNccuCode(prisma, {
        userId,
        code: oldCode,
        at: new Date(AT.getTime() + 2 * MIN),
      });
      expect(r.ok).toBe(false);
    }
    const ok = await verifyNccuCode(prisma, {
      userId,
      code: newCode,
      at: new Date(AT.getTime() + 2 * MIN),
    });
    expect(ok.ok).toBe(true);
  });

  it("同一政大信箱只能綁定一個帳號", async () => {
    await createTestUser(prisma, AT, { isNccuVerified: true, nccuEmail: NCCU });
    const r = await request();
    expect(r).toMatchObject({ ok: false, error: "EMAIL_TAKEN" });
  });

  it("兩個帳號同時申請同一信箱，只有先驗證的成功", async () => {
    const other = (await createTestUser(prisma, AT)).id;
    await request(NCCU, AT, userId);
    const codeA = codeFrom(mailer);
    await request(NCCU, AT, other);
    const codeB = codeFrom(mailer);

    expect((await verifyNccuCode(prisma, { userId, code: codeA, at: AT })).ok).toBe(true);
    const r = await verifyNccuCode(prisma, { userId: other, code: codeB, at: AT });
    expect(r).toMatchObject({ ok: false, error: "EMAIL_TAKEN" });
  });

  it("已驗證者不能再申請", async () => {
    const verified = await createTestUser(prisma, AT, {
      isNccuVerified: true,
      nccuEmail: "x@nccu.edu.tw",
    });
    const r = await request("y@nccu.edu.tw", AT, verified.id);
    expect(r).toMatchObject({ ok: false, error: "ALREADY_VERIFIED" });
  });

  it("寄信失敗 → 回報錯誤且不留下無法收到的驗證碼", async () => {
    const broken = { send: async () => Promise.reject(new Error("ECONNREFUSED")) };
    const r = await requestNccuVerification(prisma, {
      userId,
      email: NCCU,
      at: AT,
      mailer: broken,
    });
    expect(r).toMatchObject({ ok: false, error: "MAIL_FAILED" });
    expect(await getPendingVerification(prisma, userId, AT)).toBeNull();
  });

  it("同時送出兩次正確驗證碼，只給一次點數", async () => {
    await request();
    const code = codeFrom(mailer);
    const results = await Promise.allSettled([
      verifyNccuCode(prisma, { userId, code, at: AT }),
      verifyNccuCode(prisma, { userId, code, at: AT }),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled" && r.value.ok);
    expect(ok).toHaveLength(1);
    const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(u.points).toBe(POINTS.NCCU_VERIFIED);
    expect(await prisma.pointTransaction.count({ where: { userId } })).toBe(1);
  });

  it("冷卻時間內不能重寄驗證碼", async () => {
    await request();
    const soon = new Date(AT.getTime() + 10_000);
    expect(await request(NCCU, soon)).toMatchObject({ ok: false, error: "TOO_SOON" });
    expect(mailer.sent).toHaveLength(1);
    const later = new Date(AT.getTime() + ACCOUNT.VERIFY_CODE_RESEND_COOLDOWN_SEC * 1000);
    expect((await request(NCCU, later)).ok).toBe(true);
  });

  it("重寄失敗時，之前收到的驗證碼仍可使用", async () => {
    await request();
    const oldCode = codeFrom(mailer);
    const later = new Date(AT.getTime() + ACCOUNT.VERIFY_CODE_RESEND_COOLDOWN_SEC * 1000);
    const broken = { send: async () => Promise.reject(new Error("SMTP down")) };
    const r = await requestNccuVerification(prisma, {
      userId,
      email: NCCU,
      at: later,
      mailer: broken,
    });
    expect(r).toMatchObject({ ok: false, error: "MAIL_FAILED" });
    expect((await verifyNccuCode(prisma, { userId, code: oldCode, at: later })).ok).toBe(true);
  });

  it("同時送出兩次申請只寄一封", async () => {
    const results = await Promise.all([request(), request()]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(mailer.sent).toHaveLength(1);
  });
});
