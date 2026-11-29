import { ShieldAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { getCurrentUser, isAdmin } from "@/lib/auth";
import { isDevToolsEnabled } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { countPendingDamageReports } from "@/server/services/admin";
import { AdminNav } from "./admin-nav";

export const metadata: Metadata = { title: { default: "管理後台", template: "%s｜管理後台" } };

/**
 * 管理後台外框：已登入但非管理者 → 無權限畫面（spec.md §8）。
 * 未登入時交給各 page 的 requireAdmin(路徑) 導向登入，登入後才能回到原本的子頁。
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (user && !isAdmin(user)) {
    return (
      <main className="mx-auto grid w-full max-w-sm gap-4 px-4 pt-12 pb-16 text-center">
        <ShieldAlert className="text-muted-foreground mx-auto size-10" aria-hidden />
        <h1 className="text-xl font-semibold">這裡只有管理者能進來</h1>
        <p className="text-muted-foreground text-[15px]">你的帳號沒有管理後台權限。</p>
        <Link href="/" className={buttonVariants({ variant: "outline", size: "lg" })}>
          回首頁
        </Link>
      </main>
    );
  }
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-4 pb-16">
      {user && (
        <AdminNav
          devTools={isDevToolsEnabled()}
          pendingDamage={await countPendingDamageReports(prisma)}
        />
      )}
      {children}
    </main>
  );
}
