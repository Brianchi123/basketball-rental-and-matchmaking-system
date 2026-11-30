"use client";

import { Ticket } from "lucide-react";
import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/forms";
import { COUPONS, COUPON_TYPES } from "@/config/rules";
import { initialFormState } from "@/lib/action-state";
import { redeemAction } from "./actions";

const EFFECT: Record<(typeof COUPON_TYPES)[number], string> = {
  DISCOUNT_10: "結帳折抵 NT$10",
  FREE_30MIN: "折抵一個計費單位（30 分鐘，依你的費率）",
};

/** 兌換項目（§4.5）：點數不足時按鈕不可按，並顯示還差幾點。 */
export function RedeemList({ points }: { points: number }) {
  const [state, action] = useActionState(redeemAction, initialFormState);
  return (
    <div className="grid gap-3">
      <FormMessage state={state} />
      <ul className="grid gap-3 sm:grid-cols-2">
        {COUPON_TYPES.map((type) => {
          const item = COUPONS[type];
          const short = item.cost - points;
          return (
            <li key={type} className="grid gap-3 rounded-xl border p-4">
              <div className="flex items-start gap-3">
                <Ticket className="text-primary mt-0.5 size-5 shrink-0" aria-hidden />
                <div className="grid gap-0.5">
                  <p className="font-semibold">{item.label}</p>
                  <p className="text-muted-foreground text-[15px]">
                    {EFFECT[type]}・{item.validDays} 天內有效
                  </p>
                </div>
              </div>
              <form action={action} className="grid gap-1.5">
                <input type="hidden" name="type" value={type} />
                <SubmitButton
                  pendingText="兌換中…"
                  className="w-full"
                  variant={short > 0 ? "outline" : "default"}
                  disabled={short > 0}
                >
                  {item.cost} 點兌換
                </SubmitButton>
                {short > 0 && (
                  <p className="text-muted-foreground text-center text-sm">還差 {short} 點</p>
                )}
              </form>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
