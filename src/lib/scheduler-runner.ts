import "server-only";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { prisma } from "@/lib/prisma";
import { runScheduledTasks } from "@/server/services/scheduler";

/** 同一個 process 內同時只跑一次排程（避免 interval 與手動觸發重疊）。 */
const g = globalThis as unknown as { __schedulerRunning?: Promise<unknown> | null };

export async function runSchedulerNow() {
  if (g.__schedulerRunning) await g.__schedulerRunning.catch(() => {});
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
