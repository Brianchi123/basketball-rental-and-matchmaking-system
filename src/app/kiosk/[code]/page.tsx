import type { Metadata } from "next";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { getBaseUrl } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { authenticateKiosk, getKioskState } from "@/server/services/kiosk";
import { KioskScreen } from "./kiosk-screen";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "置物櫃", robots: { index: false } };

/** 智慧置物櫃模擬畫面（FR-3.1）：筆電全螢幕，1280×800 橫式。 */
export default async function KioskPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ key?: string }>;
}) {
  const [{ code }, { key }] = await Promise.all([params, searchParams]);
  const court = await authenticateKiosk(prisma, code, key);
  if (!court || !key) {
    return (
      <main className="grid min-h-dvh place-items-center bg-neutral-950 p-8 text-center text-white">
        <div>
          <h1 className="text-3xl font-semibold">置物櫃無法啟動</h1>
          <p className="mt-3 text-lg text-white/70">
            置物櫃網址不完整或已失效，請向管理者取得正確的網址（執行 npm run db:seed 時會列出）。
          </p>
        </div>
      </main>
    );
  }
  await ensureClockSynced();
  const initial = await getKioskState(prisma, court, now());
  return (
    <KioskScreen initial={initial} courtCode={court.code} kioskKey={key} baseUrl={getBaseUrl()} />
  );
}
