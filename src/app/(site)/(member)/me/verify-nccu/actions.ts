"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { type FormState, formValues, zodFieldErrors } from "@/lib/action-state";
import { getCurrentUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { getEmailAdapter } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { nccuEmailSchema, verifyCodeSchema } from "@/lib/validation/auth";
import { requestNccuVerification, verifyNccuCode } from "@/server/services/nccu-verification";

const PAGE = "/me/verify-nccu";
const NOT_LOGGED_IN: FormState = { status: "error", message: "登入逾時，請重新登入" };

/**
 * 會讓畫面切換狀態的結果（寄出、鎖定、過期、成功）用 ?notice= 帶回頁面顯示，
 * 因為切換後表單會重新掛載，useActionState 的訊息會消失。
 */
function goWithNotice(notice: string): never {
  revalidatePath(PAGE);
  revalidatePath("/me");
  redirect(`${PAGE}?notice=${notice}`);
}

export async function requestCodeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return NOT_LOGGED_IN;
  const values = formValues(formData, ["email"]);
  const parsed = nccuEmailSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) {
    return { status: "error", fieldErrors: zodFieldErrors(parsed.error), values };
  }

  const result = await requestNccuVerification(prisma, {
    userId: user.id,
    email: parsed.data.email,
    at: now(),
    mailer: getEmailAdapter(),
  });
  if (!result.ok) {
    return result.field
      ? { status: "error", fieldErrors: { [result.field]: result.message }, values }
      : { status: "error", message: result.message, values };
  }
  goWithNotice("sent");
}

export async function verifyCodeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return NOT_LOGGED_IN;
  const parsed = verifyCodeSchema.safeParse({ code: formData.get("code") });
  if (!parsed.success) return { status: "error", fieldErrors: zodFieldErrors(parsed.error) };

  const result = await verifyNccuCode(prisma, {
    userId: user.id,
    code: parsed.data.code,
    at: now(),
  });
  if (result.ok) goWithNotice("verified");
  if (result.error === "LOCKED") goWithNotice("locked");
  if (result.error === "EXPIRED") goWithNotice("expired");
  revalidatePath(PAGE);
  return result.field
    ? { status: "error", fieldErrors: { [result.field]: result.message } }
    : { status: "error", message: result.message };
}
