import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { prisma } from "@/lib/prisma";
import { listCourtSummaries } from "@/server/services/court";

export const dynamic = "force-dynamic";

/** 所有球場即時摘要（公開；地圖每 5 秒輪詢，FR-2.4）。 */
export async function GET() {
  await ensureClockSynced();
  const courts = await listCourtSummaries(prisma, now());
  return Response.json({ courts }, { headers: { "Cache-Control": "no-store" } });
}
