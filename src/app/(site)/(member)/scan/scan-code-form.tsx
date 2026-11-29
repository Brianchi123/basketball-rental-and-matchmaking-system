"use client";

import { useActionState } from "react";
import { Field, FormMessage, SubmitButton } from "@/components/forms";
import { KIOSK } from "@/config/rules";
import { initialFormState } from "@/lib/action-state";
import { submitShortCodeAction } from "./actions";

export function ScanCodeForm() {
  const [state, action] = useActionState(submitShortCodeAction, initialFormState);
  return (
    <form action={action} className="grid gap-4" noValidate>
      <FormMessage state={state} />
      <Field
        name="code"
        label={`${KIOSK.SHORT_CODE_LENGTH} 位數代碼`}
        inputMode="numeric"
        autoComplete="off"
        pattern="\d*"
        maxLength={KIOSK.SHORT_CODE_LENGTH}
        className="tabular h-14 text-center font-mono text-2xl tracking-[0.4em]"
        autoFocus
        required
        state={state}
      />
      <SubmitButton pendingText="查詢中…" className="w-full">
        下一步
      </SubmitButton>
    </form>
  );
}
