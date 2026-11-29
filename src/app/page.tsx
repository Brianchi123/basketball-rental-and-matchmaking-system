import { CourtExplorer } from "@/components/courts/court-explorer";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { prisma } from "@/lib/prisma";
import { listCourtSummaries } from "@/server/services/court";

export const dynamic = "force-dynamic";

/** 地圖首頁（FR-2）：伺服器先算好一次，之後由用戶端每 5 秒輪詢。 */
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; court?: string }>;
}) {
  const sp = await searchParams;
  await ensureClockSynced();
  const courts = await listCourtSummaries(prisma, now());
  const initialCourt = courts.some((c) => c.code === sp.court) ? sp.court! : null;

  return (
    <main className="h-[calc(100dvh-3.5rem)]">
      <h1 className="sr-only">政大河堤籃球場地圖</h1>
      <CourtExplorer
        initialCourts={courts}
        initialView={sp.view === "list" ? "list" : "map"}
        initialCourt={initialCourt}
      />
    </main>
  );
}
