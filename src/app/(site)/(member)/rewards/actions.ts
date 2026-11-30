"use server";

import { revalidatePath } from "next/cache";
import { COUPONS } from "@/config/rules";
import type { FormState } from "@/lib/action-state";
import { getCurrentUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { formatDate } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { isCouponType, redeemCoupon } from "@/server/services/rewards";

export async function redeemAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { status: "error", message: "請先登入" };
  const type = formData.get("type");
  if (!isCouponType(type)) return { status: "error", message: "找不到這個兌換項目" };
  await ensureClockSynced();
  const r = await redeemCoupon(prisma, { userId: user.id, type, at: now() });
  if (!r.ok) return { status: "error", message: r.message };
  revalidatePath("/rewards");
  revalidatePath("/me");
  return {
    status: "success",
    message: `兌換成功！${COUPONS[type].label}可用到 ${formatDate(r.expiresAt)}，付款時選用即可。剩 ${r.points} 點。`,
  };
}
