import { Basketball, CircleUserRound, QrCode, Timer, Users } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { getCurrentUser, isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveBorrow } from "@/server/services/borrow";
import { countUnread } from "@/server/services/notification";
import { NotificationBell } from "@/components/notification-bell";

export async function SiteHeader() {
  const user = await getCurrentUser();
  const [borrowing, unread] = user
    ? await Promise.all([getActiveBorrow(prisma, user.id), countUnread(prisma, user.id)])
    : [null, 0];
  return (
    <header className="bg-background/95 sticky top-0 z-40 border-b backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-2 px-4">
        <Link
          href="/"
          className="flex min-h-11 shrink-0 items-center gap-2 font-semibold tracking-tight"
        >
          <Basketball className="text-primary size-6" aria-hidden />
          {/* 很窄的螢幕只留圖示，把空間留給操作（有「借用中」時多一顆按鈕，400px 以下就收起） */}
          <span className={borrowing ? "max-[399px]:sr-only" : "max-[359px]:sr-only"}>
            球場籃球
          </span>
        </Link>
        <nav aria-label="主選單" className="flex min-w-0 items-center gap-0.5">
          <Link
            href="/groups"
            className={buttonVariants({ variant: "ghost", className: "px-2.5" })}
          >
            <Users aria-hidden className="max-sm:hidden" />
            揪團
          </Link>
          {/* 相機掃不到 QR 時的備案入口（FR-3.6），任何頁面都找得到 */}
          <Link
            href="/scan"
            aria-label="輸入置物櫃代碼"
            title="輸入置物櫃代碼"
            className={buttonVariants({ variant: "ghost", size: "icon" })}
          >
            <QrCode aria-hidden />
          </Link>
          {user && <NotificationBell initialCount={unread} />}
          {borrowing && (
            <Link
              href="/borrow/current"
              className={buttonVariants({
                variant: "outline",
                className: "border-primary/40 text-primary bg-primary/5 px-2.5",
              })}
            >
              <Timer aria-hidden />
              借用中
            </Link>
          )}
          {isAdmin(user) && (
            <Link
              href="/admin"
              className={buttonVariants({ variant: "ghost", className: "px-2.5" })}
            >
              後台
            </Link>
          )}
          {user ? (
            <Link
              href="/me"
              aria-label={`我的（${user.nickname}）`}
              className={buttonVariants({ variant: "ghost", className: "max-w-36 px-2.5" })}
            >
              <CircleUserRound aria-hidden />
              {/* 手機上只顯示圖示，平板以上才顯示暱稱 */}
              <span className="truncate max-sm:sr-only">{user.nickname}</span>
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
