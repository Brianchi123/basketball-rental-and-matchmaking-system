"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Field, FormMessage, SubmitButton } from "@/components/forms";
import { ACCOUNT } from "@/config/rules";
import { initialFormState } from "@/lib/action-state";
import { registerAction } from "../actions";

export function RegisterForm({ next }: { next: string }) {
  const [state, action] = useActionState(registerAction, initialFormState);
  return (
    <form action={action} className="grid gap-5" noValidate>
      <input type="hidden" name="next" value={next} />
      <FormMessage state={state} />
      <Field
        name="email"
        label="Email"
        type="email"
        autoComplete="email"
        inputMode="email"
        required
        state={state}
      />
      <Field
        name="password"
        label="密碼"
        type="password"
        autoComplete="new-password"
        hint={`至少 ${ACCOUNT.PASSWORD_MIN_LENGTH} 碼`}
        required
        state={state}
      />
      <Field
        name="nickname"
        label="暱稱"
        autoComplete="nickname"
        maxLength={ACCOUNT.NICKNAME_MAX_LENGTH}
        hint={`${ACCOUNT.NICKNAME_MIN_LENGTH}–${ACCOUNT.NICKNAME_MAX_LENGTH} 個字。球友只會看到你的暱稱，看不到 email。`}
        required
        state={state}
      />
      <SubmitButton pendingText="建立中…" className="mt-1 w-full">
        建立帳號
      </SubmitButton>
      <p className="text-muted-foreground text-center text-[15px]">
        已經有帳號？{" "}
        <Link
          href={`/login?next=${encodeURIComponent(next)}`}
          className="text-primary font-medium underline"
        >
          登入
        </Link>
      </p>
    </form>
  );
}
