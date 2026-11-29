import { CircleAlert, Clock, KeyRound, MapPin, QrCode, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { BORROW } from "@/config/rules";
import { requireUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { shortLabel } from "@/lib/court-pins";
import { formatNT, formatTime } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { decideScanAction } from "@/server/services/borrow";
import { inspectToken } from "@/server/services/kiosk";
import { billingUnits, dueAtFor, overdueMinutes, rentalFee } from "@/server/services/pricing";
import { ConfirmBorrowForm, ConfirmReturnForm } from "./scan-forms";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "掃碼借還球", robots: { index: false } };

const MIN = 60_000;

/** 掃碼落地頁（FR-3.3、3.4）：依使用者狀況進入還球／領取保留球／借球。 */
export default async function ScanPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await requireUser(`/k/${token}`);
  const at = now();
  const t = await inspectToken(prisma, token, at);

  if (!t.ok) {
    return (
      <Shell icon={<QrCode className="size-6" aria-hidden />} title="QR Code 已失效，請重新掃描">
        <p className="text-muted-foreground text-[15px]">
          {t.problem === "USED"
            ? "這個 QR Code 已經被使用過了。"
            : t.problem === "EXPIRED"
              ? "QR Code 每 30 秒更新、60 秒內有效，請掃置物櫃螢幕上最新的那一個。"
              : "找不到這個 QR Code。"}
        </p>
        <Link
          href="/scan"
          className={buttonVariants({ variant: "outline", size: "lg", className: "w-full" })}
        >
          <KeyRound aria-hidden />
          改用 6 碼代碼
        </Link>
      </Shell>
    );
  }

  const court = t.court;
  const label = shortLabel(court);
  const decision = await decideScanAction(prisma, user.id, court.id);

  if (decision.kind === "WRONG_COURT") {
    return (
      <Shell
        icon={<MapPin className="size-6" aria-hidden />}
        title={`請到 ${decision.borrow.court.name} 還球`}
      >
        <p className="text-muted-foreground text-[15px]">
          你手上的球（{decision.borrow.ball.code}）是在 {shortLabel(decision.borrow.court)}{" "}
          借的，要還回同一個置物櫃。 這裡是 {court.name}。
        </p>
        <Link
          href={`/?court=${decision.borrow.court.code}`}
          className={buttonVariants({ size: "lg", className: "w-full" })}
        >
          <MapPin aria-hidden />
          在地圖上看 {shortLabel(decision.borrow.court)}
        </Link>
      </Shell>
    );
  }

  if (decision.kind === "RETURN") {
    const b = decision.borrow;
    const fee = rentalFee(b.borrowedAt, at, b.rateApplied);
    const elapsedMin = Math.max(0, Math.floor((at.getTime() - b.borrowedAt.getTime()) / MIN));
    const lateMin = Math.ceil(overdueMinutes(b.dueAt, at));
    return (
      <Shell title={`在 ${label} 還球`} subtitle={court.name}>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border px-4 py-3 text-[15px]">
          <dt className="text-muted-foreground">球</dt>
          <dd className="text-right font-medium">{b.ball.code}</dd>
          <dt className="text-muted-foreground">借用時間</dt>
          <dd className="tabular text-right">
            {formatTime(b.borrowedAt)} 起，
            {Math.floor(elapsedMin / 60) > 0 && `${Math.floor(elapsedMin / 60)} 小時 `}
            {elapsedMin % 60} 分
          </dd>
          <dt className="text-muted-foreground">費用</dt>
          <dd className="tabular text-right font-semibold">
            {formatNT(fee)}
            <span className="text-muted-foreground ml-1 text-sm font-normal">
              （{billingUnits(at.getTime() - b.borrowedAt.getTime())} × {formatNT(b.rateApplied)}）
            </span>
          </dd>
        </dl>
        {lateMin > 0 && (
          <p className="text-destructive flex gap-2 text-sm">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            已逾期 {lateMin} 分鐘，還球後會扣信用分數。
          </p>
        )}
        <ConfirmReturnForm token={token} />
      </Shell>
    );
  }

  // 借球或領取保留球
  const claiming = decision.kind === "CLAIM";
  const check = decision.eligibility;
  if (!check.ok) {
    const fix =
      check.error === "HAS_DEBT" ? (
        <Link href="/me" className={buttonVariants({ size: "lg", className: "w-full" })}>
          去付款
        </Link>
      ) : check.error === "NO_BALL" ? (
        <Link
          href={`/?court=${court.code}`}
          className={buttonVariants({ size: "lg", className: "w-full" })}
        >
          <MapPin aria-hidden />
          看附近有球的球場
        </Link>
      ) : check.error === "SUSPENDED" ? (
        <Link
          href="/me"
          className={buttonVariants({ variant: "outline", size: "lg", className: "w-full" })}
        >
          查看信用分數
        </Link>
      ) : null;
    return (
      <Shell
        icon={<CircleAlert className="size-6" aria-hidden />}
        title="現在不能借球"
        tone="error"
      >
        <p className="text-[15px]">{check.message}</p>
        {fix}
      </Shell>
    );
  }

  const dueAt = dueAtFor(at);
  return (
    <Shell title={claiming ? `領取保留球 · ${label}` : `在 ${label} 借球`} subtitle={court.name}>
      {claiming && (
        <p className="flex gap-2 rounded-xl bg-sky-50 px-3.5 py-3 text-[15px] text-sky-900">
          <ShieldCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
          你的揪團在這裡保留了一顆球，由你領取並負責歸還。
        </p>
      )}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border px-4 py-3 text-[15px]">
        <dt className="text-muted-foreground">費率</dt>
        <dd className="text-right">
          <span className="font-semibold">
            每 {BORROW.BILLING_UNIT_MIN} 分鐘 {formatNT(decision.rate)}
          </span>
          <span className="text-muted-foreground block text-sm">
            {decision.rate === BORROW.RATE_NCCU
              ? `政大會員半價（一般 ${formatNT(BORROW.RATE_GENERAL)}）`
              : `政大會員 ${formatNT(BORROW.RATE_NCCU)}`}
          </span>
        </dd>
        <dt className="text-muted-foreground">借用上限</dt>
        <dd className="text-right">{BORROW.MAX_BORROW_MIN / 60} 小時</dd>
        <dt className="text-muted-foreground">預計到期</dt>
        <dd className="tabular text-right font-semibold">{formatTime(dueAt)}</dd>
        <dt className="text-muted-foreground">歸還地點</dt>
        <dd className="text-right">{label} 這個置物櫃</dd>
      </dl>
      <p className="text-muted-foreground flex gap-2 text-sm">
        <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
        逾期仍會計費並扣信用分數。拿到球 {BORROW.PROBLEM_REPORT_GRACE_MIN}{" "}
        分鐘內發現有問題，可以免費取消。
      </p>
      <ConfirmBorrowForm token={token} label={claiming ? "確認領取" : "確認借球"} />
    </Shell>
  );
}

function Shell({
  title,
  subtitle,
  icon,
  tone,
  children,
}: {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  tone?: "error";
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto grid max-w-md gap-5">
      <div>
        {icon && (
          <div
            className={`mb-3 grid size-11 place-items-center rounded-full ${tone === "error" ? "bg-destructive/10 text-destructive" : "bg-muted"}`}
          >
            {icon}
          </div>
        )}
        <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
        {subtitle && <p className="text-muted-foreground mt-0.5 text-[15px]">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}
