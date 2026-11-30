"use client";

import { Plus, ShieldCheck } from "lucide-react";
import Link from "next/link";
import useSWR from "swr";
import { AvailabilityBadge, crowdText } from "@/components/courts/availability";
import { buttonVariants } from "@/components/ui/button";
import { GROUP_LEVEL_LABELS, POLLING, type GroupLevel } from "@/config/rules";
import { GROUP_STATUS_LABELS, type GroupStatus } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import type { CourtDetail } from "@/server/services/court";
import { StaleNotice } from "@/components/stale-notice";
import { CrowdReportForm } from "./crowd-report-form";

type Serialized = Omit<CourtDetail, "groups"> & {
  groups: Array<Omit<CourtDetail["groups"][number], "startAt"> & { startAt: string | Date }>;
};

async function fetchCourt(url: string): Promise<Serialized> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error("讀取球場資料失敗");
  return ((await res.json()) as { court: Serialized }).court;
}

export function CourtDetailView({
  initial,
  loggedIn,
}: {
  initial: CourtDetail;
  loggedIn: boolean;
}) {
  const { data, mutate, error } = useSWR(`/api/courts/${initial.code}`, fetchCourt, {
    fallbackData: initial,
    refreshInterval: POLLING.REALTIME_MS,
    revalidateOnMount: false,
  });
  const court = data ?? initial;

  return (
    <div className="mt-5 grid gap-8">
      {error && <StaleNotice what="球數與人潮" />}
      <section aria-label="即時狀況" className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <AvailabilityBadge court={court} size="lg" />
        <p className="text-[15px]">
          <span className="text-muted-foreground mr-2">人潮</span>
          {crowdText(court.crowd)}
        </p>
      </section>

      <section aria-labelledby="groups-title">
        <div className="flex items-center justify-between gap-3 border-b pb-2">
          <h2 id="groups-title" className="text-lg font-semibold">
            這裡的揪團
          </h2>
          <Link
            href={`/groups/new?court=${court.code}`}
            className={buttonVariants({ variant: "ghost" })}
          >
            <Plus aria-hidden />
            發起
          </Link>
        </div>
        {court.groups.length === 0 ? (
          <p className="text-muted-foreground py-4 text-[15px]">還沒有人在這裡揪團，當第一個吧！</p>
        ) : (
          <ul className="divide-y">
            {court.groups.map((g) => (
              <li key={g.id}>
                <Link
                  href={`/groups/${g.id}`}
                  className="flex min-h-14 items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {g.isLive ? (
                        <span className="text-primary">進行中</span>
                      ) : (
                        formatDateTime(new Date(g.startAt))
                      )}
                      <span className="text-muted-foreground ml-2 text-sm font-normal">
                        {GROUP_LEVEL_LABELS[g.level as GroupLevel]} · {g.durationMin / 60} 小時
                      </span>
                    </p>
                    {g.wantReserve && (
                      <p className="text-muted-foreground mt-0.5 flex items-center gap-1 text-sm">
                        <ShieldCheck className="size-3.5" aria-hidden />
                        希望保留球
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="tabular font-semibold">
                      {g.joinedCount} / {g.maxPlayers} 人
                    </p>
                    <p className="text-muted-foreground text-sm">
                      {g.status === "FULL" && g.isCapped
                        ? "額滿"
                        : GROUP_STATUS_LABELS[g.status as GroupStatus]}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section id="crowd" aria-labelledby="crowd-title" className="scroll-mt-20">
        <h2 id="crowd-title" className="border-b pb-2 text-lg font-semibold">
          回報人潮
        </h2>
        <CrowdReportForm
          courtCode={court.code}
          loggedIn={loggedIn}
          onReported={() => void mutate()}
        />
      </section>
    </div>
  );
}
