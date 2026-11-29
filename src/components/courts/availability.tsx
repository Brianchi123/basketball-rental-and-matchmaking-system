import { UsersRound } from "lucide-react";
import { CROWD_LEVEL_LABELS, MAP, type CrowdLevel } from "@/config/rules";
import type { CourtSummary, CrowdInfo, MarkerColor } from "@/server/services/court";

const DOT: Record<MarkerColor, string> = {
  green: "bg-status-green",
  yellow: "bg-status-yellow",
  red: "bg-status-red",
};

const SOFT: Record<MarkerColor, string> = {
  green: "bg-status-green-soft text-[oklch(0.36_0.1_152)]",
  yellow: "bg-status-yellow-soft text-status-yellow-ink",
  red: "bg-status-red-soft text-[oklch(0.45_0.18_27)]",
};

/** 「可借 4 / 6」：數字為主、顏色為輔。 */
export function AvailabilityBadge({
  court,
  size = "md",
}: {
  court: Pick<CourtSummary, "available" | "total" | "color">;
  size?: "md" | "lg";
}) {
  return (
    <span
      className={`inline-flex items-baseline gap-1 rounded-md px-2 py-1 ${SOFT[court.color]} ${size === "lg" ? "text-base" : "text-sm"}`}
    >
      <span
        className={`size-2 shrink-0 self-center rounded-full ${DOT[court.color]}`}
        aria-hidden
      />
      <span>可借</span>
      <span
        className={`tabular font-semibold ${size === "lg" ? "text-2xl leading-none" : "text-base"}`}
      >
        {court.available}
      </span>
      <span className="opacity-80">/ {court.total}</span>
    </span>
  );
}

export function crowdText(crowd: CrowdInfo | null): string {
  if (!crowd) return "暫無回報";
  const ago = crowd.minutesAgo < 1 ? "剛剛" : `${crowd.minutesAgo} 分鐘前`;
  return `${CROWD_LEVEL_LABELS[crowd.level]} · ${ago}回報`;
}

const BUSY: Partial<Record<CrowdLevel, string>> = {
  CROWDED: "bg-status-yellow-soft text-status-yellow-ink",
  FULL: "bg-status-red-soft text-[oklch(0.45_0.18_27)]",
};

/** 人潮：擁擠／滿場用色塊強調，其他用一般文字。 */
export function CrowdChip({ crowd }: { crowd: CrowdInfo | null }) {
  const busy = crowd ? BUSY[crowd.level] : undefined;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm ${busy ?? "bg-muted text-foreground"}`}
    >
      <UsersRound className="size-4 shrink-0" aria-hidden />
      <span className="sr-only">人潮</span>
      {crowdText(crowd)}
    </span>
  );
}

/** 地圖圖例（浮在地圖左下角） */
export function Legend() {
  const items: Array<[MarkerColor, string]> = [
    ["green", `${MAP.GREEN_MIN_AVAILABLE}+`],
    ["yellow", `${MAP.YELLOW_MIN_AVAILABLE}–${MAP.GREEN_MIN_AVAILABLE - 1}`],
    ["red", "0"],
  ];
  return (
    <div className="bg-background/95 text-foreground flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs whitespace-nowrap shadow-[0_1px_4px_oklch(0_0_0/0.2)]">
      <span className="text-muted-foreground">可借</span>
      <ul className="flex items-center gap-2.5" aria-label="圖例：可借球數">
        {items.map(([color, label]) => (
          <li key={color} className="flex items-center gap-1">
            <span className={`size-2.5 rounded-full ${DOT[color]}`} aria-hidden />
            <span className="tabular font-medium">{label}</span>
          </li>
        ))}
      </ul>
      <span className="text-muted-foreground border-l pl-2.5">
        <span className="bg-foreground text-background rounded px-1 font-semibold">擠</span> 人多
      </span>
    </div>
  );
}
