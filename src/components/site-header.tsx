import { Basketball, CircleUserRound, QrCode, Timer } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { getCurrentUser, isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveBorrow } from "@/server/services/borrow";

export async function SiteHeader() {
  const user = await getCurrentUser();
  const borrowing = user ? await getActiveBorrow(prisma, user.id) : null;
  return (
    <header className="bg-background/95 sticky top-0 z-40 border-b backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-3 px-4">
        <Link href="/" className="flex min-h-11 items-center gap-2 font-semibold tracking-tight">
          <Basketball className="text-primary size-6" aria-hidden />
          <span>球場籃球</span>
        </Link>
        <nav aria-label="帳號" className="flex min-w-0 items-center gap-1">
          {/* 相機掃不到 QR 時的備案入口（FR-3.6），任何頁面都找得到 */}
          <Link
            href="/scan"
            aria-label="輸入置物櫃代碼"
            title="輸入置物櫃代碼"
            className={buttonVariants({ variant: "ghost", size: "icon" })}
          >
            <QrCode aria-hidden />
          </Link>
          {borrowing && (
            <Link
              href="/borrow/current"
              className={buttonVariants({
                variant: "outline",
                className: "border-primary/40 text-primary bg-primary/5",
              })}
            >
              <Timer aria-hidden />
              借用中
            </Link>
          )}
          {isAdmin(user) && (
            <Link href="/admin" className={buttonVariants({ variant: "ghost" })}>
              後台
            </Link>
          )}
          {user ? (
            <Link
              href="/me"
              className={buttonVariants({ variant: "ghost", className: "max-w-36" })}
            >
              <CircleUserRound aria-hidden />
              <span className="truncate">{user.nickname}</span>
            </Link>
          ) : (
            <Link href="/login" className={buttonVariants({ variant: "default" })}>
              登入
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
