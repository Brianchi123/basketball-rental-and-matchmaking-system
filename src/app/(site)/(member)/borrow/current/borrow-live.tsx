"use client";

import { CircleAlert, TriangleAlert } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";
import { FormMessage, SubmitButton } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { BORROW, KIOSK } from "@/config/rules";
import { initialFormState } from "@/lib/action-state";
import { DAMAGE_PROBLEM_LABELS, DAMAGE_PROBLEM_TYPES } from "@/lib/enums";
import { formatNT, formatTime, formatTimeFrom } from "@/lib/format";
import { billingUnits } from "@/server/services/pricing";
import { reborrowAction, reportProblemAction } from "./actions";

/**
 * 伺服器時間（支援時間快轉）＋ 掛載後經過的時間（performance.now），每秒更新。
 * 不讀瀏覽器的系統時鐘，避免手機時間不準或與時間快轉不一致。
 */
function useServerClock(serverNowMs: number): number {
  const mountedAt = useRef<number | null>(null);
  const [nowMs, setNowMs] = useState(serverNowMs);
  useEffect(() => {
    mountedAt.current = performance.now();
    setNowMs(serverNowMs);
    const id = window.setInterval(() => {
      setNowMs(serverNowMs + (performance.now() - (mountedAt.current ?? 0)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [serverNowMs]);
  return nowMs;
}

function duration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function BorrowLive({
  borrow,
  serverNowMs,
}: {
  borrow: {
    id: string;
    borrowedAtMs: number;
    dueAtMs: number;
    problemDeadlineMs: number;
    rate: number;
  };
  serverNowMs: number;
}) {
  const nowMs = useServerClock(serverNowMs);
  const elapsed = nowMs - borrow.borrowedAtMs;
  const remaining = borrow.dueAtMs - nowMs;
  const overdue = remaining < 0;
  const units = billingUnits(elapsed);
  const canReport = nowMs <= borrow.problemDeadlineMs;
  const [reporting, setReporting] = useState(false);

  return (
    <div className="grid gap-5">
      <dl className="grid grid-cols-2 overflow-hidden rounded-xl border">
        <div className="border-b px-4 py-3">
          <dt className="text-muted-foreground text-sm">已借</dt>
          <dd className="tabular text-2xl font-semibold">{duration(elapsed)}</dd>
        </div>
        <div className="border-b border-l px-4 py-3">
          <dt className="text-muted-foreground text-sm">目前費用</dt>
          <dd className="tabular text-2xl font-semibold">{formatNT(units * borrow.rate)}</dd>
          <dd className="text-muted-foreground text-xs">
            {units} × {formatNT(borrow.rate)}／{BORROW.BILLING_UNIT_MIN} 分
          </dd>
        </div>
        <div className={`col-span-2 px-4 py-3 ${overdue ? "bg-destructive/5" : ""}`}>
          <dt className="text-muted-foreground text-sm">
            {overdue ? "已逾期" : "距離到期"}（
            {formatTimeFrom(new Date(borrow.dueAtMs), new Date(borrow.borrowedAtMs))} 到期）
          </dt>
          <dd className={`tabular text-3xl font-bold ${overdue ? "text-destructive" : ""}`}>
            {duration(Math.abs(remaining))}
          </dd>
          {overdue && (
            <dd className="text-destructive mt-1 flex gap-1.5 text-sm">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              逾期會繼續計費，每 {BORROW.BILLING_UNIT_MIN} 分鐘扣信用分數，請盡快歸還。
            </dd>
          )}
        </div>
      </dl>

      {canReport &&
        (reporting ? (
          <ProblemForm borrowId={borrow.id} onCancel={() => setReporting(false)} />
        ) : (
          <div className="rounded-xl border border-amber-600/25 bg-amber-50 px-4 py-3">
            <p className="text-[15px] text-amber-950">
              拿到的球漏氣或破損？{formatTime(new Date(borrow.problemDeadlineMs))}{" "}
              前回報可以免費取消。
            </p>
            <Button
              variant="outline"
              size="lg"
              className="mt-2 w-full bg-white"
              onClick={() => setReporting(true)}
            >
              <TriangleAlert aria-hidden />
              這顆球有問題
            </Button>
          </div>
        ))}
    </div>
  );
}

function ProblemForm({ borrowId, onCancel }: { borrowId: string; onCancel: () => void }) {
  const [state, action] = useActionState(reportProblemAction, initialFormState);
  const typeError = state.fieldErrors?.problemType;
  const descError = state.fieldErrors?.description;
  return (
    <form action={action} className="grid gap-4 rounded-xl border px-4 py-4" noValidate>
      <input type="hidden" name="borrowId" value={borrowId} />
      <h2 className="font-semibold">回報球有問題</h2>
      <FormMessage state={state} />
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-[15px]">問題是？</legend>
        <div className="grid grid-cols-3 gap-2">
          {DAMAGE_PROBLEM_TYPES.map((t) => (
            <label
              key={t}
              className="has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-ring/50 flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 text-[15px] has-[:focus-visible]:ring-3"
            >
              <input
                type="radio"
                name="problemType"
                value={t}
                defaultChecked={state.values?.problemType === t}
                className="accent-primary"
              />
              {DAMAGE_PROBLEM_LABELS[t]}
            </label>
          ))}
        </div>
        {typeError && <p className="text-destructive text-sm">{typeError}</p>}
      </fieldset>
      <div className="grid gap-1.5">
        <Label htmlFor="problem-desc" className="text-[15px]">
          描述（選「其他」時必填）
        </Label>
        <textarea
          id="problem-desc"
          name="description"
          rows={2}
          maxLength={KIOSK.DESCRIPTION_MAX_LENGTH}
          defaultValue={state.values?.description}
          aria-invalid={descError ? true : undefined}
          className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive rounded-lg border px-3 py-2 text-base outline-none focus-visible:ring-3"
        />
        {descError && <p className="text-destructive text-sm">{descError}</p>}
      </div>
      <p className="text-muted-foreground text-sm">送出後這次借用免費取消，你不會被扣分。</p>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" size="lg" onClick={onCancel}>
          算了
        </Button>
        <SubmitButton pendingText="送出中…">送出回報</SubmitButton>
      </div>
    </form>
  );
}

export function ReborrowForm({ cancelledBorrowId }: { cancelledBorrowId: string }) {
  const [state, action] = useActionState(reborrowAction, initialFormState);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="cancelledBorrowId" value={cancelledBorrowId} />
      <FormMessage state={state} />
      <SubmitButton pendingText="開格中…" className="w-full">
        改借另一顆
      </SubmitButton>
    </form>
  );
}
