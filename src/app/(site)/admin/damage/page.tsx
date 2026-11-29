import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { FormMessage } from "@/components/forms";
import type { FormState } from "@/lib/action-state";
import {
  BALL_STATUS_LABELS,
  DAMAGE_VERDICT_LABELS,
  DAMAGE_VERDICTS,
  type DamageVerdict,
  DAMAGE_PROBLEM_LABELS,
  DAMAGE_SOURCE_LABELS,
  type BallStatus,
  type DamageProblemType,
  type DamageSource,
} from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { listPendingDamageReports } from "@/server/services/admin";
import { DamageVerdictForm } from "../admin-forms";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "損壞判定" };

/** 損壞判定（FR-12.3）。 */
export default async function AdminDamagePage({
  searchParams,
}: {
  searchParams: Promise<{ done?: string; delta?: string; comp?: string }>;
}) {
  await requireAdmin("/admin/damage");
  const sp = await searchParams;
  const reports = await listPendingDamageReports(prisma);
  const verdict = DAMAGE_VERDICTS.includes(sp.done as DamageVerdict)
    ? (sp.done as DamageVerdict)
    : null;
  const delta = /^-?\d{1,3}$/.test(sp.delta ?? "") ? Number(sp.delta) : 0;
  const comp = /^\d{1,5}$/.test(sp.comp ?? "") ? Number(sp.comp) : 0;
  const notice: FormState | null = verdict
    ? {
        status: "success",
        message: `已判定為「${DAMAGE_VERDICT_LABELS[verdict]}」${delta ? `：當事人信用 ${delta}` : ""}${comp ? `、賠償 NT$${comp}` : ""}，已通知當事人。`,
      }
    : null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">損壞判定</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          還球時回報：追究本次借用者。借出後回報：追究上一位正常歸還的借用者。判定後會通知當事人。
        </p>
      </div>
      {notice && <FormMessage state={notice} />}
      {reports.length === 0 ? (
        <p className="text-muted-foreground rounded-xl border px-4 py-6 text-center">
          目前沒有待判定的回報。
        </p>
      ) : (
        <ul className="grid gap-4">
          {reports.map((r) => (
            <li key={r.id} className="grid gap-4 rounded-xl border px-4 py-4">
              <div className="grid gap-1">
                <p className="flex flex-wrap items-center gap-x-2 font-medium">
                  <span className="tabular">{r.ball.code}</span>
                  <span className="text-muted-foreground text-sm font-normal">
                    {r.ball.court.name} · 目前 {BALL_STATUS_LABELS[r.ball.status as BallStatus]}
                  </span>
                </p>
                <p className="text-sm">
                  <span className="bg-muted rounded px-1.5 py-0.5">
                    {DAMAGE_SOURCE_LABELS[r.source as DamageSource]}
                  </span>
                  {r.problemType && (
                    <span className="ml-2">
                      {DAMAGE_PROBLEM_LABELS[r.problemType as DamageProblemType]}
                    </span>
                  )}
                  <span className="text-muted-foreground ml-2">{formatDateTime(r.createdAt)}</span>
                </p>
                {r.description && <p className="text-[15px]">「{r.description}」</p>}
                <dl className="text-muted-foreground mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-sm">
                  <dt>回報者</dt>
                  <dd>{r.reporter?.nickname ?? "—"}</dd>
                  <dt>{r.source === "PRE_BORROW" ? "上一位借用者" : "本次借用者"}</dt>
                  <dd>
                    {r.suspect ? (
                      <Link
                        href={`/admin/users/${r.suspect.id}`}
                        className="text-foreground font-medium underline"
                      >
                        {r.suspect.nickname}
                      </Link>
                    ) : (
                      "無紀錄"
                    )}
                    {r.suspect && `（信用 ${r.suspect.creditScore}）`}
                  </dd>
                </dl>
              </div>
              <DamageVerdictForm reportId={r.id} hasSuspect={Boolean(r.suspect)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
