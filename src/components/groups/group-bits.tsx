import { ShieldCheck, Users } from "lucide-react";
import { GROUP_LEVEL_LABELS, type GroupLevel } from "@/config/rules";
import { GROUP_STATUS_LABELS, type GroupStatus } from "@/lib/enums";

const STATUS_STYLE: Record<GroupStatus, string> = {
  RECRUITING: "bg-primary/10 text-[oklch(0.45_0.15_45)]",
  FULL: "bg-status-green-soft text-[oklch(0.36_0.1_152)]",
  CANCELLED: "bg-muted text-muted-foreground",
  ENDED: "bg-muted text-muted-foreground",
};

export function GroupStatusBadge({
  status,
  isLive,
  isCapped,
}: {
  status: string;
  isLive?: boolean;
  /** 已成團且達人數上限 → 顯示「額滿」 */
  isCapped?: boolean;
}) {
  if (isLive && (status === "RECRUITING" || status === "FULL")) {
    return (
      <span className="bg-foreground text-background rounded-md px-2 py-0.5 text-sm font-medium">
        進行中
      </span>
    );
  }
  return (
    <span
      className={`rounded-md px-2 py-0.5 text-sm font-medium ${STATUS_STYLE[status as GroupStatus] ?? ""}`}
    >
      {status === "FULL" && isCapped
        ? "額滿"
        : (GROUP_STATUS_LABELS[status as GroupStatus] ?? status)}
    </span>
  );
}

export function LevelChip({ level }: { level: string }) {
  return (
    <span className="rounded-md border px-1.5 py-0.5 text-sm">
      {GROUP_LEVEL_LABELS[level as GroupLevel] ?? level}
    </span>
  );
}

/**
 * 人數：「目前 / 上限 人」；成團人數與上限不同時標出「N 人成團」，
 * 差 1 人成團時強調；有人場邊報隊時顯示人數。
 */
export function Headcount({
  joined,
  min,
  max,
  waitlist,
}: {
  joined: number;
  min: number;
  max: number;
  waitlist: number;
}) {
  const short = min - joined;
  // 次要資訊之間用圓點分隔，避免「4 人成團 場邊報隊 1」數字連成一串
  const extras: React.ReactNode[] = [];
  if (short === 1) {
    extras.push(
      <span key="short" className="text-primary font-medium">
        差 1 人成團
      </span>,
    );
  } else if (min < max) {
    extras.push(
      <span key="min" className="tabular">
        {min} 人成團
      </span>,
    );
  }
  if (waitlist > 0) extras.push(<span key="wait">場邊報隊 {waitlist}</span>);
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      <span className="flex items-baseline gap-1">
        <Users className="text-muted-foreground size-4 self-center" aria-hidden />
        <span className="tabular text-lg font-semibold">{joined}</span>
        <span className="text-muted-foreground tabular">/ {max} 人</span>
      </span>
      {extras.map((node, i) => (
        <span key={i} className="text-muted-foreground flex items-baseline gap-2 text-sm">
          <span aria-hidden>·</span>
          {node}
        </span>
      ))}
    </span>
  );
}

export function ReserveHint() {
  return (
    <span className="text-muted-foreground inline-flex items-center gap-1 text-sm">
      <ShieldCheck className="size-3.5" aria-hidden />
      希望保留球
    </span>
  );
}
