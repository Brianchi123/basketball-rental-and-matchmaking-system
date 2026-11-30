import type { Metadata } from "next";
import { COUPONS, POINTS, type CouponType } from "@/config/rules";
import { requireUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { POINT_TRANSACTION_TYPE_LABELS, type PointTransactionType } from "@/lib/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { getRewards } from "@/server/services/rewards";
import { RedeemList } from "./redeem-list";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "點數兌換" };

/** 點數兌換（FR-10.2）：點數、兌換項目、我的優惠券、點數紀錄。 */
export default async function RewardsPage() {
  const user = await requireUser("/rewards");
  await ensureClockSynced();
  const r = await getRewards(prisma, user.id, now());

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">點數兌換</h1>
        <p className="mt-3 flex items-baseline gap-1.5">
          <span className="tabular text-4xl font-semibold">{r.points}</span>
          <span className="text-muted-foreground">點</span>
        </p>
        <p className="text-muted-foreground mt-1 text-sm">
          準時還球 +{POINTS.ON_TIME_RETURN}、回報人潮 +{POINTS.CROWD_REPORT}、政大驗證 +
          {POINTS.NCCU_VERIFIED}（一次）。點數和信用分數是分開的。
        </p>
      </div>

      <section aria-labelledby="redeem-title" className="grid gap-3">
        <h2 id="redeem-title" className="border-b pb-2 text-lg font-semibold">
          兌換優惠券
        </h2>
        <RedeemList points={r.points} />
      </section>

      <section aria-labelledby="mine-title">
        <h2 id="mine-title" className="border-b pb-2 text-lg font-semibold">
          我的優惠券{" "}
          <span className="tabular text-muted-foreground font-normal">{r.coupons.length}</span>
        </h2>
        {r.coupons.length === 0 ? (
          <p className="text-muted-foreground py-4 text-[15px]">還沒有可用的優惠券。</p>
        ) : (
          <ul className="divide-y">
            {r.coupons.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-3">
                <span className="font-medium">
                  {COUPONS[c.type as CouponType]?.label ?? c.type}
                </span>
                <span className="text-muted-foreground text-sm">
                  {formatDate(c.expiresAt)} 到期
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-muted-foreground text-sm">每次付款最多用 1 張，只能折抵借用費。</p>
      </section>

      <section aria-labelledby="history-title">
        <h2 id="history-title" className="border-b pb-2 text-lg font-semibold">
          點數紀錄
        </h2>
        {r.history.length === 0 ? (
          <p className="text-muted-foreground py-4 text-[15px]">還沒有點數紀錄。</p>
        ) : (
          <ul className="divide-y">
            {r.history.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-3 py-3">
                <span className="grid">
                  <span>
                    {POINT_TRANSACTION_TYPE_LABELS[h.type as PointTransactionType] ?? h.type}
                  </span>
                  <span className="text-muted-foreground tabular text-sm">
                    {formatDateTime(h.createdAt)}
                    {h.note && h.type !== "CROWD_REPORT" ? `・${h.note}` : ""}
                  </span>
                </span>
                <span
                  className={`tabular font-semibold ${h.delta > 0 ? "text-emerald-700" : "text-foreground"}`}
                >
                  {h.delta > 0 ? `+${h.delta}` : h.delta}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
