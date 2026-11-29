"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/lib/action-state";
import { getCurrentUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { PAYMENT_METHODS } from "@/lib/enums";
import { prisma } from "@/lib/prisma";
import { settlePayment } from "@/server/services/payment";

const schema = z.object({
  paymentId: z.string().min(1),
  outcome: z.enum(["success", "failure"]),
  method: z.enum(PAYMENT_METHODS).nullable(),
  couponId: z.string().min(1).nullable(),
});

/** 模擬付款：按下「模擬付款成功／失敗」。 */
export async function settlePaymentAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { status: "error", message: "登入逾時，請重新登入" };
  const values = {
    method: String(formData.get("method") ?? ""),
    couponId: String(formData.get("couponId") ?? ""),
  };
  const parsed = schema.safeParse({
    paymentId: formData.get("paymentId"),
    outcome: formData.get("outcome"),
    method: formData.get("method") || null,
    couponId: formData.get("couponId") || null,
  });
  if (!parsed.success) return { status: "error", message: "付款資料不完整，請重新整理", values };

  await ensureClockSynced();
  const r = await settlePayment(prisma, { userId: user.id, ...parsed.data, at: now() });
  if (!r.ok) {
    return r.field
      ? { status: "error", fieldErrors: { [r.field]: r.message }, values }
      : { status: "error", message: r.message, values };
  }
  revalidatePath("/me");
  revalidatePath(`/pay/${parsed.data.paymentId}`);
  if (r.status === "PAID") redirect(`/pay/${parsed.data.paymentId}?done=1`);
  // 失敗原因由頁面上的「付款失敗，已列入欠款」顯示，這裡不重複
  return { status: "error", values };
}
