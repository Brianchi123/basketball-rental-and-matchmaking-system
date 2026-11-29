import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { prisma } from "@/lib/prisma";
import { listPublicGroups } from "@/server/services/group";

export const dynamic = "force-dynamic";

/** 公開揪團列表（訪客可讀）。只含暱稱與政大標記，不含 email（spec.md §6、T-A2）。 */
export async function GET() {
  await ensureClockSynced();
  const groups = await listPublicGroups(prisma, now());
  return Response.json({ groups });
}
