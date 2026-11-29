"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { KIOSK } from "@/config/rules";
import type { FormState } from "@/lib/action-state";
import { getCurrentUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { DAMAGE_PROBLEM_TYPES } from "@/lib/enums";
import { prisma } from "@/lib/prisma";
import { reborrowAfterProblem, reportProblem } from "@/server/services/borrow";

const NOT_LOGGED_IN: FormState = { status: "error", message: "登入逾時，請重新登入" };

const problemSchema = z
  .object({
    borrowId: z.string().min(1),
    problemType: z.enum(DAMAGE_PROBLEM_TYPES, { error: "請選擇問題類型" }),
    description: z
      .string()
      .trim()
      .max(KIOSK.DESCRIPTION_MAX_LENGTH, `最多 ${KIOSK.DESCRIPTION_MAX_LENGTH} 字`),
  })
  .refine((v) => v.problemType !== "OTHER" || v.description.length > 0, {
    message: "選「其他」時請描述一下問題",
    path: ["description"],
  });

export async function reportProblemAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return NOT_LOGGED_IN;
  const values = {
    problemType: String(formData.get("problemType") ?? ""),
    description: String(formData.get("description") ?? ""),
  };
  const parsed = problemSchema.safeParse({
    borrowId: formData.get("borrowId"),
    problemType: formData.get("problemType") ?? undefined,
    description: formData.get("description") ?? "",
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { status: "error", fieldErrors: { [String(issue.path[0])]: issue.message }, values };
  }
  await ensureClockSynced();
  const r = await reportProblem(prisma, { userId: user.id, ...parsed.data, at: now() });
  if (!r.ok) return { status: "error", message: r.message, values };
  // 頂部列的「借用中」狀態在 layout 裡，需一併更新
  revalidatePath("/", "layout");
  redirect(`/borrow/current?problem=${parsed.data.borrowId}&slot=${r.slotNo}`);
}

export async function reborrowAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return NOT_LOGGED_IN;
  const id = z.string().min(1).safeParse(formData.get("cancelledBorrowId"));
  if (!id.success) return { status: "error", message: "請重新到置物櫃掃描 QR Code 借球" };
  await ensureClockSynced();
  const r = await reborrowAfterProblem(prisma, {
    userId: user.id,
    cancelledBorrowId: id.data,
    at: now(),
  });
  if (!r.ok) return { status: "error", message: r.message };
  // 頂部列的「借用中」狀態在 layout 裡，需一併更新
  revalidatePath("/", "layout");
  redirect(`/borrow/current?opened=${r.slotNo}`);
}
