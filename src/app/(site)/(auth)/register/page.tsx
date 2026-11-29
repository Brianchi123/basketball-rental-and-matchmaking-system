import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { safeNextPath } from "@/lib/safe-redirect";
import { AuthShell } from "../auth-shell";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "註冊" };

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const next = safeNextPath((await searchParams).next, "/me");
  if (await getCurrentUser()) redirect(next);

  return (
    <AuthShell title="建立帳號" lead="任何 email 都能註冊。政大學生之後可在個人頁驗證，借球半價。">
      <RegisterForm next={next} />
    </AuthShell>
  );
}
