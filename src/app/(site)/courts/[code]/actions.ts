"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { CROWD_LEVELS, CROWD_LEVEL_LABELS, POINTS } from "@/config/rules";
import type { FormState } from "@/lib/action-state";
import { getCurrentUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { prisma } from "@/lib/prisma";
import { reportCrowd } from "@/server/services/crowd";

const coord = (min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : null))
    .refine((n) => n === null || (Number.isFinite(n) && n >= min && n <= max));

const schema = z.object({
  courtCode: z.string().regex(/^[A-Z]\d{2}$/),
  level: z.enum(CROWD_LEVELS, { error: "請選擇現在的人潮" }),
  lat: coord(-90, 90),
  lng: coord(-180, 180),
});

/** 回報人潮（FR-9.1）：一律記錄回報，依 §4.5 判斷是否給點並告知原因。 */
export async function reportCrowdAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { status: "error", message: "請先登入再回報" };
  const parsed = schema.safeParse({
    courtCode: formData.get("courtCode"),
    level: formData.get("level") ?? undefined,
    lat: formData.get("lat") || undefined,
    lng: formData.get("lng") || undefined,
  });
  if (!parsed.success) {
    const levelError = parsed.error.issues.find((i) => i.path[0] === "level");
    return {
      status: "error",
      message: levelError ? "請選擇現在的人潮" : "回報資料有誤，請重新整理後再試",
    };
  }
  const { courtCode, level, lat, lng } = parsed.data;
  await ensureClockSynced();
  const r = await reportCrowd(prisma, {
    userId: user.id,
    courtCode,
    level,
    position: lat !== null && lng !== null ? { lat, lng } : null,
    at: now(),
  });
  if (!r.ok) return { status: "error", message: r.message };
  revalidatePath(`/courts/${courtCode}`);
  revalidatePath("/");
  const label = CROWD_LEVEL_LABELS[level];
  return {
    status: "success",
    message:
      r.pointsAwarded > 0
        ? `謝謝回報「${label}」！+${POINTS.CROWD_REPORT} 點，目前 ${r.points} 點。`
        : `已回報「${label}」，本次不計點（${r.noPointsReason}）。`,
  };
}
