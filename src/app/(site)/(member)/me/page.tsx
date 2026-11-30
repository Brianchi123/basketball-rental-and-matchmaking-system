import { Award, ChevronRight, CircleAlert, LogOut } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { NccuBadge } from "@/components/nccu-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { BORROW, COUPONS, CREDIT, type CouponType } from "@/config/rules";
import { requireUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import {
  BORROW_STATUS_LABELS,
  GROUP_STATUS_LABELS,
  PAYMENT_TYPE_LABELS,
  type BorrowStatus,
  type GroupStatus,
  type PaymentType,
} from "@/lib/enums";
import { formatDate, formatDateTime, formatNT } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { CREDIT_LEVEL_LABELS, type CreditLevel } from "@/server/services/credit";
import { getBadges } from "@/server/services/badges";
import { getProfile } from "@/server/services/profile";
import { logoutAction } from "../../(auth)/actions";

export const metadata: Metadata = { title: "我的" };

const LEVEL_STYLE: Record<CreditLevel, string> = {
  NORMAL: "text-emerald-700",
  WARNING: "text-amber-700",
  SUSPENDED: "text-destructive",
};

const LEVEL_NOTE: Record<CreditLevel, string | null> = {
  NORMAL: null,
  WARNING: `信用分數低於 ${CREDIT.WARNING_BELOW}，暫時不能替團隊保留球，借球不受影響。準時還球可以加回來。`,
  SUSPENDED: `信用分數低於 ${CREDIT.SUSPEND_BELOW}，暫時不能借球（揪團、回報人潮照常）。停權滿 ${CREDIT.SUSPEND_AUTO_RESTORE_DAYS} 天且沒有欠款，會自動恢復為 ${CREDIT.AUTO_RESTORE_SCORE} 分。`,
};

export default async function MePage() {
  const sessionUser = await requireUser("/me");
  const [p, badges] = await Promise.all([
    getProfile(prisma, sessionUser.id, now()),
    getBadges(prisma, sessionUser.id),
  ]);
  const { user, credit } = p;
  const levelNote = LEVEL_NOTE[credit.level];

  return (
    <div className="grid gap-9">
      <section aria-labelledby="me-title">
        <div className="flex flex-wrap items-center gap-2">
          <h1 id="me-title" className="text-2xl font-semibold tracking-tight break-all">
            {user.nickname}
          </h1>
          {user.isNccuVerified && <NccuBadge />}
        </div>
        <p className="text-muted-foreground mt-1 text-sm break-all">{user.email}</p>

        {!user.isNccuVerified && (
          <Link
            href="/me/verify-nccu"
            className="mt-4 flex min-h-11 items-center justify-between gap-3 rounded-lg border border-sky-700/20 bg-sky-50 px-3.5 py-3 text-sky-900"
          >
            <span className="text-[15px]">
              <span className="font-medium">政大學生？</span>驗證學校信箱，借球半價（每{" "}
              {BORROW.BILLING_UNIT_MIN} 分鐘 {formatNT(BORROW.RATE_NCCU)}）
            </span>
            <ChevronRight className="size-5 shrink-0" aria-hidden />
          </Link>
        )}

        <dl className="mt-5 grid grid-cols-3 divide-x rounded-lg border">
          <div className="px-3 py-3">
            <dt className="text-muted-foreground text-sm">信用分數</dt>
            <dd className="mt-0.5 flex items-baseline gap-1.5">
              <span className="tabular text-2xl font-semibold">{credit.score}</span>
              <span className={`text-sm font-medium ${LEVEL_STYLE[credit.level]}`}>
                {CREDIT_LEVEL_LABELS[credit.level]}
              </span>
            </dd>
          </div>
          <div className="px-3 py-3">
            <dt className="text-muted-foreground text-sm">點數</dt>
            <dd className="mt-0.5">
              <span className="tabular text-2xl font-semibold">{user.points}</span>
              <Link
                href="/rewards"
                className="text-primary -my-3 ml-1 inline-block px-1 py-3 text-sm font-medium underline-offset-4 hover:underline"
              >
                兌換
              </Link>
            </dd>
          </div>
          <div className="px-3 py-3">
            <dt className="text-muted-foreground text-sm">臨時退出</dt>
            <dd className="mt-0.5">
              <span className="tabular text-2xl font-semibold">{user.lateWithdrawCount}</span>
              <span className="text-muted-foreground ml-1 text-sm">次</span>
            </dd>
          </div>
        </dl>
        {levelNote && (
          <p
            className={`mt-3 flex gap-2 text-sm ${credit.level === "SUSPENDED" ? "text-destructive" : "text-amber-800"}`}
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {levelNote}
          </p>
        )}
      </section>

      <section aria-labelledby="badges-title">
        <h2 id="badges-title" className="border-b pb-2 text-lg font-semibold">
          徽章{" "}
          <span className="tabular text-muted-foreground font-normal">
            {badges.filter((b) => b.earned).length} / {badges.length}
          </span>
        </h2>
        <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {badges.map((b) => (
            <li
              key={b.key}
              className={`grid justify-items-center gap-1 rounded-xl border px-2 py-3 text-center ${b.earned ? "border-primary/30 bg-primary/5" : ""}`}
            >
              <Award
                className={`size-7 ${b.earned ? "text-primary" : "text-muted-foreground/50"}`}
                aria-hidden
              />
              <span className={`font-medium ${b.earned ? "" : "text-muted-foreground"}`}>
                {b.label}
                <span className="sr-only">{b.earned ? "（已獲得）" : "（未獲得）"}</span>
              </span>
              <span className="text-muted-foreground text-sm">{b.hint}</span>
              {!b.earned && b.goal > 1 && (
                <span className="text-muted-foreground tabular text-sm">
                  {b.progress} / {b.goal}
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      {p.debts.length > 0 && (
        <section
          aria-labelledby="debts-title"
          className="border-destructive/30 bg-destructive/5 rounded-lg border px-4 py-4"
        >
          <h2 id="debts-title" className="text-destructive font-semibold">
            還有 {formatNT(p.debtTotal)} 未付款
          </h2>
          <p className="text-destructive/90 mt-1 text-sm">付清之前暫時不能借球。</p>
          <ul className="mt-3 grid gap-2">
            {p.debts.map((d) => (
              <li
                key={d.id}
                className="bg-background flex items-center justify-between gap-3 rounded-md border px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="font-medium">{PAYMENT_TYPE_LABELS[d.type as PaymentType]}</p>
                  <p className="text-muted-foreground text-sm">
                    {formatDate(d.createdAt)}
                    {d.status === "FAILED" && " · 上次付款失敗"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="tabular font-semibold">
                    {formatNT(Math.max(0, d.amount - d.discount))}
                  </span>
                  <Link href={`/pay/${d.id}`} className={buttonVariants()}>
                    付款
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Section
        title="優惠券"
        id="coupons"
        empty={p.coupons.length === 0 ? "還沒有優惠券。點數可以到「點數兌換」換折價券。" : null}
      >
        <ul className="divide-y">
          {p.coupons.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 py-3">
              <span className="font-medium">{COUPONS[c.type as CouponType]?.label ?? c.type}</span>
              <span className="text-muted-foreground text-sm">{formatDate(c.expiresAt)} 到期</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section
        title="借用紀錄"
        id="borrows"
        empty={p.borrows.length === 0 ? "還沒借過球。到球場掃置物櫃上的 QR Code 就能借。" : null}
      >
        <ul className="divide-y">
          {p.borrows.map((b) => (
            <li key={b.id} className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-medium">
                  {b.court.name}
                  <span className="text-muted-foreground ml-2 text-sm font-normal">
                    第 {b.ball.slotNo} 格
                  </span>
                </p>
                <p className="text-muted-foreground text-sm">{formatDateTime(b.borrowedAt)}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className={`text-sm font-medium ${b.status === "ACTIVE" ? "text-primary" : ""}`}>
                  {BORROW_STATUS_LABELS[b.status as BorrowStatus]}
                  {b.isOverdue && <span className="text-destructive"> · 逾期</span>}
                </p>
                {b.fee != null && (
                  <p className="tabular text-muted-foreground text-sm">{formatNT(b.fee)}</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="揪團紀錄" id="groups" empty={p.groups.length === 0 ? "還沒參加揪團。" : null}>
        <ul className="divide-y">
          {p.groups.map((g) => (
            <li key={g.id}>
              <Link
                href={`/groups/${g.id}`}
                className="flex min-h-11 items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="font-medium">
                    {g.court.name}
                    {g.isOrganizer && (
                      <span className="text-muted-foreground ml-2 text-sm font-normal">發起人</span>
                    )}
                  </p>
                  <p className="text-muted-foreground text-sm">{formatDateTime(g.startAt)}</p>
                </div>
                <span className="shrink-0 text-sm">
                  {g.memberStatus === "WAITLISTED"
                    ? "場邊報隊中"
                    : GROUP_STATUS_LABELS[g.status as GroupStatus]}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <form action={logoutAction}>
        <Button type="submit" variant="outline" size="lg" className="w-full">
          <LogOut aria-hidden />
          登出
        </Button>
      </form>
    </div>
  );
}

function Section({
  title,
  id,
  empty,
  children,
}: {
  title: string;
  id: string;
  empty: string | null;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="border-b pb-2 text-lg font-semibold">
        {title}
      </h2>
      {empty ? <p className="text-muted-foreground py-4 text-[15px]">{empty}</p> : children}
    </section>
  );
}
