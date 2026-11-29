import type { PrismaClient } from "@/generated/prisma/client";
import { clearDatabase } from "./clear";
import { seedDemoData } from "./demo-data";

export { clearDatabase };
export {
  DEMO_ACCOUNTS,
  DEMO_CREDIT,
  DEMO_PASSWORD,
  seedDemoData,
  type DemoAccountKey,
} from "./demo-data";

/** 清空並重新載入 demo 資料（單一 transaction：失敗時資料庫維持原狀）。 */
export function resetDemoData(prisma: PrismaClient, at: Date) {
  return prisma.$transaction(
    async (tx) => {
      await clearDatabase(tx);
      return seedDemoData(tx, at);
    },
    { timeout: 60_000 },
  );
}
