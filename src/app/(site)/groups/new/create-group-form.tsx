"use client";

import { ShieldCheck } from "lucide-react";
import { useActionState, useEffect, useRef } from "react";
import { FormMessage, SubmitButton } from "@/components/forms";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GROUP, GROUP_LEVEL_LABELS, GROUP_LEVELS, RESERVATION } from "@/config/rules";
import { type FormState, initialFormState } from "@/lib/action-state";
import { createGroupAction } from "../actions";

const selectClass =
  "border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive h-11 w-full rounded-lg border px-3 text-base outline-none focus-visible:ring-3";

function Err({ state, name }: { state: FormState; name: string }) {
  const e = state.fieldErrors?.[name];
  return e ? (
    <p id={`${name}-error`} className="text-destructive text-sm">
      {e}
    </p>
  ) : null;
}

const durationLabel = (min: number) => `${min / 60} 小時`;

export function CreateGroupForm({
  courts,
  defaultCourt,
  defaultStart,
  minStart,
  maxStart,
}: {
  courts: Array<{ code: string; name: string }>;
  defaultCourt: string;
  defaultStart: string;
  minStart: string;
  maxStart: string;
}) {
  const [state, action] = useActionState(createGroupAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  const errorCount = Object.keys(state.fieldErrors ?? {}).length;

  // 送出失敗時把焦點與畫面帶到第一個有問題的欄位（手機上錯誤常在畫面外）
  useEffect(() => {
    if (state.status !== "error") return;
    const first = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (first) {
      first.focus({ preventScroll: true });
      first.scrollIntoView({ block: "center", behavior: "smooth" });
    } else {
      formRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }, [state]);
  const v = state.values;
  const invalid = (n: string) =>
    state.fieldErrors?.[n] ? { "aria-invalid": true, "aria-describedby": `${n}-error` } : {};

  return (
    <form ref={formRef} action={action} className="mt-6 grid gap-5" noValidate>
      <FormMessage state={state} />

      <div className="grid gap-1.5">
        <Label htmlFor="courtCode" className="text-[15px]">
          球場
        </Label>
        <select
          id="courtCode"
          name="courtCode"
          defaultValue={v?.courtCode ?? defaultCourt}
          className={selectClass}
          {...invalid("courtCode")}
        >
          <option value="">選擇球場</option>
          {courts.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
        <Err state={state} name="courtCode" />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="startAt" className="text-[15px]">
          開始時間
        </Label>
        <Input
          id="startAt"
          name="startAt"
          type="datetime-local"
          step={300}
          min={minStart}
          max={maxStart}
          defaultValue={v?.startAt ?? defaultStart}
          {...invalid("startAt")}
        />
        <p className="text-muted-foreground text-sm">
          最遠可以揪 {GROUP.MAX_DAYS_AHEAD} 天後的團。
        </p>
        <Err state={state} name="startAt" />
      </div>

      <fieldset className="grid gap-1.5">
        <legend className="mb-1 text-[15px] font-medium">預計時長</legend>
        <div className="grid grid-cols-4 gap-2">
          {GROUP.DURATION_OPTIONS_MIN.map((min) => (
            <label
              key={min}
              className="has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-ring/50 flex min-h-11 cursor-pointer items-center justify-center rounded-lg border text-[15px] has-[:focus-visible]:ring-3"
            >
              <input
                type="radio"
                name="durationMin"
                value={min}
                defaultChecked={(v?.durationMin ?? "120") === String(min)}
                className="sr-only"
              />
              {durationLabel(min)}
            </label>
          ))}
        </div>
        <Err state={state} name="durationMin" />
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="targetPlayers" className="text-[15px]">
            目標人數（含自己）
          </Label>
          <Input
            id="targetPlayers"
            name="targetPlayers"
            type="number"
            inputMode="numeric"
            min={GROUP.MIN_PLAYERS}
            max={GROUP.MAX_PLAYERS}
            defaultValue={v?.targetPlayers ?? "4"}
            {...invalid("targetPlayers")}
          />
          <Err state={state} name="targetPlayers" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="level" className="text-[15px]">
            程度
          </Label>
          <select
            id="level"
            name="level"
            defaultValue={v?.level ?? "CASUAL"}
            className={selectClass}
            {...invalid("level")}
          >
            {GROUP_LEVELS.map((l) => (
              <option key={l} value={l}>
                {GROUP_LEVEL_LABELS[l]}
              </option>
            ))}
          </select>
          <Err state={state} name="level" />
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="note" className="text-[15px]">
          備註（選填）
        </Label>
        <textarea
          id="note"
          name="note"
          rows={3}
          maxLength={GROUP.NOTE_MAX_LENGTH}
          defaultValue={v?.note}
          placeholder="例：打半場 3v3，歡迎新朋友"
          className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 rounded-lg border px-3 py-2 text-base outline-none focus-visible:ring-3"
          {...invalid("note")}
        />
        <Err state={state} name="note" />
      </div>

      {/* FR-7.1：勾選框旁必須顯示的說明 */}
      <label className="has-[:checked]:border-primary has-[:checked]:bg-primary/5 flex cursor-pointer gap-3 rounded-xl border px-3.5 py-3">
        <input
          type="checkbox"
          name="wantReserve"
          defaultChecked={v?.wantReserve === "on"}
          className="accent-primary mt-1 size-5 shrink-0"
        />
        <span className="grid gap-1">
          <span className="flex items-center gap-1.5 font-medium">
            <ShieldCheck className="size-4" aria-hidden />
            希望保留球
          </span>
          <span className="text-muted-foreground text-sm">
            系統會在開打前 {RESERVATION.OPEN_BEFORE_MIN} 分鐘嘗試替團隊保留 1 顆球，保留到開打後{" "}
            {RESERVATION.HOLD_AFTER_MIN} 分鐘。需已成團、發起人信用 ≥ {RESERVATION.MIN_CREDIT}
            ，且屆時該場地仍有球；提早很多天揪的團無法事先保留，不保證成功。
          </span>
        </span>
      </label>

      {errorCount > 0 && (
        <p role="alert" className="text-destructive text-sm">
          有 {errorCount} 個欄位需要修正，請看上方標紅的地方。
        </p>
      )}

      <SubmitButton pendingText="建立中…" className="w-full">
        發起揪團
      </SubmitButton>
    </form>
  );
}
