"use client";

import { CircleCheck, TriangleAlert } from "lucide-react";
import { useActionState, useState } from "react";
import { FormMessage, SubmitButton } from "@/components/forms";
import { Label } from "@/components/ui/label";
import { KIOSK } from "@/config/rules";
import { initialFormState } from "@/lib/action-state";
import { confirmBorrowAction, confirmReturnAction } from "./actions";

export function ConfirmBorrowForm({ token, label }: { token: string; label: string }) {
  const [state, action] = useActionState(confirmBorrowAction, initialFormState);
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="token" value={token} />
      <FormMessage state={state} />
      <SubmitButton pendingText="開格中…" className="w-full">
        {label}
      </SubmitButton>
    </form>
  );
}

export function ConfirmReturnForm({ token }: { token: string }) {
  const [state, action] = useActionState(confirmReturnAction, initialFormState);
  const [condition, setCondition] = useState(state.values?.condition ?? "");
  const conditionError = state.fieldErrors?.condition;
  const descError = state.fieldErrors?.description;

  const option = (
    value: "NORMAL" | "DAMAGED",
    title: string,
    hint: string,
    Icon: typeof CircleCheck,
  ) => (
    <label
      className={`has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-ring/50 flex min-h-16 cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 transition-colors has-[:focus-visible]:ring-3`}
    >
      <input
        type="radio"
        name="condition"
        value={value}
        checked={condition === value}
        onChange={() => setCondition(value)}
        className="accent-primary mt-1 size-4"
      />
      <span className="grid gap-0.5">
        <span className="flex items-center gap-1.5 font-medium">
          <Icon className="size-4" aria-hidden />
          {title}
        </span>
        <span className="text-muted-foreground text-sm">{hint}</span>
      </span>
    </label>
  );

  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="token" value={token} />
      <FormMessage state={state} />
      <fieldset
        className="grid gap-2"
        aria-describedby={conditionError ? "condition-error" : undefined}
      >
        <legend className="mb-2 text-[15px] font-medium">球的狀況</legend>
        {option("NORMAL", "正常", "沒有破損、氣夠", CircleCheck)}
        {option("DAMAGED", "有損壞", "漏氣、破皮、變形等，管理者會檢查", TriangleAlert)}
        {conditionError && (
          <p id="condition-error" className="text-destructive text-sm">
            {conditionError}
          </p>
        )}
      </fieldset>
      {condition === "DAMAGED" && (
        <div className="grid gap-1.5">
          <Label htmlFor="description" className="text-[15px]">
            哪裡壞了？
          </Label>
          <textarea
            id="description"
            name="description"
            rows={3}
            maxLength={KIOSK.DESCRIPTION_MAX_LENGTH}
            defaultValue={state.values?.description}
            aria-invalid={descError ? true : undefined}
            aria-describedby={descError ? "description-error" : undefined}
            className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive rounded-lg border px-3 py-2 text-base outline-none focus-visible:ring-3"
            placeholder="例：右側有一道裂痕"
          />
          {descError && (
            <p id="description-error" className="text-destructive text-sm">
              {descError}
            </p>
          )}
        </div>
      )}
      <SubmitButton pendingText="開格中…" className="w-full">
        確認還球
      </SubmitButton>
    </form>
  );
}
