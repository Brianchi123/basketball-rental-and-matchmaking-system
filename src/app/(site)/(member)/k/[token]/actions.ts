"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { KIOSK } from "@/config/rules";
import type { FormState } from "@/lib/action-state";
import { getCurrentUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { prisma } from "@/lib/prisma";
import { borrowWithToken, returnWithToken } from "@/server/services/borrow";

const NOT_LOGGED_IN: FormState = { status: "error", message: "登入逾時，請重新登入後再掃一次" };
const tokenSchema = z.string().min(20).max(100);

export async function confirmBorrowAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return NOT_LOGGED_IN;
  const token = tokenSchema.safeParse(formData.get("token"));
  if (!token.success) return { status: "error", message: "QR Code 已失效，請重新掃描" };

  await ensureClockSynced();
  const r = await borrowWithToken(prisma, { userId: user.id, token: token.data, at: now() });
  if (!r.ok) return { status: "error", message: r.message };
  // 頂部列的「借用中」狀態在 layout 裡，需一併更新
  revalidatePath("/", "layout");
  redirect(`/borrow/current?opened=${r.slotNo}${r.claimed ? "&claimed=1" : ""}`);
}

const returnSchema = z
  .object({
    token: tokenSchema,
    condition: z.enum(["NORMAL", "DAMAGED"], { error: "請選擇球況" }),
    description: z
      .string()
      .trim()
      .max(KIOSK.DESCRIPTION_MAX_LENGTH, `描述最多 ${KIOSK.DESCRIPTION_MAX_LENGTH} 字`),
  })
  .refine((v) => v.condition === "NORMAL" || v.description.length > 0, {
    message: "請簡單描述哪裡壞了",
    path: ["description"],
  });

export async function confirmReturnAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return NOT_LOGGED_IN;
  const parsed = returnSchema.safeParse({
    token: formData.get("token"),
    condition: formData.get("condition") ?? undefined,
    description: formData.get("description") ?? "",
  });
  const values = {
    condition: String(formData.get("condition") ?? ""),
    description: String(formData.get("description") ?? ""),
  };
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = String(issue.path[0] ?? "");
    return field === "token"
      ? { status: "error", message: "QR Code 已失效，請重新掃描" }
      : { status: "error", fieldErrors: { [field]: issue.message }, values };
  }

  await ensureClockSynced();
  const r = await returnWithToken(prisma, {
    userId: user.id,
    token: parsed.data.token,
    condition: parsed.data.condition,
    description: parsed.data.description,
    at: now(),
  });
  if (!r.ok) return { status: "error", message: r.message, values };

  // 信用／點數變動由付款頁從資料庫讀取，不放在網址上
  // 頂部列的「借用中」狀態在 layout 裡，需一併更新
  revalidatePath("/", "layout");
  redirect(r.paymentId ? `/pay/${r.paymentId}?returned=${r.slotNo}` : "/me");
}
