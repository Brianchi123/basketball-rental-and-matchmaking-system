"use client";

import { ChevronRight, Megaphone, Plus, Users, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatDistance } from "@/lib/geo";
import type { CourtSummary } from "@/server/services/court";
import { AvailabilityBadge, crowdText } from "./availability";

/** 球場底部抽屜（FR-2.2）。不擋地圖操作，所以不是 modal。 */
export function CourtSheet({
  court,
  distance,
  onClose,
}: {
  court: CourtSummary;
  distance?: number;
  onClose: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  // 開啟或換球場時把焦點移到標題，螢幕閱讀器會讀出新內容
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [court.code]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const groupsText =
    court.groupsLive + court.groupsUpcoming === 0
      ? "2 小時內沒有揪團"
      : [
          court.groupsLive > 0 && `進行中 ${court.groupsLive} 團`,
          court.groupsUpcoming > 0 && `2 小時內 ${court.groupsUpcoming} 團`,
        ]
          .filter(Boolean)
          .join(" · ");

  return (
    <section
      role="region"
      aria-labelledby="court-sheet-title"
      className="bg-background animate-in slide-in-from-bottom-4 fade-in absolute inset-x-0 bottom-0 z-[1100] max-h-[75%] overflow-y-auto rounded-t-2xl border-t px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_oklch(0_0_0/0.12)] duration-200 motion-reduce:animate-none"
    >
      <div className="bg-border mx-auto mb-2 h-1 w-10 rounded-full" aria-hidden />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-muted-foreground text-sm">
            {court.code}
            {distance != null && ` · 距離 ${formatDistance(distance)}`}
          </p>
          <h2
            id="court-sheet-title"
            ref={headingRef}
            tabIndex={-1}
            className="text-xl font-semibold tracking-tight outline-none"
          >
            {court.name}
          </h2>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="關閉" className="-mr-2">
          <X aria-hidden />
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <AvailabilityBadge court={court} size="lg" />
        <dl className="grid gap-0.5 text-[15px]">
          <div className="flex gap-2">
            <dt className="text-muted-foreground">人潮</dt>
            <dd>{crowdText(court.crowd)}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-muted-foreground">揪團</dt>
            <dd>{groupsText}</dd>
          </div>
        </dl>
      </div>
      {court.available === 0 && (
        <p className="text-muted-foreground mt-2 text-sm">這裡暫時沒球可借，看看附近其他球場。</p>
      )}

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Link
          href={`/groups/new?court=${court.code}`}
          className={buttonVariants({ size: "lg", className: "col-span-2" })}
        >
          <Plus aria-hidden />
          在這裡發起揪團
        </Link>
        <Link
          href={`/groups?court=${court.code}`}
          className={buttonVariants({ variant: "outline", size: "lg" })}
        >
          <Users aria-hidden />
          看揪團
        </Link>
        <Link
          href={`/courts/${court.code}#crowd`}
          className={buttonVariants({ variant: "outline", size: "lg" })}
        >
          <Megaphone aria-hidden />
          回報人潮
        </Link>
      </div>
      <Link
        href={`/courts/${court.code}`}
        className="text-muted-foreground mt-2 flex min-h-11 items-center justify-center gap-1 text-[15px]"
      >
        球場詳情
        <ChevronRight className="size-4" aria-hidden />
      </Link>
    </section>
  );
}
