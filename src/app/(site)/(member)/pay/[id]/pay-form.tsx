"use client";

import { LoaderCircle, TicketPercent } from "lucide-react";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { FormMessage } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { COUPONS, type CouponType } from "@/config/rules";
import { initialFormState } from "@/lib/action-state";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/enums";
import { formatDate, formatNT } from "@/lib/format";
import { applyCoupon } from "@/server/services/pricing";
import { settlePaymentAction } from "./actions";

const METHOD_LABELS: Record<PaymentMethod, string> = { LINEPAY: "LINE Pay", EASYCARD: "悠遊卡" };

export function PayForm({
  paymentId,
  amount,
  rate,
  coupons,
}: {
  paymentId: string;
  amount: number;
  /** 借用時的費率（免費 30 分鐘券依此折抵）；賠償類為 null，不能用券 */
  rate: number | null;
  coupons: Array<{ id: string; type: string; expiresAtMs: number }>;
}) {
  const [state, action] = useActionState(settlePaymentAction, initialFormState);
  const [couponId, setCouponId] = useState(state.values?.couponId ?? "");
  const [method, setMethod] = useState<string>(state.values?.method || "LINEPAY");
  const coupon = coupons.find((c) => c.id === couponId);
  const { discount, payable } = applyCoupon(
    amount,
    (coupon?.type as CouponType) ?? null,
    rate ?? 0,
  );
  const methodError = state.fieldErrors?.method;

  return (
    <form action={action} className="grid gap-5">
      <input type="hidden" name="paymentId" value={paymentId} />
      <FormMessage state={state} />

      {rate != null && coupons.length > 0 && (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-[15px] font-medium">優惠券（每次最多 1 張）</legend>
          <OptionRow name="couponId" value="" checked={couponId === ""} onChange={setCouponId}>
            不使用
          </OptionRow>
          {coupons.map((c) => (
            <OptionRow
              key={c.id}
              name="couponId"
              value={c.id}
              checked={couponId === c.id}
              onChange={setCouponId}
            >
              <TicketPercent className="text-primary size-4" aria-hidden />
              {COUPONS[c.type as CouponType]?.label ?? c.type}
              <span className="text-muted-foreground ml-auto text-sm">
                {formatDate(new Date(c.expiresAtMs))} 到期
              </span>
            </OptionRow>
          ))}
        </fieldset>
      )}

      {payable > 0 && (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-[15px] font-medium">付款方式（模擬，不會真的扣款）</legend>
          <div className="grid grid-cols-2 gap-2">
            {PAYMENT_METHODS.map((m) => (
              <OptionRow
                key={m}
                name="method"
                value={m}
                checked={method === m}
                onChange={setMethod}
              >
                {METHOD_LABELS[m]}
              </OptionRow>
            ))}
          </div>
          {methodError && <p className="text-destructive text-sm">{methodError}</p>}
        </fieldset>
      )}

      <div className="flex items-baseline justify-between border-t pt-4">
        <span className="text-[15px]">應付金額</span>
        <span className="tabular text-3xl font-bold" aria-live="polite">
          {formatNT(payable)}
        </span>
      </div>
      {discount > 0 && (
        <p className="text-muted-foreground -mt-3 text-right text-sm">
          原價 {formatNT(amount)}，優惠券折抵 {formatNT(discount)}
        </p>
      )}

      <div className="grid gap-2">
        <OutcomeButton outcome="success">
          {payable > 0 ? "模擬付款成功" : "完成（不用付款）"}
        </OutcomeButton>
        {payable > 0 && <OutcomeButton outcome="failure">模擬付款失敗</OutcomeButton>}
      </div>
    </form>
  );
}

function OptionRow({
  name,
  value,
  checked,
  onChange,
  children,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: (v: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-ring/50 flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border px-3 text-[15px] has-[:focus-visible]:ring-3">
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={() => onChange(value)}
        className="accent-primary"
      />
      {children}
    </label>
  );
}

function OutcomeButton({
  outcome,
  children,
}: {
  outcome: "success" | "failure";
  children: React.ReactNode;
}) {
  const { pending, data } = useFormStatus();
  const mine = pending && data?.get("outcome") === outcome;
  return (
    <Button
      type="submit"
      name="outcome"
      value={outcome}
      size="lg"
      variant={outcome === "success" ? "default" : "outline"}
      disabled={pending}
      className="w-full"
    >
      {mine && <LoaderCircle className="animate-spin" aria-hidden />}
      {children}
    </Button>
  );
}
