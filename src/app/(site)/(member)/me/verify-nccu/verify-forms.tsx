"use client";

import { useActionState } from "react";
import { Field, FormMessage, SubmitButton } from "@/components/forms";
import { ACCOUNT } from "@/config/rules";
import { initialFormState } from "@/lib/action-state";
import { requestCodeAction, verifyCodeAction } from "./actions";

export function RequestCodeForm({
  defaultEmail,
  resend,
}: {
  defaultEmail?: string;
  resend?: boolean;
}) {
  const [state, action] = useActionState(requestCodeAction, initialFormState);
  const filled = {
    ...state,
    values: state.values ?? (defaultEmail ? { email: defaultEmail } : undefined),
  };
  return (
    <form action={action} className="grid gap-4" noValidate>
      <FormMessage state={state} />
      <Field
        name="email"
        label="政大信箱"
        type="email"
        inputMode="email"
        autoComplete="email"
        placeholder={`學號@${ACCOUNT.NCCU_EMAIL_DOMAIN}`}
        required
        state={filled}
      />
      <SubmitButton
        pendingText="寄送中…"
        variant={resend ? "outline" : "default"}
        className="w-full"
      >
        {resend ? "重新寄驗證碼" : "寄驗證碼"}
      </SubmitButton>
    </form>
  );
}

export function VerifyCodeForm() {
  const [state, action] = useActionState(verifyCodeAction, initialFormState);
  return (
    <form action={action} className="grid gap-4" noValidate>
      <FormMessage state={state} />
      <Field
        name="code"
        label={`${ACCOUNT.VERIFY_CODE_LENGTH} 位數驗證碼`}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d*"
        maxLength={ACCOUNT.VERIFY_CODE_LENGTH}
        className="tabular text-xl tracking-[0.3em]"
        required
        state={state}
      />
      <SubmitButton pendingText="驗證中…" className="w-full">
        確認驗證
      </SubmitButton>
    </form>
  );
}
