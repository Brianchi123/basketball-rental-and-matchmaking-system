"use client";

import { ChevronRight, KeyRound, Megaphone, Plus, QrCode, Users, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { GROUP, KIOSK } from "@/config/rules";
import { shortLabel } from "@/lib/court-pins";
import { formatDistance } from "@/lib/geo";
import { type CourtSummary, needsRecommendation, recommendNearby } from "@/server/services/court";
import { AvailabilityBadge, CrowdChip } from "./availability";

/**
 * 球場底部抽屜（FR-2.2）。不擋地圖操作，所以不是 modal。
 * 資訊順序依場邊使用者的任務：能不能借 → 怎麼借（或去哪借）→ 揪團。
 */
export function CourtSheet({
  court,
  courts,
  distance,
  onClose,
  onSelect,
}: {
  court: CourtSummary;
  courts: CourtSummary[];
  distance?: number;
  onClose: () => void;
  onSelect: (code: string) => void;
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

  const label = shortLabel(court);
  const groupsText =
    court.groupsLive + court.groupsUpcoming === 0
      ? `${GROUP.UPCOMING_WINDOW_HOURS} 小時內沒有揪團`
      : [
          court.groupsLive > 0 && `進行中 ${court.groupsLive} 團`,
          court.groupsUpcoming > 0 &&
            `${GROUP.UPCOMING_WINDOW_HOURS} 小時內 ${court.groupsUpcoming} 團`,
        ]
          .filter(Boolean)
          .join(" · ");
  const showNearby = needsRecommendation(court);
  const nearby = showNearby ? recommendNearby(courts, court.code) : [];

  return (
    <section
      role="region"
      aria-labelledby="court-sheet-title"
      className="bg-background animate-in slide-in-from-bottom-4 fade-in absolute inset-x-0 bottom-0 z-[1100] max-h-[78%] overflow-y-auto rounded-t-2xl border-t px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_oklch(0_0_0/0.12)] duration-200 motion-reduce:animate-none sm:top-3 sm:right-auto sm:bottom-3 sm:left-3 sm:max-h-none sm:w-[26rem] sm:rounded-2xl sm:border"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="court-sheet-title"
            ref={headingRef}
            tabIndex={-1}
            className="text-xl font-semibold tracking-tight outline-none"
          >
            {court.name}
          </h2>
          {distance != null && (
            <p className="text-muted-foreground text-sm">距離你 {formatDistance(distance)}</p>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="關閉"
          className="-mt-1 -mr-2"
        >
          <X aria-hidden />
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <AvailabilityBadge court={court} size="lg" />
        <CrowdChip crowd={court.crowd} />
      </div>

      {/* 主要資訊：怎麼借，或去哪借 */}
      {court.available > 0 && !showNearby && <BorrowHint label={label} />}
      {showNearby && (
        <div
          className={`mt-4 rounded-xl px-3.5 py-3 ${court.available === 0 ? "bg-status-red-soft" : "bg-status-yellow-soft"}`}
        >
          <p className="font-medium">
            {court.available === 0 ? `${label} 現在沒球可借` : `${label} 現在人很多`}
            {nearby.length > 0 && "，附近可以去："}
          </p>
          {nearby.length > 0 ? (
            <ul className="mt-2 grid gap-1.5">
              {nearby.map((n) => (
                <li key={n.code}>
                  <button
                    type="button"
                    onClick={() => onSelect(n.code)}
                    className="bg-background flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left shadow-[0_1px_2px_oklch(0_0_0/0.08)]"
                  >
                    <span className="font-medium">{n.name}</span>
                    <span className="text-muted-foreground text-sm">
                      {formatDistance(n.distance)}
                    </span>
                    <span className="tabular ml-auto text-sm font-semibold">
                      可借 {n.available}
                    </span>
                    <ChevronRight className="text-muted-foreground size-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground mt-1 text-sm">
              附近的球場目前也都沒球或很擠，晚點再看看。
            </p>
          )}
          {court.available > 0 && <BorrowHint label={label} compact />}
        </div>
      )}

      {/* 次要：揪團與回報 */}
      <p className="text-muted-foreground mt-4 text-sm">揪團：{groupsText}</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <SecondaryAction href={`/groups/new?court=${court.code}`} icon={Plus} label="發起揪團" />
        <SecondaryAction href={`/groups?court=${court.code}`} icon={Users} label="看揪團" />
        <SecondaryAction href={`/courts/${court.code}#crowd`} icon={Megaphone} label="回報人潮" />
      </div>
      <Link
        href={`/courts/${court.code}`}
        className="text-muted-foreground mt-1 flex min-h-11 items-center justify-center gap-1 text-[15px]"
      >
        球場詳情
        <ChevronRight className="size-4" aria-hidden />
      </Link>
    </section>
  );
}

/** 借球是在現場掃置物櫃螢幕的 QR（spec FR-3），這裡告訴使用者怎麼做。 */
function BorrowHint({ label, compact }: { label: string; compact?: boolean }) {
  if (compact) {
    return (
      <p className="mt-2 text-sm">
        想在這裡借：到 {label} 置物櫃掃 QR Code，或{" "}
        <Link href="/scan" className="text-primary font-medium underline">
          輸入代碼
        </Link>
        。
      </p>
    );
  }
  return (
    <div className="border-primary/25 bg-primary/5 mt-4 rounded-xl border px-3.5 py-3">
      <p className="flex items-center gap-2 font-medium">
        <QrCode className="text-primary size-5 shrink-0" aria-hidden />到 {label}{" "}
        置物櫃，用手機相機掃螢幕上的 QR Code 借球
      </p>
      <Link
        href="/scan"
        className="text-primary mt-1 inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium underline"
      >
        <KeyRound className="size-4" aria-hidden />
        相機掃不到？輸入 {KIOSK.SHORT_CODE_LENGTH} 碼代碼
      </Link>
    </div>
  );
}

function SecondaryAction({
  href,
  icon: Icon,
  label,
}: {
  href: string;
  icon: typeof Plus;
  label: string;
}) {
  return (
    <Link
      href={href}
      className={buttonVariants({
        variant: "outline",
        className: "h-auto min-h-16 flex-col gap-1 px-1 py-2 text-sm",
      })}
    >
      <Icon className="size-5" aria-hidden />
      {label}
    </Link>
  );
}
