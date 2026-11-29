import { ShieldCheck, Users } from "lucide-react";
import { GROUP_LEVEL_LABELS, type GroupLevel } from "@/config/rules";
import { GROUP_STATUS_LABELS, type GroupStatus } from "@/lib/enums";

const STATUS_STYLE: Record<GroupStatus, string> = {
  RECRUITING: "bg-primary/10 text-[oklch(0.45_0.15_45)]",
  FULL: "bg-status-green-soft text-[oklch(0.36_0.1_152)]",
  CANCELLED: "bg-muted text-muted-foreground",
  ENDED: "bg-muted text-muted-foreground",
};

export function GroupStatusBadge({ status, isLive }: { status: string; isLive?: boolean }) {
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
      {GROUP_STATUS_LABELS[status as GroupStatus] ?? status}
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

/** 人數：「3 / 4 人」＋候補數；差 1 人時強調。 */
export function Headcount({
  joined,
  target,
  waitlist,
}: {
  joined: number;
  target: number;
  waitlist: number;
}) {
  const short = target - joined;
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      <span className="flex items-baseline gap-1">
        <Users className="text-muted-foreground size-4 self-center" aria-hidden />
        <span className="tabular text-lg font-semibold">{joined}</span>
        <span className="text-muted-foreground tabular">/ {target} 人</span>
      </span>
      {short === 1 && <span className="text-primary text-sm font-medium">差 1 人成團</span>}
      {waitlist > 0 && <span className="text-muted-foreground text-sm">候補 {waitlist}</span>}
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
