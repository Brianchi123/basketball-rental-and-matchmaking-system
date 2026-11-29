import { describe, expect, it } from "vitest";
import { CREDIT } from "@/config/rules";
import { safeNextPath } from "@/lib/safe-redirect";
import { isNccuEmail, loginSchema, registerSchema, verifyCodeSchema } from "@/lib/validation/auth";
import { creditLevel } from "@/server/services/credit";

describe("註冊驗證（FR-1.1）", () => {
  const ok = { email: "  Someone@Example.com ", password: "12345678", nickname: " 小明 " };

  it("email 轉小寫並去空白、暱稱去空白", () => {
    const r = registerSchema.parse(ok);
    expect(r.email).toBe("someone@example.com");
    expect(r.nickname).toBe("小明");
  });

  it("密碼至少 8 碼", () => {
    const r = registerSchema.safeParse({ ...ok, password: "1234567" });
    expect(r.success).toBe(false);
  });

  it("暱稱 2–20 字（中文以字數計）", () => {
    expect(registerSchema.safeParse({ ...ok, nickname: "明" }).success).toBe(false);
    expect(registerSchema.safeParse({ ...ok, nickname: "籃".repeat(20) }).success).toBe(true);
    expect(registerSchema.safeParse({ ...ok, nickname: "籃".repeat(21) }).success).toBe(false);
  });

  it("email 格式錯誤被拒", () => {
    expect(loginSchema.safeParse({ email: "not-an-email", password: "x" }).success).toBe(false);
  });
});

describe("政大信箱判斷（T-A1 前置）", () => {
  it.each([
    ["108306001@nccu.edu.tw", true],
    ["Someone@NCCU.EDU.TW", true],
    ["someone@gmail.com", false],
    ["someone@mail.nccu.edu.tw", false],
    ["someone@nccu.edu.tw.evil.com", false],
    ["nccu.edu.tw", false],
  ])("%s → %s", (email, expected) => {
    expect(isNccuEmail(email)).toBe(expected);
  });

  it("驗證碼必須是 6 位數字", () => {
    expect(verifyCodeSchema.safeParse({ code: "123456" }).success).toBe(true);
    expect(verifyCodeSchema.safeParse({ code: "12345" }).success).toBe(false);
    expect(verifyCodeSchema.safeParse({ code: "12a456" }).success).toBe(false);
  });
});

describe("登入後導向（防開放重導向）", () => {
  it.each([
    ["/me", "/me"],
    ["/k/abc?x=1", "/k/abc?x=1"],
    ["https://evil.com", "/"],
    ["//evil.com", "/"],
    ["/\\evil.com", "/"],
    ["", "/"],
    [undefined, "/"],
  ])("%s → %s", (raw, expected) => {
    expect(safeNextPath(raw)).toBe(expected);
  });
});

describe("信用等級（§4.4）", () => {
  it("≥80 正常、60–79 警示、<60 停權", () => {
    expect(creditLevel(CREDIT.MAX)).toBe("NORMAL");
    expect(creditLevel(CREDIT.WARNING_BELOW)).toBe("NORMAL");
    expect(creditLevel(CREDIT.WARNING_BELOW - 1)).toBe("WARNING");
    expect(creditLevel(CREDIT.SUSPEND_BELOW)).toBe("WARNING");
    expect(creditLevel(CREDIT.SUSPEND_BELOW - 1)).toBe("SUSPENDED");
  });
});
