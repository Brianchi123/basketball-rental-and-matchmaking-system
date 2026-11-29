import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { isDevToolsEnabled } from "@/lib/env";
import { safeNextPath } from "@/lib/safe-redirect";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "@/server/seed/demo-accounts";
import { AuthShell } from "../auth-shell";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "登入" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const rawNext = (await searchParams).next;
  const next = safeNextPath(rawNext);
  if (await getCurrentUser()) redirect(next);

  return (
    <AuthShell title="登入" lead="登入後就能掃碼借球、加入揪團。">
      {/* 沒指定 next 時不傳給註冊頁，讓註冊後走自己的預設（/me） */}
      <LoginForm next={next} registerNext={rawNext ? next : undefined} />
      {isDevToolsEnabled() && (
        <details className="text-muted-foreground mt-10 rounded-lg border px-3 py-2.5 text-sm">
          <summary className="cursor-pointer py-1 font-medium">Demo 帳號</summary>
          <p className="mt-2">
            密碼都是 <code className="text-foreground">{DEMO_PASSWORD}</code>
          </p>
          <ul className="mt-1.5 space-y-1">
            {(["nccu", "general", "warn", "suspended", "admin"] as const).map((k) => (
              <li key={k}>
                {DEMO_ACCOUNTS[k].email} — {DEMO_ACCOUNTS[k].role}
              </li>
            ))}
          </ul>
        </details>
      )}
    </AuthShell>
  );
}
