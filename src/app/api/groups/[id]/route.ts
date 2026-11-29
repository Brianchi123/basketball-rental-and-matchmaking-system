import { getCurrentUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { prisma } from "@/lib/prisma";
import { getGroupDetail } from "@/server/services/group";

export const dynamic = "force-dynamic";

/** 揪團詳情（公開；登入者額外帶自己的成員狀態）。每 5 秒輪詢。只含暱稱，不含 email。 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  await ensureClockSynced();
  const group = await getGroupDetail(prisma, id, user?.id ?? null, now());
  if (!group) return Response.json({ error: "找不到這個揪團" }, { status: 404 });
  return Response.json({ group }, { headers: { "Cache-Control": "no-store" } });
}
