"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { GROUP } from "@/config/rules";
import { type FormState, formValues, zodFieldErrors } from "@/lib/action-state";
import { getCurrentUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { prisma } from "@/lib/prisma";
import { createGroupSchema, noteSchema } from "@/lib/validation/group";
import {
  addExtraSlot,
  cancelGroup,
  createGroup,
  joinGroup,
  leaveGroup,
  updateGroupNote,
} from "@/server/services/group";
import { reserveManually } from "@/server/services/reservation";
import { formatTime } from "@/lib/format";

const NOT_LOGGED_IN: FormState = { status: "error", message: "請先登入" };
const idSchema = z.string().min(1).max(64);

function refresh(groupId?: string) {
  revalidatePath("/groups");
  if (groupId) revalidatePath(`/groups/${groupId}`);
  revalidatePath("/", "layout");
}

export async function createGroupAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return NOT_LOGGED_IN;
  const values = formValues(formData, [
    "courtCode",
    "startAt",
    "durationMin",
    "minPlayers",
    "maxPlayers",
    "level",
    "note",
  ]);
  values.wantReserve = formData.get("wantReserve") === "on" ? "on" : "";
  const parsed = createGroupSchema.safeParse({
    ...values,
    wantReserve: values.wantReserve === "on",
  });
  if (!parsed.success)
    return { status: "error", fieldErrors: zodFieldErrors(parsed.error), values };

  await ensureClockSynced();
  const r = await createGroup(prisma, { ...parsed.data, userId: user.id, at: now() });
  if (!r.ok) {
    return r.field
      ? { status: "error", fieldErrors: { [r.field]: r.message }, values }
      : { status: "error", message: r.message, values };
  }
  refresh();
  redirect(`/groups/${r.groupId}?created=1`);
}

export async function joinGroupAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return NOT_LOGGED_IN;
  const id = idSchema.safeParse(formData.get("groupId"));
  if (!id.success) return { status: "error", message: "找不到這個揪團" };
  await ensureClockSynced();
  const r = await joinGroup(prisma, { groupId: id.data, userId: user.id, at: now() });
  if (!r.ok) return { status: "error", message: r.message };
  refresh(id.data);
  return {
    status: "success",
    message:
      r.status === "JOINED"
        ? "加入成功，到時候球場見！"
        : `已在場邊報隊（第 ${r.position} 位），有空位會自動遞補並通知你。`,
  };
}

export async function leaveGroupAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return NOT_LOGGED_IN;
  const id = idSchema.safeParse(formData.get("groupId"));
  if (!id.success) return { status: "error", message: "找不到這個揪團" };
  await ensureClockSynced();
  const r = await leaveGroup(prisma, { groupId: id.data, userId: user.id, at: now() });
  if (!r.ok) return { status: "error", message: r.message };
  refresh(id.data);
  return {
    status: "success",
    message: r.cancelled
      ? "你退出後沒有其他成員，揪團已取消。"
      : r.lateWithdraw
        ? `已退出（開打前 ${GROUP.LATE_WITHDRAW_HOURS} 小時內退出，記一次臨時退出，不扣信用分）。`
        : "已退出。",
  };
}

export async function reserveNowAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return NOT_LOGGED_IN;
  const id = idSchema.safeParse(formData.get("groupId"));
  if (!id.success) return { status: "error", message: "找不到這個揪團" };
  await ensureClockSynced();
  const r = await reserveManually(prisma, { groupId: id.data, userId: user.id, at: now() });
  if (!r.ok) return { status: "error", message: r.message };
  refresh(id.data);
  return {
    status: "success",
    message: `保留好了！已通知全體成員，${formatTime(r.expiresAt)} 前到置物櫃掃碼就能領球。`,
  };
}

export async function addExtraAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return NOT_LOGGED_IN;
  const id = idSchema.safeParse(formData.get("groupId"));
  if (!id.success) return { status: "error", message: "找不到這個揪團" };
  await ensureClockSynced();
  const r = await addExtraSlot(prisma, { groupId: id.data, userId: user.id, at: now() });
  if (!r.ok) return { status: "error", message: r.message };
  refresh(id.data);
  return {
    status: "success",
    message: r.promotedUserId
      ? `人數上限改為 ${r.maxPlayers} 人，場邊報隊第 1 位已經遞補上場。`
      : `人數上限改為 ${r.maxPlayers} 人。`,
  };
}

export async function cancelGroupAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return NOT_LOGGED_IN;
  const id = idSchema.safeParse(formData.get("groupId"));
  if (!id.success) return { status: "error", message: "找不到這個揪團" };
  await ensureClockSynced();
  const r = await cancelGroup(prisma, { groupId: id.data, userId: user.id, at: now() });
  if (!r.ok) return { status: "error", message: r.message };
  refresh(id.data);
  return { status: "success", message: "揪團已取消，已通知所有成員與場邊報隊的人。" };
}

export async function updateNoteAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return NOT_LOGGED_IN;
  const id = idSchema.safeParse(formData.get("groupId"));
  const parsed = noteSchema.safeParse({ note: formData.get("note") ?? "" });
  if (!id.success) return { status: "error", message: "找不到這個揪團" };
  if (!parsed.success) return { status: "error", fieldErrors: zodFieldErrors(parsed.error) };
  await ensureClockSynced();
  const r = await updateGroupNote(prisma, {
    groupId: id.data,
    userId: user.id,
    note: parsed.data.note,
    at: now(),
  });
  if (!r.ok) return { status: "error", message: r.message };
  refresh(id.data);
  return { status: "success", message: "備註已更新" };
}
