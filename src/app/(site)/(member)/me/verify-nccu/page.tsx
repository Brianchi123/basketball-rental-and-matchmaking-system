import { BadgeCheck, ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FormMessage } from "@/components/forms";
import { buttonVariants } from "@/components/ui/button";
import { ACCOUNT, BORROW, POINTS } from "@/config/rules";
import type { FormState } from "@/lib/action-state";
import { requireUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { isDevToolsEnabled } from "@/lib/env";
import { formatNT, formatTime } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { getNccuStatus } from "@/server/services/nccu-verification";
import { RequestCodeForm, VerifyCodeForm } from "./verify-forms";

export const metadata: Metadata = { title: "政大驗證" };

/** 由 Server Action 以 ?notice= 帶回的結果訊息 */
const NOTICES: Record<string, FormState> = {
  sent: { status: "success", message: "驗證碼寄出去了，去收信吧！" },
  verified: {
    status: "success",
    message: `驗證成功！已加 ${POINTS.NCCU_VERIFIED} 點，之後借球半價。`,
  },
  locked: { status: "error", message: "錯誤次數太多，這組驗證碼失效了，請重新申請。" },
  expired: { status: "error", message: "驗證碼過期了，請重新申請。" },
};

export default async function VerifyNccuPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string }>;
}) {
  const user = await requireUser("/me/verify-nccu");
  const status = await getNccuStatus(prisma, user.id, now());
  const { pending } = status;
  const notice = NOTICES[(await searchParams).notice ?? ""];

  return (
    <div className="mx-auto grid max-w-sm gap-6">
      <Link href="/me" className={buttonVariants({ variant: "ghost", className: "-ml-3 w-fit" })}>
        <ChevronLeft aria-hidden />
        我的
      </Link>

      <div>
        <h1 className="text-2xl font-semibold tracking-tight">政大驗證</h1>
        <p className="text-muted-foreground mt-1.5 text-[15px]">
          驗證後借球每 {BORROW.BILLING_UNIT_MIN} 分鐘 {formatNT(BORROW.RATE_NCCU)}（一般{" "}
          {formatNT(BORROW.RATE_GENERAL)}），名字旁會出現「政大」標記，再送 {POINTS.NCCU_VERIFIED}{" "}
          點。
        </p>
      </div>

      {notice && <FormMessage state={notice} />}

      {status.isNccuVerified ? (
        <div
          role="status"
          className="flex gap-3 rounded-lg border border-sky-700/20 bg-sky-50 px-4 py-4 text-sky-900"
        >
          <BadgeCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div>
            <p className="font-medium">已完成驗證</p>
            <p className="mt-0.5 text-sm break-all">{status.nccuEmail}</p>
          </div>
        </div>
      ) : pending ? (
        <>
          <section aria-labelledby="step-code" className="grid gap-3">
            <h2 id="step-code" className="font-semibold">
              輸入驗證碼
            </h2>
            <p className="text-muted-foreground text-sm">
              已寄到 <span className="text-foreground break-all">{pending.email}</span>，
              {formatTime(pending.expiresAt)} 前有效，還可以試 {pending.attemptsLeft} 次。
            </p>
            <VerifyCodeForm />
          </section>
          <section aria-labelledby="step-resend" className="grid gap-3 border-t pt-6">
            <h2 id="step-resend" className="text-muted-foreground text-sm font-medium">
              沒收到或寄錯信箱？
            </h2>
            <RequestCodeForm defaultEmail={pending.email} resend />
          </section>
        </>
      ) : (
        <section aria-label="寄送驗證碼" className="grid gap-3">
          <p className="text-muted-foreground text-sm">
            輸入 @{ACCOUNT.NCCU_EMAIL_DOMAIN} 信箱，我們會寄 {ACCOUNT.VERIFY_CODE_LENGTH}{" "}
            位數驗證碼給你（{ACCOUNT.VERIFY_CODE_VALID_MIN}{" "}
            分鐘內有效）。一個政大信箱只能綁一個帳號。
          </p>
          <RequestCodeForm />
        </section>
      )}

      {isDevToolsEnabled() && !status.isNccuVerified && (
        <p className="text-muted-foreground rounded-lg border border-dashed px-3 py-2.5 text-sm">
          開發模式：驗證碼會印在伺服器 console（執行 npm run dev 的終端機）。
        </p>
      )}
    </div>
  );
}
