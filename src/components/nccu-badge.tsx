import { BadgeCheck } from "lucide-react";

/** 政大標記：公開頁面與暱稱一起顯示。 */
export function NccuBadge() {
  return (
    <span className="inline-flex items-center gap-0.5 rounded-md bg-sky-50 px-1.5 py-0.5 text-xs font-medium text-sky-800 ring-1 ring-sky-700/20">
      <BadgeCheck className="size-3.5" aria-hidden />
      政大
    </span>
  );
}
