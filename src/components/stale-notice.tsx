import { WifiOff } from "lucide-react";

/** 輪詢失敗時的提示：保留最後一次的資料，告訴使用者可能不是最新、會自動重試。 */
export function StaleNotice({ what }: { what: string }) {
  return (
    <p
      role="status"
      className="bg-status-yellow-soft text-status-yellow-ink flex items-center gap-2 rounded-lg px-3 py-2 text-sm"
    >
      <WifiOff className="size-4 shrink-0" aria-hidden />
      連線不穩，{what}可能不是最新的，會自動重試。
    </p>
  );
}
