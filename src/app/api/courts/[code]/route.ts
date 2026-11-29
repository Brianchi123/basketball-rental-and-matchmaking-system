import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { prisma } from "@/lib/prisma";
import { getCourtDetail } from "@/server/services/court";

export const dynamic = "force-dynamic";

/** 單一球場詳情（公開）。 */
export async function GET(_req: Request, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  if (!/^C\d{2}$/.test(code)) return Response.json({ error: "找不到球場" }, { status: 404 });
  await ensureClockSynced();
  const court = await getCourtDetail(prisma, code, now());
  if (!court) return Response.json({ error: "找不到球場" }, { status: 404 });
  return Response.json({ court }, { headers: { "Cache-Control": "no-store" } });
}
