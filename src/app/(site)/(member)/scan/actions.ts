"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { KIOSK } from "@/config/rules";
import type { FormState } from "@/lib/action-state";
import { getCurrentUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { prisma } from "@/lib/prisma";
import { findTokenByShortCode } from "@/server/services/kiosk";

const codeSchema = z
  .string()
  .trim()
  .regex(
    new RegExp(`^\\d{${KIOSK.SHORT_CODE_LENGTH}}$`),
    `請輸入置物櫃螢幕上的 ${KIOSK.SHORT_CODE_LENGTH} 位數代碼`,
  );

export async function submitShortCodeAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  if (!(await getCurrentUser())) return { status: "error", message: "登入逾時，請重新登入" };
  const raw = String(formData.get("code") ?? "");
  const parsed = codeSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      status: "error",
      fieldErrors: { code: parsed.error.issues[0].message },
      values: { code: raw },
    };
  }
  await ensureClockSynced();
  const token = await findTokenByShortCode(prisma, parsed.data, now());
  if (!token) {
    return {
      status: "error",
      fieldErrors: { code: "代碼不對或已過期，請輸入螢幕上目前顯示的代碼" },
      values: { code: raw },
    };
  }
  redirect(`/k/${token}`);
}
