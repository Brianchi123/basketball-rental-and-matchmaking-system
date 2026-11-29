import type { Metadata } from "next";
import { buttonVariants } from "@/components/ui/button";
import { requireAdmin } from "@/lib/auth";
import {
  BALL_EVENT_REASON_LABELS,
  BALL_STATUS_LABELS,
  BALL_STATUSES,
  type BallEventReason,
  type BallStatus,
} from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { listBalls } from "@/server/services/admin";
import { listCourtSummaries } from "@/server/services/court";
import { now } from "@/lib/clock";
import { BallStatusForm } from "../admin-forms";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "球" };

/** 球列表（FR-12.2）：依球場與狀態篩選，可改球況。 */
export default async function AdminBallsPage({
  searchParams,
}: {
  searchParams: Promise<{ court?: string; status?: string }>;
}) {
  await requireAdmin("/admin/balls");
  const sp = await searchParams;
  const status = BALL_STATUSES.includes(sp.status as BallStatus) ? sp.status : undefined;
  const [courts, balls] = await Promise.all([
    listCourtSummaries(prisma, now()),
    listBalls(prisma, { courtCode: sp.court || undefined, status }),
  ]);
  const select =
    "border-input bg-background h-11 rounded-lg border px-3 text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <h1 className="text-2xl font-semibold tracking-tight">球</h1>
      <form className="flex flex-wrap items-end gap-2" role="search">
        <label className="grid gap-1 text-sm">
          球場
          <select name="court" defaultValue={sp.court ?? ""} className={select}>
            <option value="">全部</option>
            {courts.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}（{c.code}）
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          狀態
          <select name="status" defaultValue={status ?? ""} className={select}>
            <option value="">全部</option>
            {BALL_STATUSES.map((s) => (
              <option key={s} value={s}>
                {BALL_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          篩選
        </button>
      </form>

      <p className="text-muted-foreground text-sm">共 {balls.length} 顆</p>
      <ul className="divide-y rounded-xl border">
        {balls.map((b) => {
          const last = b.events[0];
          const reason = last
            ? (BALL_EVENT_REASON_LABELS[last.reason as BallEventReason] ?? last.reason)
            : null;
          const editable = b.status !== "BORROWED" && b.status !== "PENDING_INSPECTION";
          return (
            <li
              key={b.id}
              className="grid gap-3 px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] md:items-start"
            >
              <div className="min-w-0">
                <p className="font-medium">
                  <span className="tabular">{b.code}</span>
                  <span className="text-muted-foreground ml-2 text-sm font-normal">
                    {b.court.name} · 第 {b.slotNo} 格
                  </span>
                </p>
                <p className="mt-0.5 text-sm">
                  <span className="font-medium">{BALL_STATUS_LABELS[b.status as BallStatus]}</span>
                  {last && (
                    <span className="text-muted-foreground">
                      {" "}
                      · {reason}（{formatDateTime(last.createdAt)}）
                    </span>
                  )}
                </p>
              </div>
              {editable ? (
                <BallStatusForm key={b.status} ballId={b.id} current={b.status} />
              ) : (
                <p className="text-muted-foreground text-sm md:pt-2">
                  {b.status === "BORROWED"
                    ? "借出中：等歸還或遺失判定"
                    : "待檢查：請到「損壞判定」處理"}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
