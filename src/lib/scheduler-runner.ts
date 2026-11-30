import "server-only";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { prisma } from "@/lib/prisma";
import { getEmailAdapter } from "@/lib/email";
import { getBaseUrl } from "@/lib/env";
import { sendPendingEmails } from "@/server/services/notification";
import { runScheduledTasks } from "@/server/services/scheduler";

/** 同一個 process 內同時只跑一次排程（避免 interval 與手動觸發重疊）。 */
const g = globalThis as unknown as { __schedulerRunning?: Promise<unknown> | null };

export async function runSchedulerNow() {
  // 等到沒有任何一輪在跑才開始（多個呼叫者同時等待時，只會一個接一個執行）
  while (g.__schedulerRunning) await g.__schedulerRunning.catch(() => {});
  const run = (async () => {
    await ensureClockSynced({ force: true });
    return runScheduledTasks(prisma, now());
  })();
  g.__schedulerRunning = run;
  try {
    return await run;
  } finally {
    if (g.__schedulerRunning === run) g.__schedulerRunning = null;
  }
}

/** 同一個 process 內同時只寄一輪通知 Email。 */
const mail = globalThis as unknown as { __emailSending?: Promise<unknown> | null };

/**
 * 寄出累積的通知 Email（FR-11.2）。由背景排程每 30 秒呼叫；
 * 不放在 runSchedulerNow 裡，時間快轉、手動執行排程不必等寄信。
 */
export async function sendEmailsNow() {
  if (mail.__emailSending) return mail.__emailSending;
  const run = sendPendingEmails(prisma, getEmailAdapter(), now(), getBaseUrl());
  mail.__emailSending = run;
  try {
    return await run;
  } finally {
    if (mail.__emailSending === run) mail.__emailSending = null;
  }
}
