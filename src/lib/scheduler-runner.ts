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
    const result = await runScheduledTasks(prisma, now());
    // 排程產生的通知與其他操作累積的通知一起寄出（FR-11.2）
    await sendPendingEmails(prisma, getEmailAdapter(), now(), getBaseUrl());
    return result;
  })();
  g.__schedulerRunning = run;
  try {
    return await run;
  } finally {
    if (g.__schedulerRunning === run) g.__schedulerRunning = null;
  }
}
