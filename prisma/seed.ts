// 種子資料（spec.md §10）：重設時間快轉 → 清空並載入 demo 資料（同一個 transaction）。
import "dotenv/config";
import { now, prismaClockStore, resetClock } from "../src/lib/clock";
import { getBaseUrl } from "../src/lib/env";
import { prisma } from "../src/lib/prisma";
import { DEMO_PASSWORD, resetDemoData } from "../src/server/seed";

async function main() {
  const { courts } = await resetDemoData(prisma, now());
  await resetClock(prismaClockStore(prisma));

  const baseUrl = getBaseUrl();
  console.log(`Seed 完成。Demo 帳號密碼：${DEMO_PASSWORD}`);
  console.log("Kiosk 網址：");
  for (const c of courts) console.log(`  ${c.code}  ${baseUrl}/kiosk/${c.code}?key=${c.kioskKey}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
