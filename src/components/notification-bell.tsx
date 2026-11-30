"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import useSWR from "swr";
import { buttonVariants } from "@/components/ui/button";
import { POLLING } from "@/config/rules";

async function fetchUnread(url: string): Promise<number> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return 0;
  return ((await res.json()) as { count: number }).count;
}

/** 右上角鈴鐺＋未讀數（FR-11.1），每 15 秒更新。 */
export function NotificationBell({ initialCount }: { initialCount: number }) {
  const { data, mutate } = useSWR("/api/notifications/unread", fetchUnread, {
    fallbackData: initialCount,
    refreshInterval: POLLING.NOTIFICATIONS_MS,
    revalidateOnMount: false,
  });
  // 伺服器重新渲染（例如標示已讀後）帶來新的數字時，立刻更新，不等下一次輪詢
  useEffect(() => {
    void mutate(initialCount, { revalidate: false });
  }, [initialCount, mutate]);
  const count = data ?? initialCount;
  const label = count > 0 ? `通知（${count} 則未讀）` : "通知";
  return (
    <Link
      href="/notifications"
      aria-label={label}
      title={label}
      className={buttonVariants({ variant: "ghost", size: "icon", className: "relative" })}
    >
      <Bell aria-hidden />
      {count > 0 && (
        <span
          aria-hidden
          className="bg-primary text-primary-foreground tabular absolute top-1 right-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[11px] leading-none font-semibold"
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
