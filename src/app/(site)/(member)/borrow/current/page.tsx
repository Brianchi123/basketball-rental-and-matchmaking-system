import { CircleCheck, MapPin, PackageOpen, QrCode } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { ballLabel, shortLabel } from "@/lib/court-pins";
import { prisma } from "@/lib/prisma";
import { getCurrentBorrowView, getRecentProblemCancel } from "@/server/services/borrow";
import { BorrowLive, ReborrowForm } from "./borrow-live";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "借用中" };

/** 借用中頁面（FR-4.3）。 */
export default async function CurrentBorrowPage({
  searchParams,
}: {
  searchParams: Promise<{ opened?: string; claimed?: string; problem?: string; slot?: string }>;
}) {
  const user = await requireUser("/borrow/current");
  const sp = await searchParams;
  const at = now();
  const borrow = await getCurrentBorrowView(prisma, user.id, at);
  const slot = (v?: string) => (v && /^\d{1,2}$/.test(v) ? v : null);

  // 剛回報問題：請放回、可改借另一顆
  if (!borrow && sp.problem) {
    const cancelled = await getRecentProblemCancel(prisma, user.id, sp.problem, at);
    if (cancelled) {
      return (
        <div className="mx-auto grid max-w-md gap-5">
          <Banner icon={<PackageOpen className="size-5" aria-hidden />} tone="info">
            {slot(sp.slot) ? `第 ${slot(sp.slot)} 格已開啟，請把球放回去。` : "請把球放回置物櫃。"}
          </Banner>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">已免費取消這次借用</h1>
            <p className="text-muted-foreground mt-1.5 text-[15px]">
              謝謝回報！管理者會檢查這顆球。要不要在 {shortLabel(cancelled.court)} 改借另一顆？
            </p>
          </div>
          <ReborrowForm cancelledBorrowId={cancelled.id} />
          <Link
            href="/"
            className={buttonVariants({ variant: "outline", size: "lg", className: "w-full" })}
          >
            不用了
          </Link>
        </div>
      );
    }
  }

  if (!borrow) {
    return (
      <div className="mx-auto grid max-w-md gap-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">目前沒有借用中的球</h1>
          <p className="text-muted-foreground mt-1.5 text-[15px]">
            到球場的置物櫃，用手機相機掃螢幕上的 QR Code 就能借球。
          </p>
        </div>
        <Link href="/" className={buttonVariants({ size: "lg", className: "w-full" })}>
          <MapPin aria-hidden />
          找有球的球場
        </Link>
        <Link
          href="/scan"
          className={buttonVariants({ variant: "outline", size: "lg", className: "w-full" })}
        >
          <QrCode aria-hidden />
          輸入代碼
        </Link>
      </div>
    );
  }

  const opened = slot(sp.opened);
  const label = shortLabel(borrow.court);
  return (
    <div className="mx-auto grid max-w-md gap-5">
      {opened && (
        <Banner icon={<CircleCheck className="size-5" aria-hidden />} tone="success">
          {sp.claimed ? "保留球領到了！" : "借球成功！"}第 {opened} 格已開啟，請取球。
        </Banner>
      )}
      <div>
        <p className="text-muted-foreground text-sm">{borrow.court.name}</p>
        <h1 className="text-2xl font-semibold tracking-tight">
          借用中 · {ballLabel(borrow.court, borrow.ball.slotNo)}
        </h1>
        <p className="text-muted-foreground mt-1 text-[15px]">
          打完請還回 {label} 置物櫃，掃螢幕上的 QR Code 就能還球。
        </p>
      </div>
      <BorrowLive
        serverNowMs={at.getTime()}
        borrow={{
          id: borrow.id,
          borrowedAtMs: borrow.borrowedAt.getTime(),
          dueAtMs: borrow.dueAt.getTime(),
          problemDeadlineMs: borrow.problemDeadline.getTime(),
          rate: borrow.rateApplied,
        }}
      />
    </div>
  );
}

function Banner({
  icon,
  tone,
  children,
}: {
  icon: React.ReactNode;
  tone: "success" | "info";
  children: React.ReactNode;
}) {
  return (
    <p
      role="status"
      className={`flex items-center gap-2 rounded-xl px-4 py-3 text-[15px] font-medium ${tone === "success" ? "bg-emerald-50 text-emerald-900 ring-1 ring-emerald-700/20" : "bg-sky-50 text-sky-900 ring-1 ring-sky-700/20"}`}
    >
      {icon}
      {children}
    </p>
  );
}
