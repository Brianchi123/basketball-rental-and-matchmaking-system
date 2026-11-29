import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireAdmin } from "@/lib/auth";
import { now } from "@/lib/clock";
import { BORROW_STATUS_LABELS, type BorrowStatus } from "@/lib/enums";
import { formatDateTime, formatNT, formatTime } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { searchBorrows } from "@/server/services/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "借用紀錄" };

/** 借用紀錄（FR-12.4）：可搜尋暱稱、球編號、日期。 */
export default async function AdminBorrowsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; date?: string }>;
}) {
  await requireAdmin("/admin/borrows");
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 50);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date : undefined;
  const borrows = await searchBorrows(prisma, { q, date, at: now() });

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <h1 className="text-2xl font-semibold tracking-tight">借用紀錄</h1>
      <form className="flex flex-wrap items-end gap-2" role="search">
        <label className="grid flex-1 gap-1 text-sm">
          暱稱或球編號
          <Input name="q" defaultValue={q} placeholder="例：阿凱、B-C08-03" className="min-w-48" />
        </label>
        <label className="grid gap-1 text-sm">
          日期
          <Input name="date" type="date" defaultValue={date} className="w-44" />
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          搜尋
        </button>
        {(q || date) && (
          <Link href="/admin/borrows" className={buttonVariants({ variant: "ghost" })}>
            清除
          </Link>
        )}
      </form>

      <p className="text-muted-foreground text-sm">
        {borrows.length === 0
          ? "找不到符合的紀錄"
          : `${borrows.length} 筆${borrows.length === 100 ? "（只顯示最近 100 筆）" : ""}`}
      </p>
      {borrows.length > 0 && (
        <ul className="divide-y rounded-xl border">
          {borrows.map((b) => (
            <li
              key={b.id}
              className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 py-3"
            >
              <div className="min-w-0">
                <p className="font-medium">
                  <Link
                    href={`/admin/users/${b.user.id}`}
                    className="underline-offset-4 hover:underline"
                  >
                    {b.user.nickname}
                  </Link>
                  <span className="text-muted-foreground tabular ml-2 text-sm font-normal">
                    {b.ball.code} · {b.court.name}
                  </span>
                </p>
                <p className="text-muted-foreground tabular text-sm">
                  {formatDateTime(b.borrowedAt)}
                  {b.returnedAt && ` → ${formatTime(b.returnedAt)}`}
                </p>
              </div>
              <div className="text-right text-sm">
                <p className="font-medium">
                  {BORROW_STATUS_LABELS[b.status as BorrowStatus]}
                  {b.isOverdue && <span className="text-destructive"> · 逾期</span>}
                  {b.returnCondition === "DAMAGED" && (
                    <span className="text-amber-700"> · 回報損壞</span>
                  )}
                </p>
                {b.fee != null && (
                  <p className="tabular text-muted-foreground">{formatNT(b.fee)}</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
