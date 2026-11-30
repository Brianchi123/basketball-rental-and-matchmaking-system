"use client";

import { useActionState, useState } from "react";
import { FormMessage, SubmitButton } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { type FormState, initialFormState } from "@/lib/action-state";
import { BORROW, CREDIT } from "@/config/rules";
import {
  ADMIN_SETTABLE_STATUSES,
  BALL_STATUS_LABELS,
  DAMAGE_VERDICT_LABELS,
  DAMAGE_VERDICTS,
  VERDICT_DEFAULT_BALL_STATUS,
  type DamageVerdict,
} from "@/lib/enums";
import {
  adjustCreditAction,
  liftSuspensionAction,
  resetDemoDataAction,
  resolveDamageAction,
  runSchedulerAction,
  setBallStatusAction,
  setRainAction,
  timeWarpAction,
} from "./actions";

const SETTABLE = ADMIN_SETTABLE_STATUSES;
const selectClass =
  "border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 h-11 rounded-lg border px-3 text-base outline-none focus-visible:ring-3";

function FieldError({ state, name }: { state: FormState; name: string }) {
  const e = state.fieldErrors?.[name];
  return e ? <p className="text-destructive text-sm">{e}</p> : null;
}

/** 球況調整（FR-12.2）；遺失 → 可借時顯示尋回選項（FR-6.3）。 */
export function BallStatusForm({ ballId, current }: { ballId: string; current: string }) {
  const [state, action] = useActionState(setBallStatusAction, initialFormState);
  const [to, setTo] = useState("");
  const recovering = current === "LOST" && to === "AVAILABLE";
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="ballId" value={ballId} />
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor={`to-${ballId}`}>
          改為
        </label>
        <select
          id={`to-${ballId}`}
          name="toStatus"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className={selectClass}
        >
          <option value="">改為…</option>
          {SETTABLE.filter((s) => s !== current).map((s) => (
            <option key={s} value={s}>
              {BALL_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <Input
          name="reason"
          placeholder="原因（必填）"
          className="min-w-40 flex-1"
          aria-label="原因"
          maxLength={200}
        />
        <SubmitButton variant="outline" pendingText="更新中…">
          更新
        </SubmitButton>
      </div>
      {recovering && (
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              name="refundCompensation"
              defaultChecked
              className="accent-primary size-4"
            />
            退還／免除遺失賠償
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              name="restoreCredit"
              defaultChecked
              className="accent-primary size-4"
            />
            回補遺失扣分
          </label>
        </div>
      )}
      <FieldError state={state} name="toStatus" />
      <FieldError state={state} name="reason" />
      <FormMessage state={state} />
    </form>
  );
}

const DEFAULT_BALL = VERDICT_DEFAULT_BALL_STATUS;

/** 損壞判定（FR-12.3）。 */
export function DamageVerdictForm({
  reportId,
  hasSuspect,
}: {
  reportId: string;
  hasSuspect: boolean;
}) {
  const [state, action] = useActionState(resolveDamageAction, initialFormState);
  const [verdict, setVerdict] = useState<DamageVerdict | "">("");
  const [ball, setBall] = useState("");
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="reportId" value={reportId} />
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">判定結果</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {DAMAGE_VERDICTS.map((v) => (
            <label
              key={v}
              className="has-[:checked]:border-primary has-[:checked]:bg-primary/5 flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-[15px]"
            >
              <input
                type="radio"
                name="verdict"
                value={v}
                checked={verdict === v}
                onChange={() => {
                  setVerdict(v);
                  setBall(DEFAULT_BALL[v]);
                }}
                className="accent-primary"
              />
              {DAMAGE_VERDICT_LABELS[v]}
              {v === "MINOR" && (
                <span className="text-muted-foreground text-sm">{CREDIT.DAMAGE_MINOR}</span>
              )}
              {v === "SEVERE" && (
                <span className="text-muted-foreground text-sm">
                  {CREDIT.DAMAGE_SEVERE}＋NT${BORROW.DAMAGE_COMPENSATION}
                </span>
              )}
            </label>
          ))}
        </div>
        <FieldError state={state} name="verdict" />
        {!hasSuspect && (verdict === "MINOR" || verdict === "SEVERE") && (
          <p className="text-sm text-amber-800">沒有可追究的借用者，只會更新球況。</p>
        )}
      </fieldset>
      {verdict && (
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor={`ball-${reportId}`} className="text-sm">
            球的處置
          </Label>
          <select
            id={`ball-${reportId}`}
            name="ballStatus"
            value={verdict === "SEVERE" ? "DAMAGED" : ball}
            disabled={verdict === "SEVERE"}
            onChange={(e) => setBall(e.target.value)}
            className={selectClass}
          >
            {SETTABLE.map((s) => (
              <option key={s} value={s}>
                {BALL_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
      )}
      <SubmitButton pendingText="送出中…" className="w-full sm:w-fit">
        送出判定並通知
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function AdjustCreditForm({ userId }: { userId: string }) {
  const [state, action] = useActionState(adjustCreditAction, initialFormState);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="userId" value={userId} />
      <div className="flex flex-wrap gap-2">
        <Input
          name="delta"
          inputMode="numeric"
          placeholder="+5 或 −10"
          aria-label="調整分數"
          defaultValue={state.values?.delta}
          className="w-32"
        />
        <Input
          name="note"
          placeholder="原因（必填）"
          aria-label="原因"
          defaultValue={state.values?.note}
          maxLength={200}
          className="min-w-40 flex-1"
        />
        <SubmitButton variant="outline" pendingText="調整中…">
          調整
        </SubmitButton>
      </div>
      <FieldError state={state} name="delta" />
      <FieldError state={state} name="note" />
      <FormMessage state={state} />
    </form>
  );
}

export function LiftSuspensionForm({ userId }: { userId: string }) {
  const [state, action] = useActionState(liftSuspensionAction, initialFormState);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="userId" value={userId} />
      <div className="flex flex-wrap gap-2">
        <Input
          name="note"
          placeholder="解除原因（必填）"
          aria-label="解除原因"
          maxLength={200}
          className="min-w-40 flex-1"
        />
        <SubmitButton pendingText="解除中…">解除停權</SubmitButton>
      </div>
      <FieldError state={state} name="note" />
      <FormMessage state={state} />
    </form>
  );
}

/** 開發工具：時間快轉（FR-12.6）。 */
export function TimeWarpForm() {
  const [state, action] = useActionState(timeWarpAction, initialFormState);
  const quick: Array<[string, number]> = [
    ["+15 分", 15],
    ["+1 小時", 60],
    ["+4 小時", 240],
    ["+1 天", 1440],
  ];
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {quick.map(([label, minutes]) => (
          <form key={minutes} action={action}>
            <input type="hidden" name="mode" value="advance" />
            <input type="hidden" name="minutes" value={minutes} />
            <SubmitButton variant="outline">{label}</SubmitButton>
          </form>
        ))}
        <form action={action}>
          <input type="hidden" name="mode" value="reset" />
          <SubmitButton variant="ghost">回到真實時間</SubmitButton>
        </form>
      </div>
      <form action={action} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="mode" value="advance" />
        <Label htmlFor="warp-minutes" className="text-sm">
          自訂
        </Label>
        <Input
          id="warp-minutes"
          name="minutes"
          inputMode="numeric"
          placeholder="分鐘"
          className="w-28"
        />
        <SubmitButton variant="outline">快轉</SubmitButton>
      </form>
      <FieldError state={state} name="minutes" />
      <FormMessage state={state} />
    </div>
  );
}

export function RainForm({ current, provider }: { current: number; provider: "mock" | "cwa" }) {
  const [state, action] = useActionState(setRainAction, initialFormState);
  if (provider === "cwa") {
    return (
      <p className="text-muted-foreground text-sm">
        已設定 CWA_API_KEY，使用中央氣象署的實際降雨機率；假降雨機率不會生效。
      </p>
    );
  }
  return (
    <form action={action} className="grid gap-2">
      <div className="flex items-end gap-2">
        <div className="grid gap-1.5">
          <Label htmlFor="probability" className="text-sm">
            降雨機率（%）
          </Label>
          <Input
            id="probability"
            name="probability"
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            defaultValue={state.values?.probability ?? String(current)}
            className="w-28"
          />
        </div>
        <SubmitButton variant="outline" pendingText="設定中…">
          設定並執行排程
        </SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function RunSchedulerForm() {
  const [state, action] = useActionState(runSchedulerAction, initialFormState);
  return (
    <form action={action} className="grid gap-2">
      <SubmitButton variant="outline" pendingText="執行中…" className="w-fit">
        立即執行排程
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function ResetDemoForm() {
  const [state, action] = useActionState(resetDemoDataAction, initialFormState);
  const [confirming, setConfirming] = useState(false);
  return confirming ? (
    <form
      action={action}
      className="border-destructive/40 bg-destructive/5 grid gap-2 rounded-lg border p-3"
    >
      <p className="text-sm">確定要重設？所有借用、揪團、帳號都會回到種子資料，所有人會被登出。</p>
      <div className="flex gap-2">
        <SubmitButton pendingText="重設中…">確定重設</SubmitButton>
        <Button type="button" variant="outline" size="lg" onClick={() => setConfirming(false)}>
          取消
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  ) : (
    <Button variant="destructive" size="lg" className="w-fit" onClick={() => setConfirming(true)}>
      重設 demo 資料
    </Button>
  );
}
