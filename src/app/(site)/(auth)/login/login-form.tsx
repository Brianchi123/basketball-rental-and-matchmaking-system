"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Field, FormMessage, SubmitButton } from "@/components/forms";
import { initialFormState } from "@/lib/action-state";
import { loginAction } from "../actions";

export function LoginForm({ next, registerNext }: { next: string; registerNext?: string }) {
  const [state, action] = useActionState(loginAction, initialFormState);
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
        autoComplete="current-password"
        required
        state={state}
      />
      <SubmitButton pendingText="登入中…" className="mt-1 w-full">
        登入
      </SubmitButton>
      <p className="text-muted-foreground text-center text-[15px]">
        還沒有帳號？{" "}
        <Link
          href={registerNext ? `/register?next=${encodeURIComponent(registerNext)}` : "/register"}
          className="text-primary font-medium underline"
        >
          註冊一個
        </Link>
      </p>
    </form>
  );
}
