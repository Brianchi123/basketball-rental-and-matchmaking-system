// Next.js 啟動時執行一次（spec.md §9）。
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { ensureClockSynced } = await import("@/lib/clock-sync");
  // 重啟後沿用 DB 中的時間快轉 offset；DB 尚未建立時不阻擋啟動。
  await ensureClockSynced({ force: true }).catch((e) => {
    console.warn(
      "[clock] 無法從 DB 載入時間偏移，暫用真實時間：",
      e instanceof Error ? e.message : e,
    );
  });

  // 開發／demo：每 30 秒執行一次排程（不依賴外部 cron）
  const g = globalThis as unknown as { __schedulerTimer?: ReturnType<typeof setInterval> };
  if (g.__schedulerTimer) return;
  const { POLLING } = await import("@/config/rules");
  const { runSchedulerNow, sendEmailsNow } = await import("@/lib/scheduler-runner");
  g.__schedulerTimer = setInterval(() => {
    runSchedulerNow()
      .catch((e) => console.error("[scheduler] 執行失敗：", e instanceof Error ? e.message : e))
      // 排程跑完再寄出累積的通知 Email（含排程剛產生的）
      .then(() => sendEmailsNow())
      .catch((e) => console.error("[email] 寄送失敗：", e instanceof Error ? e.message : e));
  }, POLLING.SCHEDULER_MS);
}
