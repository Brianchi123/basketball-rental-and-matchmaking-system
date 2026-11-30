import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { countUnread } from "@/server/services/notification";

export const dynamic = "force-dynamic";

/** 未讀通知數（FR-11.1，右上角鈴鐺每 15 秒輪詢）。未登入回 401。 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "請先登入" }, { status: 401 });
  const count = await countUnread(prisma, user.id);
  return Response.json({ count }, { headers: { "Cache-Control": "no-store" } });
}
