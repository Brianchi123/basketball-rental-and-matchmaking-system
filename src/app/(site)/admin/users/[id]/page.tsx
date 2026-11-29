import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { NccuBadge } from "@/components/nccu-badge";
import { buttonVariants } from "@/components/ui/button";
import { requireAdmin } from "@/lib/auth";
import {
  CREDIT_EVENT_REASON_LABELS,
  PAYMENT_TYPE_LABELS,
  type CreditEventReason,
  type PaymentType,
} from "@/lib/enums";
import { formatDateTime, formatNT } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { getUserDetail } from "@/server/services/admin";
import { CREDIT_LEVEL_LABELS } from "@/server/services/credit";
import { AdjustCreditForm, LiftSuspensionForm } from "../../admin-forms";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "使用者詳情" };

/** 使用者詳情（FR-12.5）：信用事件、手動調整、解除停權。 */
export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin(`/admin/users/${id}`);
  const u = await getUserDetail(prisma, id);
  if (!u) notFound();

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Link
        href="/admin/users"
        className={buttonVariants({ variant: "ghost", className: "-ml-3 w-fit" })}
      >
        <ChevronLeft aria-hidden />
        使用者
      </Link>
      <div>
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
          {u.nickname}
          {u.isNccuVerified && <NccuBadge />}
        </h1>
        <p className="text-muted-foreground text-sm">{u.email}</p>
      </div>

      <dl className="grid grid-cols-3 divide-x rounded-xl border">
        <div className="px-4 py-3">
          <dt className="text-muted-foreground text-sm">信用分數</dt>
          <dd>
            <span className="tabular text-2xl font-semibold">{u.creditScore}</span>{" "}
            <span className="text-sm">{CREDIT_LEVEL_LABELS[u.level]}</span>
          </dd>
        </div>
        <div className="px-4 py-3">
          <dt className="text-muted-foreground text-sm">點數</dt>
          <dd className="tabular text-2xl font-semibold">{u.points}</dd>
        </div>
        <div className="px-4 py-3">
          <dt className="text-muted-foreground text-sm">臨時退出</dt>
          <dd className="tabular text-2xl font-semibold">{u.lateWithdrawCount}</dd>
        </div>
      </dl>

      {u.suspendedAt && (
        <section className="border-destructive/30 bg-destructive/5 grid gap-2 rounded-xl border px-4 py-3">
          <h2 className="text-destructive font-semibold">
            停權中（{formatDateTime(u.suspendedAt)} 起）
          </h2>
          <LiftSuspensionForm userId={u.id} />
        </section>
      )}

      {u.payments.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">欠款</h2>
          <ul className="divide-y rounded-xl border">
            {u.payments.map((p) => (
              <li key={p.id} className="flex justify-between px-4 py-2.5 text-[15px]">
                <span>{PAYMENT_TYPE_LABELS[p.type as PaymentType]}</span>
                <span className="tabular">{formatNT(Math.max(0, p.amount - p.discount))}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="grid gap-2">
        <h2 className="font-semibold">手動調整信用分數</h2>
        <AdjustCreditForm userId={u.id} />
      </section>

      <section>
        <h2 className="mb-2 font-semibold">信用事件</h2>
        {u.creditEvents.length === 0 ? (
          <p className="text-muted-foreground text-sm">沒有紀錄。</p>
        ) : (
          <ul className="divide-y rounded-xl border">
            {u.creditEvents.map((e) => (
              <li key={e.id} className="flex items-start justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="font-medium">
                    {CREDIT_EVENT_REASON_LABELS[e.reason as CreditEventReason] ?? e.reason}
                  </p>
                  <p className="text-muted-foreground text-sm">
                    {e.note}
                    {e.actor && ` · ${e.actor.nickname}`} · {formatDateTime(e.createdAt)}
                  </p>
                </div>
                <span
                  className={`tabular shrink-0 font-semibold ${e.delta > 0 ? "text-[oklch(0.42_0.12_152)]" : e.delta < 0 ? "text-destructive" : "text-muted-foreground"}`}
                >
                  {e.delta > 0 ? `+${e.delta}` : e.delta}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
