"use client";

import { ChevronRight } from "lucide-react";
import { formatDistance } from "@/lib/geo";
import type { CourtSummary } from "@/server/services/court";
import { AvailabilityBadge, crowdText } from "./availability";

/** 列表模式（FR-2.3）：有定位依距離、否則依編號排序（排序由上層決定）。 */
export function CourtList({
  courts,
  distances,
  selected,
  onSelect,
}: {
  courts: CourtSummary[];
  distances: Record<string, number> | null;
  selected: string | null;
  onSelect: (code: string) => void;
}) {
  return (
    <ul className="divide-y">
      {courts.map((c) => (
        <li key={c.code}>
          <button
            type="button"
            onClick={() => onSelect(c.code)}
            aria-current={c.code === selected ? "true" : undefined}
            className="[@media(hover:hover)]:hover:bg-muted/60 active:bg-muted aria-[current=true]:bg-muted flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{c.name}</p>
              <p
                className={`truncate text-sm ${c.crowd && c.crowd.level !== "EMPTY" && c.crowd.level !== "NORMAL" ? "text-status-yellow-ink font-medium" : "text-muted-foreground"}`}
              >
                {distances?.[c.code] != null && `${formatDistance(distances[c.code])} · `}
                {crowdText(c.crowd)}
              </p>
            </div>
            <AvailabilityBadge court={c} />
            <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}
