import { CircleCheck, PackageOpen } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { COUPONS, type CouponType } from "@/config/rules";
import { requireUser } from "@/lib/auth";
import { shortLabel } from "@/lib/court-pins";
import { now } from "@/lib/clock";
import { PAYMENT_TYPE_LABELS, type PaymentType } from "@/lib/enums";
import { formatDateTime, formatNT, formatTime } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { getPaymentForUser } from "@/server/services/payment";
import { PayForm } from "./pay-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "付款", robots: { index: false } };

/** 模擬付款頁（FR-5.3）：只有本人能看。 */
export default async function PayPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ returned?: string; done?: string }>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const user = await requireUser(`/pay/${id}`);
  const p = await getPaymentForUser(prisma, id, user.id, now());
  if (!p) notFound();

  const slotParam = sp.returned && /^\d{1,2}$/.test(sp.returned) ? Number(sp.returned) : null;
  const b = p.borrow;
  const payable = Math.max(0, p.amount - p.discount);
  const rewards = p.rewards;
  const rewardText =
    rewards && (rewards.credit !== 0 || rewards.points !== 0)
      ? [
          rewards.credit !== 0 && `信用分數 ${rewards.credit > 0 ? "+" : ""}${rewards.credit}`,
          rewards.points > 0 && `點數 +${rewards.points}`,
        ]
          .filter(Boolean)
          .join("、") + (rewards.credit < 0 ? "（逾期歸還）" : "（準時歸還）")
      : null;
  const where = b ? `${shortLabel(b.court)} 第 ${b.ball.slotNo} 格` : null;

  return (
    <div className="mx-auto grid max-w-md gap-5">
      {/* 剛還球、尚未付款：提醒把球放進去（付款失敗後不再顯示，避免過時） */}
      {slotParam != null && p.status === "PENDING" && (
        <div
          role="status"
          className="grid gap-1 rounded-xl bg-sky-50 px-4 py-3 text-sky-900 ring-1 ring-sky-700/20"
        >
          <p className="flex items-center gap-2 text-[15px] font-medium">
            <PackageOpen className="size-5" aria-hidden />第 {slotParam}{" "}
            格已開啟，請放入球並關上格門。
          </p>
          {rewardText && <p className="pl-7 text-sm">{rewardText}</p>}
        </div>
      )}

      {p.status === "PAID" ? (
        <div className="grid gap-4">
          <div className="flex items-center gap-3">
            <div className="grid size-11 place-items-center rounded-full bg-emerald-50 text-emerald-700">
              <CircleCheck className="size-6" aria-hidden />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">
                {b?.returnedAt ? "球還好了，付款完成" : sp.done ? "付款完成" : "這筆已付款"}
              </h1>
              <p className="text-muted-foreground text-sm">
                {p.paidAt && formatDateTime(p.paidAt)} · {formatNT(payable)}
                {p.coupon && `（已用 ${COUPONS[p.coupon.type as CouponType]?.label}）`}
              </p>
            </div>
          </div>
          {(where || rewardText) && (
            <ul className="grid gap-1.5 rounded-xl border px-4 py-3 text-[15px]">
              {where && <li>已放回 {where}，記得關上格門</li>}
              {rewardText && <li>{rewardText}</li>}
            </ul>
          )}
          {sp.done && <p className="text-[15px]">謝謝！下次打球再見。</p>}
          <Link href="/" className={buttonVariants({ size: "lg", className: "w-full" })}>
            回地圖
          </Link>
          <Link
            href="/me"
            className={buttonVariants({ variant: "outline", size: "lg", className: "w-full" })}
          >
            查看我的紀錄
          </Link>
        </div>
      ) : (
        <>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              付款 · {PAYMENT_TYPE_LABELS[p.type as PaymentType]}
            </h1>
            {p.status === "FAILED" && (
              <p className="text-destructive mt-1 text-sm">上次付款失敗，這筆目前列為欠款。</p>
            )}
          </div>

          {b && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border px-4 py-3 text-[15px]">
              <dt className="text-muted-foreground">球場</dt>
              <dd className="text-right">{b.court.name}</dd>
              <dt className="text-muted-foreground">借用時間</dt>
              <dd className="tabular text-right">
                {formatTime(b.borrowedAt)}–{b.returnedAt && formatTime(b.returnedAt)}
              </dd>
              {p.units != null && (
                <>
                  <dt className="text-muted-foreground">計費</dt>
                  <dd className="tabular text-right">
                    {p.units} 單位 × {formatNT(b.rateApplied)}
                  </dd>
                </>
              )}
              <dt className="text-muted-foreground">小計</dt>
              <dd className="tabular text-right font-semibold">{formatNT(p.amount)}</dd>
            </dl>
          )}

          <PayForm
            paymentId={p.id}
            amount={p.amount}
            rate={b && p.type === "RENTAL" ? b.rateApplied : null}
            coupons={p.coupons.map((c) => ({
              id: c.id,
              type: c.type,
              expiresAtMs: c.expiresAt.getTime(),
            }))}
          />
          <p className="text-muted-foreground text-center text-sm">
            這是模擬付款頁，不會連到任何真實金流。
          </p>
        </>
      )}
    </div>
  );
}
