// Next.js 啟動時執行一次（spec.md §9）。Phase 5 會在這裡啟動排程。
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
}
