import { BellOff, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import { SubmitButton } from "@/components/forms";
import { requireUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { formatAgo } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { listNotifications } from "@/server/services/notification";
import { markAllReadAction, openNotificationAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "通知" };

/** 通知中心（FR-11.1）：最新 50 則，點了標示已讀並前往相關頁面。 */
export default async function NotificationsPage() {
  const user = await requireUser("/notifications");
  await ensureClockSynced();
  const at = now();
  const items = await listNotifications(prisma, user.id);
  const unread = items.filter((n) => !n.readAt).length;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">通知</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {unread > 0 ? `${unread} 則未讀` : "都看過了"}・每則通知也會寄一份到你的
            Email（模擬，不會真的寄出）
          </p>
        </div>
        {unread > 0 && (
          <form action={markAllReadAction}>
            <SubmitButton variant="ghost" pendingText="處理中…" className="h-11 px-3">
              全部標為已讀
            </SubmitButton>
          </form>
        )}
      </div>

      {items.length === 0 ? (
        <div className="text-muted-foreground grid justify-items-center gap-2 rounded-xl border px-4 py-10 text-center">
          <BellOff className="size-6" aria-hidden />
          <p className="text-[15px]">還沒有通知。借球、揪團、付款有動靜時會出現在這裡。</p>
        </div>
      ) : (
        <ul className="divide-y rounded-xl border">
          {items.map((n) => (
            <li key={n.id}>
              <form action={openNotificationAction}>
                <input type="hidden" name="id" value={n.id} />
                <input type="hidden" name="link" value={n.link ?? "/notifications"} />
                <button
                  type="submit"
                  className="hover:bg-muted/50 focus-visible:ring-ring/50 flex w-full items-start gap-3 px-4 py-3 text-left outline-none focus-visible:ring-3"
                >
                  <span
                    aria-hidden
                    className={`mt-2 size-2 shrink-0 rounded-full ${n.readAt ? "bg-transparent" : "bg-primary"}`}
                  />
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={n.readAt ? "font-medium" : "font-semibold"}>
                        {n.title}
                        {!n.readAt && <span className="sr-only">（未讀）</span>}
                      </span>
                      <span className="text-muted-foreground tabular shrink-0 text-sm">
                        {formatAgo(n.createdAt, at)}
                      </span>
                    </span>
                    <span className="text-muted-foreground text-[15px] wrap-anywhere">
                      {n.body}
                    </span>
                  </span>
                  {n.link && (
                    <ChevronRight
                      className="text-muted-foreground mt-1 size-4 shrink-0"
                      aria-hidden
                    />
                  )}
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
