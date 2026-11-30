"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { prisma } from "@/lib/prisma";
import { safeNextPath } from "@/lib/safe-redirect";
import { markAllRead, markRead } from "@/server/services/notification";

const idSchema = z.string().min(1).max(64);

/** 點一則通知：標示已讀後前往通知連結（只允許站內路徑）。 */
export async function openNotificationAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=%2Fnotifications");
  const id = idSchema.safeParse(formData.get("id"));
  await ensureClockSynced();
  if (id.success) await markRead(prisma, user.id, id.data, now());
  revalidatePath("/", "layout");
  redirect(safeNextPath(formData.get("link"), "/notifications"));
}

export async function markAllReadAction() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=%2Fnotifications");
  await ensureClockSynced();
  await markAllRead(prisma, user.id, now());
  revalidatePath("/", "layout");
}
