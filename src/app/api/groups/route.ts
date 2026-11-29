import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { prisma } from "@/lib/prisma";
import { listGroups, parseGroupFilter } from "@/server/services/group";

export const dynamic = "force-dynamic";

/**
 * 公開揪團列表（訪客可讀，每 5 秒輪詢；FR-7.2）。
 * 篩選：?date=YYYY-MM-DD&court=C01&level=CASUAL。只含暱稱與政大標記，不含 email（T-A2）。
 */
export async function GET(req: Request) {
  await ensureClockSynced();
  const at = now();
  const sp = new URL(req.url).searchParams;
  const filter = parseGroupFilter(
    { court: sp.get("court"), level: sp.get("level"), date: sp.get("date") },
    at,
  );
  const groups = await listGroups(prisma, at, filter);
  return Response.json({ groups }, { headers: { "Cache-Control": "no-store" } });
}
