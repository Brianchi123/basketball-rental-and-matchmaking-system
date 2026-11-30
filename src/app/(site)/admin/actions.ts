"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/lib/action-state";
import { getCurrentUser, isAdmin } from "@/lib/auth";
import { advanceClock, now, resetClock, setClockOffset } from "@/lib/clock";
import { clockStore, ensureClockSynced } from "@/lib/clock-sync";
import { DAMAGE_VERDICTS } from "@/lib/enums";
import { isDevToolsEnabled } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { runSchedulerNow } from "@/lib/scheduler-runner";
import { setMockRainProbability } from "@/lib/weather";
import {
  ADMIN_SETTABLE_STATUSES,
  adjustCreditByAdmin,
  liftSuspension,
  resolveDamageReport,
  setBallStatusByAdmin,
} from "@/server/services/admin";
import { summarizeScheduler } from "@/server/services/scheduler";
import { resetDemoData } from "@/server/seed";

const FORBIDDEN: FormState = { status: "error", message: "只有管理者可以執行這個動作" };

/** 每個 admin action 都自己檢查角色（不依賴 layout）。 */
async function admin() {
  const user = await getCurrentUser();
  return isAdmin(user) ? user! : null;
}

function fieldError(e: z.ZodError): FormState {
  const issue = e.issues[0];
  return { status: "error", fieldErrors: { [String(issue.path[0] ?? "_")]: issue.message } };
}

// ── 球況 ─────────────────────────────────────────────────────────

const ballSchema = z.object({
  ballId: z.string().min(1),
  toStatus: z.enum(ADMIN_SETTABLE_STATUSES, { error: "請選擇狀態" }),
  reason: z.string().trim().min(1, "請填寫原因").max(200, "最多 200 字"),
  refundCompensation: z.boolean(),
  restoreCredit: z.boolean(),
});

export async function setBallStatusAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const me = await admin();
  if (!me) return FORBIDDEN;
  const parsed = ballSchema.safeParse({
    ballId: formData.get("ballId"),
    toStatus: formData.get("toStatus") || undefined,
    reason: formData.get("reason") ?? "",
    refundCompensation: formData.get("refundCompensation") === "on",
    restoreCredit: formData.get("restoreCredit") === "on",
  });
  if (!parsed.success) return fieldError(parsed.error);
  await ensureClockSynced();
  const r = await setBallStatusByAdmin(prisma, { ...parsed.data, adminId: me.id, at: now() });
  if (!r.ok) return { status: "error", message: r.message };
  revalidatePath("/admin", "layout");
  return { status: "success", message: r.recovered ? "已標記尋回並放回可借" : "球況已更新" };
}

// ── 損壞判定 ─────────────────────────────────────────────────────

const verdictSchema = z.object({
  reportId: z.string().min(1),
  verdict: z.enum(DAMAGE_VERDICTS, { error: "請選擇判定結果" }),
  ballStatus: z.enum(ADMIN_SETTABLE_STATUSES).optional(),
});

export async function resolveDamageAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const me = await admin();
  if (!me) return FORBIDDEN;
  const parsed = verdictSchema.safeParse({
    reportId: formData.get("reportId"),
    verdict: formData.get("verdict") || undefined,
    ballStatus: formData.get("ballStatus") || undefined,
  });
  if (!parsed.success) return fieldError(parsed.error);
  await ensureClockSynced();
  const r = await resolveDamageReport(prisma, { ...parsed.data, adminId: me.id, at: now() });
  if (!r.ok) return { status: "error", message: r.message };
  revalidatePath("/admin", "layout");
  // 判定後這筆會從列表消失（表單跟著卸載），結果改用網址參數顯示在頁面上方
  const q = new URLSearchParams({ done: parsed.data.verdict });
  if (r.creditDelta) q.set("delta", String(r.creditDelta));
  if (r.compensation) q.set("comp", String(r.compensation));
  redirect(`/admin/damage?${q}`);
}

// ── 使用者信用 ───────────────────────────────────────────────────

const adjustSchema = z.object({
  userId: z.string().min(1),
  delta: z.coerce
    .number({ error: "請輸入整數" })
    .int("請輸入整數")
    .refine((n) => n !== 0, "調整量不能是 0")
    .refine((n) => Math.abs(n) <= 100, "一次最多調整 100 分"),
  note: z.string().trim().min(1, "請填寫原因").max(200, "最多 200 字"),
});

export async function adjustCreditAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await admin();
  if (!me) return FORBIDDEN;
  const values = {
    delta: String(formData.get("delta") ?? ""),
    note: String(formData.get("note") ?? ""),
  };
  const parsed = adjustSchema.safeParse({
    userId: formData.get("userId"),
    delta: formData.get("delta"),
    note: formData.get("note") ?? "",
  });
  if (!parsed.success) return { ...fieldError(parsed.error), values };
  await ensureClockSynced();
  const r = await adjustCreditByAdmin(prisma, { ...parsed.data, adminId: me.id, at: now() });
  if (!r.ok) return { status: "error", message: r.message, values };
  revalidatePath("/admin", "layout");
  return { status: "success", message: `信用分數 ${r.before} → ${r.after}` };
}

const liftSchema = z.object({
  userId: z.string().min(1),
  note: z.string().trim().min(1, "請填寫原因").max(200, "最多 200 字"),
});

export async function liftSuspensionAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const me = await admin();
  if (!me) return FORBIDDEN;
  const parsed = liftSchema.safeParse({
    userId: formData.get("userId"),
    note: formData.get("note") ?? "",
  });
  if (!parsed.success) return fieldError(parsed.error);
  await ensureClockSynced();
  const r = await liftSuspension(prisma, { ...parsed.data, adminId: me.id, at: now() });
  if (!r.ok) return { status: "error", message: r.message };
  revalidatePath("/admin", "layout");
  return { status: "success", message: `已解除停權，信用分數 ${r.after}` };
}

// ── 開發工具（ENABLE_DEV_TOOLS） ─────────────────────────────────

const MIN_MS = 60_000;
const warpSchema = z.object({
  mode: z.enum(["advance", "reset"]),
  minutes: z.coerce
    .number()
    .int()
    .min(1, "至少 1 分鐘")
    .max(60 * 24 * 60, "最多快轉 60 天")
    .optional(),
});

/** 時間快轉後立即執行一次排程（spec.md §9）。 */
export async function timeWarpAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await admin();
  if (!me) return FORBIDDEN;
  if (!isDevToolsEnabled())
    return { status: "error", message: "開發工具未啟用（ENABLE_DEV_TOOLS）" };
  const parsed = warpSchema.safeParse({
    mode: formData.get("mode"),
    minutes: formData.get("minutes") || undefined,
  });
  if (!parsed.success) return fieldError(parsed.error);

  if (parsed.data.mode === "reset") await resetClock(clockStore);
  else await advanceClock(clockStore, (parsed.data.minutes ?? 0) * MIN_MS);
  const r = await runSchedulerNow();
  revalidatePath("/", "layout");
  return {
    status: "success",
    message: `${parsed.data.mode === "reset" ? "已回到真實時間" : `已快轉 ${parsed.data.minutes} 分鐘`}。排程：${summarizeScheduler(r)}`,
  };
}

const rainSchema = z.object({
  probability: z.coerce
    .number({ error: "請輸入 0–100" })
    .int("請輸入整數")
    .min(0, "請輸入 0–100")
    .max(100, "請輸入 0–100"),
});

/** 設定假降雨機率（MockWeatherProvider，FR-13.1），並立即執行一次排程讓提醒生效。 */
export async function setRainAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await admin();
  if (!me) return FORBIDDEN;
  if (!isDevToolsEnabled())
    return { status: "error", message: "開發工具未啟用（ENABLE_DEV_TOOLS）" };
  const parsed = rainSchema.safeParse({ probability: formData.get("probability") });
  if (!parsed.success) return fieldError(parsed.error);
  await setMockRainProbability(prisma, parsed.data.probability);
  const r = await runSchedulerNow();
  revalidatePath("/", "layout");
  return {
    status: "success",
    message: `假降雨機率設為 ${parsed.data.probability}%，已執行排程：${summarizeScheduler(r)}`,
  };
}

export async function runSchedulerAction(
  _prev: FormState,
  _formData: FormData,
): Promise<FormState> {
  const me = await admin();
  if (!me) return FORBIDDEN;
  const r = await runSchedulerNow();
  revalidatePath("/", "layout");
  return { status: "success", message: `排程執行完成：${summarizeScheduler(r)}` };
}

/** 重設 demo 資料：清空並重新載入種子資料、時間回到真實時間（所有人都會被登出）。 */
export async function resetDemoDataAction(
  _prev: FormState,
  _formData: FormData,
): Promise<FormState> {
  const me = await admin();
  if (!me) return FORBIDDEN;
  if (!isDevToolsEnabled())
    return { status: "error", message: "開發工具未啟用（ENABLE_DEV_TOOLS）" };
  // 先回到真實時間，再以真實時間重新產生種子資料（避免資料全落在快轉後的未來）
  await setClockOffset(clockStore, 0);
  await resetDemoData(prisma, now());
  revalidatePath("/", "layout");
  redirect("/login?next=%2Fadmin%2Fdev");
}
