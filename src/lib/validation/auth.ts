import { z } from "zod";
import { ACCOUNT } from "@/config/rules";

/** 前後端共用的帳號表單驗證（FR-1）。 */

const charLength = (s: string) => Array.from(s).length;

export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "請輸入 email")
  .pipe(z.email("email 格式不正確"));

export const passwordField = z
  .string()
  .min(ACCOUNT.PASSWORD_MIN_LENGTH, `密碼至少 ${ACCOUNT.PASSWORD_MIN_LENGTH} 碼`)
  // bcrypt 只取前 72 bytes
  .refine((s) => new TextEncoder().encode(s).length <= 72, "密碼太長了（最多 72 個英數字元）");

export const nicknameField = z
  .string()
  .trim()
  .refine(
    (s) =>
      charLength(s) >= ACCOUNT.NICKNAME_MIN_LENGTH && charLength(s) <= ACCOUNT.NICKNAME_MAX_LENGTH,
    `暱稱需為 ${ACCOUNT.NICKNAME_MIN_LENGTH}–${ACCOUNT.NICKNAME_MAX_LENGTH} 個字`,
  );

export const registerSchema = z.object({
  email: emailField,
  password: passwordField,
  nickname: nicknameField,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, "請輸入密碼"),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const nccuEmailSchema = z.object({ email: emailField });

export const verifyCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(
      new RegExp(`^\\d{${ACCOUNT.VERIFY_CODE_LENGTH}}$`),
      `請輸入 ${ACCOUNT.VERIFY_CODE_LENGTH} 位數驗證碼`,
    ),
});

export function isNccuEmail(email: string): boolean {
  const domain = ACCOUNT.NCCU_EMAIL_DOMAIN.replace(/\./g, "\\.");
  return new RegExp(`^[^@\\s]+@${domain}$`, "i").test(email.trim());
}
