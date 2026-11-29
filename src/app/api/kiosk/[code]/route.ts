import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { prisma } from "@/lib/prisma";
import { authenticateKiosk, getKioskState } from "@/server/services/kiosk";

export const dynamic = "force-dynamic";

/** Kiosk 狀態（每 2 秒輪詢）：需正確的 kioskKey（spec.md §6）。 */
export async function GET(req: Request, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  const key = new URL(req.url).searchParams.get("key");
  const court = await authenticateKiosk(prisma, code, key);
  if (!court) return Response.json({ error: "Kiosk 驗證失敗" }, { status: 403 });
  await ensureClockSynced();
  const state = await getKioskState(prisma, court, now());
  return Response.json(state, { headers: { "Cache-Control": "no-store" } });
}
