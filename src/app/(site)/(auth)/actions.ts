"use server";

import { redirect } from "next/navigation";
import { type FormState, formValues, zodFieldErrors } from "@/lib/action-state";
import { endSession, startSession } from "@/lib/auth";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { prisma } from "@/lib/prisma";
import { safeNextPath } from "@/lib/safe-redirect";
import { loginSchema, registerSchema } from "@/lib/validation/auth";
import { authenticateUser, registerUser } from "@/server/services/auth";

export async function registerAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = formValues(formData, ["email", "nickname"]);
  const parsed = registerSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    nickname: formData.get("nickname"),
  });
  if (!parsed.success) {
    return { status: "error", fieldErrors: zodFieldErrors(parsed.error), values };
  }
  await ensureClockSynced();
  const result = await registerUser(prisma, parsed.data, now());
  if (!result.ok) {
    return {
      status: "error",
      message: result.field ? undefined : result.message,
      fieldErrors: result.field ? { [result.field]: result.message } : undefined,
      values,
    };
  }
  await startSession(result.user.id);
  redirect(safeNextPath(formData.get("next"), "/me"));
}

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = formValues(formData, ["email"]);
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { status: "error", fieldErrors: zodFieldErrors(parsed.error), values };
  }
  await ensureClockSynced();
  const result = await authenticateUser(prisma, parsed.data.email, parsed.data.password, now());
  if (!result.ok) return { status: "error", message: result.message, values };
  await startSession(result.user.id);
  redirect(safeNextPath(formData.get("next"), "/"));
}

export async function logoutAction() {
  await endSession();
  redirect("/");
}
