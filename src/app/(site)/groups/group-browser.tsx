"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import useSWR from "swr";
import {
  GroupStatusBadge,
  Headcount,
  LevelChip,
  ReserveHint,
} from "@/components/groups/group-bits";
import { StaleNotice } from "@/components/stale-notice";
import { buttonVariants } from "@/components/ui/button";
import { GROUP_LEVEL_LABELS, GROUP_LEVELS, POLLING } from "@/config/rules";
import { formatDateTime } from "@/lib/format";
import type { GroupListItem } from "@/server/services/group";

type Item = Omit<GroupListItem, "startAt"> & { startAt: string };
interface Filter {
  court: string;
  level: string;
  date: string;
}

async function fetchGroups(url: string): Promise<Item[]> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error("讀取揪團失敗");
  return ((await res.json()) as { groups: Item[] }).groups;
}

function query(f: Filter) {
  const p = new URLSearchParams();
  if (f.date) p.set("date", f.date);
  if (f.court) p.set("court", f.court);
  if (f.level) p.set("level", f.level);
  return p.toString();
}

const selectClass =
  "border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 h-11 w-full rounded-lg border px-3 text-base outline-none focus-visible:ring-3";

export function GroupBrowser({
  initialGroups,
  courts,
  initialFilter,
  today,
  tomorrow,
}: {
  initialGroups: Item[];
  courts: Array<{ code: string; name: string }>;
  initialFilter: Filter;
  today: string;
  tomorrow: string;
}) {
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const qs = query(filter);
  const { data, error } = useSWR(`/api/groups${qs ? `?${qs}` : ""}`, fetchGroups, {
    fallbackData: qs === query(initialFilter) ? initialGroups : undefined,
    refreshInterval: POLLING.REALTIME_MS,
    keepPreviousData: true,
  });
  const groups = data ?? [];

  const update = (patch: Partial<Filter>) => {
    const next = { ...filter, ...patch };
    setFilter(next);
    const q = query(next);
    window.history.replaceState(null, "", q ? `/groups?${q}` : "/groups");
  };

  const dayChips: Array<[string, string]> = [
    ["", "全部"],
    [today, "今天"],
    [tomorrow, "明天"],
  ];
  const courtName = useMemo(() => new Map(courts.map((c) => [c.code, c.name])), [courts]);
  const newHref = filter.court ? `/groups/new?court=${filter.court}` : "/groups/new";

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">揪團</h1>
        <Link href={newHref} className={buttonVariants()}>
          <Plus aria-hidden />
          發起揪團
        </Link>
      </div>

      <section aria-label="篩選" className="grid gap-3">
        <div role="group" aria-label="日期" className="flex flex-wrap items-center gap-2">
          {dayChips.map(([value, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={filter.date === value}
              onClick={() => update({ date: value })}
              className="aria-pressed:bg-foreground aria-pressed:text-background aria-pressed:border-foreground h-11 rounded-full border px-4 text-[15px] font-medium"
            >
              {label}
            </button>
          ))}
          <label className="flex items-center gap-2 text-sm">
            <span className="sr-only">指定日期</span>
            <input
              type="date"
              value={dayChips.some(([v]) => v === filter.date) ? "" : filter.date}
              onChange={(e) => update({ date: e.target.value })}
              className="border-input bg-background h-10 rounded-full border px-3 text-[15px]"
            />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="grid gap-1 text-sm">
            球場
            <select
              value={filter.court}
              onChange={(e) => update({ court: e.target.value })}
              className={selectClass}
            >
              <option value="">全部球場</option>
              {courts.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            程度
            <select
              value={filter.level}
              onChange={(e) => update({ level: e.target.value })}
              className={selectClass}
            >
              <option value="">不限</option>
              {GROUP_LEVELS.map((l) => (
                <option key={l} value={l}>
                  {GROUP_LEVEL_LABELS[l]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {error && <StaleNotice what="列表" />}

      {groups.length === 0 ? (
        <div className="rounded-xl border px-4 py-8 text-center">
          <p className="font-medium">
            {filter.court ? `${courtName.get(filter.court)} ` : ""}目前沒有符合的揪團
          </p>
          <p className="text-muted-foreground mt-1 text-[15px]">自己揪一團，等人加入吧！</p>
          <Link href={newHref} className={buttonVariants({ className: "mt-4" })}>
            <Plus aria-hidden />
            發起揪團
          </Link>
        </div>
      ) : (
        <ul className="grid gap-3" aria-live="polite">
          {groups.map((g) => (
            <li key={g.id}>
              <Link
                href={`/groups/${g.id}`}
                className="hover:border-foreground/30 focus-visible:ring-ring/50 grid gap-2 rounded-xl border px-4 py-3 transition-colors outline-none focus-visible:ring-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="tabular text-lg font-semibold">
                      {formatDateTime(new Date(g.startAt))}
                    </p>
                    <p className="text-muted-foreground text-[15px]">
                      {g.court.name} · {g.durationMin / 60} 小時
                    </p>
                  </div>
                  <GroupStatusBadge status={g.status} isLive={g.isLive} isCapped={g.isCapped} />
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <Headcount
                    joined={g.joinedCount}
                    min={g.minPlayers}
                    max={g.maxPlayers}
                    waitlist={g.waitlistCount}
                  />
                  <LevelChip level={g.level} />
                  {g.wantReserve && <ReserveHint />}
                </div>
                {g.note && (
                  <p className="text-muted-foreground line-clamp-2 text-[15px] wrap-anywhere">
                    {g.note}
                  </p>
                )}
                <p className="text-muted-foreground text-sm">發起人 {g.organizer.nickname}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
