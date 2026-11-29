import type { Metadata } from "next";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { taipeiDateKey } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { listCourtSummaries } from "@/server/services/court";
import { listGroups, parseGroupFilter } from "@/server/services/group";
import { GroupBrowser } from "./group-browser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "揪團" };

/** 揪團列表（FR-7.2）：公開，可依日期、球場、程度篩選，每 5 秒更新。 */
export default async function GroupsPage({
  searchParams,
}: {
  searchParams: Promise<{ court?: string; level?: string; date?: string }>;
}) {
  const sp = await searchParams;
  await ensureClockSynced();
  const at = now();
  const filter = parseGroupFilter(sp, at);
  const [groups, courts] = await Promise.all([
    listGroups(prisma, at, filter),
    listCourtSummaries(prisma, at),
  ]);
  const today = taipeiDateKey(at);
  const tomorrow = taipeiDateKey(new Date(at.getTime() + 24 * 60 * 60 * 1000));

  return (
    <main className="mx-auto w-full max-w-3xl px-4 pt-5 pb-16">
      <GroupBrowser
        initialGroups={JSON.parse(JSON.stringify(groups))}
        courts={courts.map((c) => ({ code: c.code, name: c.name }))}
        initialFilter={{
          court: filter.courtCode ?? "",
          level: filter.level ?? "",
          date: filter.day ? (sp.date ?? "") : "",
        }}
        today={today}
        tomorrow={tomorrow}
      />
    </main>
  );
}
