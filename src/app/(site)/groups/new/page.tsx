import type { Metadata } from "next";
import { GROUP } from "@/config/rules";
import { requireUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { toTaipeiLocalInput } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { listCourtSummaries } from "@/server/services/court";
import { CreateGroupForm } from "./create-group-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "發起揪團" };

const MIN_MS = 60_000;

/** 發起揪團（FR-7.1）。 */
export default async function NewGroupPage({
  searchParams,
}: {
  searchParams: Promise<{ court?: string }>;
}) {
  const sp = await searchParams;
  await requireUser(`/groups/new${sp.court ? `?court=${encodeURIComponent(sp.court)}` : ""}`);
  await ensureClockSynced();
  const at = now();
  const courts = await listCourtSummaries(prisma, at);
  // 預設：下一個整點或半點（至少 30 分鐘後）
  const half = 30 * MIN_MS;
  const defaultStart = new Date(Math.ceil((at.getTime() + half) / half) * half);
  const maxStart = new Date(at.getTime() + GROUP.MAX_DAYS_AHEAD * 24 * 60 * MIN_MS);

  return (
    <main className="mx-auto w-full max-w-md px-4 pt-5 pb-16">
      <h1 className="text-2xl font-semibold tracking-tight">發起揪團</h1>
      <p className="text-muted-foreground mt-1.5 text-[15px]">
        設好時間地點，到成團人數就成團。你會自動算一個人。
      </p>
      <CreateGroupForm
        courts={courts.map((c) => ({ code: c.code, name: c.name }))}
        defaultCourt={courts.some((c) => c.code === sp.court) ? sp.court! : ""}
        defaultStart={toTaipeiLocalInput(defaultStart)}
        minStart={toTaipeiLocalInput(at)}
        maxStart={toTaipeiLocalInput(maxStart)}
      />
    </main>
  );
}
