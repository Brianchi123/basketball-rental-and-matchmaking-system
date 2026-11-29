import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { NccuBadge } from "@/components/nccu-badge";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { listUsers } from "@/server/services/admin";
import { CREDIT_LEVEL_LABELS, type CreditLevel } from "@/server/services/credit";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "使用者" };

const LEVEL_TONE: Record<CreditLevel, string> = {
  NORMAL: "text-[oklch(0.42_0.12_152)]",
  WARNING: "text-amber-700",
  SUSPENDED: "text-destructive",
};

/** 使用者管理（FR-12.5）：信用低的排前面。 */
export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await requireAdmin("/admin/users");
  const q = ((await searchParams).q ?? "").slice(0, 50);
  const users = await listUsers(prisma, q);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <h1 className="text-2xl font-semibold tracking-tight">使用者</h1>
      <form className="flex flex-wrap gap-2" role="search">
        <Input
          name="q"
          defaultValue={q}
          placeholder="暱稱或 email"
          aria-label="搜尋使用者"
          className="max-w-xs"
        />
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          搜尋
        </button>
      </form>
      <ul className="divide-y rounded-xl border">
        {users.map((u) => (
          <li key={u.id}>
            <Link
              href={`/admin/users/${u.id}`}
              className="hover:bg-muted/50 flex min-h-14 items-center gap-3 px-4 py-2.5"
            >
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5 font-medium">
                  {u.nickname}
                  {u.isNccuVerified && <NccuBadge />}
                  {u.role === "ADMIN" && (
                    <span className="bg-muted rounded px-1.5 text-xs">管理者</span>
                  )}
                </p>
                <p className="text-muted-foreground truncate text-sm">{u.email}</p>
              </div>
              <div className="text-right text-sm">
                <p className={LEVEL_TONE[u.level]}>
                  <span className="tabular text-base font-semibold">{u.creditScore}</span>{" "}
                  {CREDIT_LEVEL_LABELS[u.level]}
                </p>
                {u.unpaidCount > 0 && <p className="text-destructive">欠款 {u.unpaidCount} 筆</p>}
              </div>
              <ChevronRight className="text-muted-foreground size-4" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
