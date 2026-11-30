import { CircleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { now } from "@/lib/clock";
import { BALL_STATUS_LABELS, BALL_STATUSES, type BallStatus } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { getAdminOverview } from "@/server/services/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "總覽" };

const STATUS_TONE: Partial<Record<BallStatus, string>> = {
  AVAILABLE: "text-[oklch(0.42_0.12_152)]",
  PENDING_INSPECTION: "text-amber-700",
  DAMAGED: "text-destructive",
  LOST: "text-destructive",
};

/** 後台總覽（FR-12.1）。 */
export default async function AdminHome() {
  await requireAdmin("/admin");
  const at = now();
  const o = await getAdminOverview(prisma, at);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">總覽</h1>
        <p className="text-muted-foreground text-sm">系統時間 {formatDateTime(at)}</p>
      </div>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-[var(--border)] sm:grid-cols-4">
        <Stat label="今日借用" value={o.todayBorrows} unit="次" />
        <Stat label="借出中" value={o.totals.BORROWED} unit="顆" />
        <Stat
          label="逾期中"
          value={o.overdue.length}
          unit="筆"
          tone={o.overdue.length ? "text-destructive" : ""}
        />
        <Stat
          label="待判定損壞"
          value={o.pendingDamage}
          unit="筆"
          tone={o.pendingDamage ? "text-amber-700" : ""}
          href={o.pendingDamage ? "/admin/damage" : undefined}
        />
      </dl>

      {o.overdue.length > 0 && (
        <section aria-labelledby="overdue-title">
          <h2
            id="overdue-title"
            className="text-destructive mb-2 flex items-center gap-1.5 font-semibold"
          >
            <CircleAlert className="size-4" aria-hidden />
            逾期中
          </h2>
          <ul className="divide-y rounded-xl border">
            {o.overdue.map((b) => (
              <li
                key={b.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5"
              >
                <span>
                  <Link
                    href={`/admin/users/${b.user.id}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {b.user.nickname}
                  </Link>
                  <span className="text-muted-foreground ml-2 text-sm">
                    {b.court.name} · {b.ball.code}
                  </span>
                </span>
                <span className="text-destructive tabular text-sm">
                  {formatDateTime(b.dueAt)} 到期，已逾期{" "}
                  {Math.floor((at.getTime() - b.dueAt.getTime()) / 60_000)} 分
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="courts-title">
        <h2 id="courts-title" className="mb-2 font-semibold">
          各球場球數
        </h2>
        <div className="overflow-x-auto rounded-xl border">
          <table className="tabular w-full min-w-[640px] text-sm">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  球場
                </th>
                {BALL_STATUSES.map((s) => (
                  <th key={s} scope="col" className="px-3 py-2 text-right font-medium">
                    {BALL_STATUS_LABELS[s]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {o.byCourt.map((c) => (
                <tr key={c.id}>
                  <th scope="row" className="px-3 py-2 text-left font-medium">
                    <Link
                      href={`/admin/balls?court=${c.code}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {c.name}
                    </Link>
                    <span className="text-muted-foreground ml-1.5 font-normal">{c.code}</span>
                  </th>
                  {BALL_STATUSES.map((s) => (
                    <td
                      key={s}
                      className={`px-3 py-2 text-right ${c.counts[s] === 0 ? "text-muted-foreground/50" : (STATUS_TONE[s] ?? "")}`}
                    >
                      {c.counts[s]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t font-semibold">
              <tr>
                <th scope="row" className="px-3 py-2 text-left">
                  合計
                </th>
                {BALL_STATUSES.map((s) => (
                  <td key={s} className="px-3 py-2 text-right">
                    {o.totals[s]}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  );
}

function Stat({
  label,
  value,
  unit,
  tone = "",
  href,
}: {
  label: string;
  value: number;
  unit: string;
  tone?: string;
  href?: string;
}) {
  // dl 內只能放 div（只含 dt／dd）：可點的卡片把連結放在 dd 裡，用 after 覆蓋整張卡當點擊範圍
  return (
    <div className={`bg-background relative px-4 py-3 ${href ? "hover:bg-muted/50" : ""}`}>
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className={`mt-0.5 ${tone}`}>
        {href ? (
          <Link href={href} className="after:absolute after:inset-0">
            <span className="tabular text-2xl font-semibold">{value}</span>
            <span className="text-muted-foreground ml-1 text-sm">{unit}</span>
          </Link>
        ) : (
          <>
            <span className="tabular text-2xl font-semibold">{value}</span>
            <span className="text-muted-foreground ml-1 text-sm">{unit}</span>
          </>
        )}
      </dd>
    </div>
  );
}
