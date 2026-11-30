"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { FormMessage } from "@/components/forms";
import { Button, buttonVariants } from "@/components/ui/button";
import { CROWD_LEVELS, CROWD_LEVEL_LABELS, POINTS, type CrowdLevel } from "@/config/rules";
import { initialFormState } from "@/lib/action-state";
import { reportCrowdAction } from "./actions";

const LEVEL_HINT: Record<CrowdLevel, string> = {
  EMPTY: "隨到隨打",
  NORMAL: "有人但有空場",
  CROWDED: "要等一下",
  FULL: "要排很久",
};

const GEO_TIMEOUT_MS = 5000;

/** 取得瀏覽器定位；不支援、非安全連線、拒絕授權或逾時都回 null（視為定位不成立）。 */
function getPosition(): Promise<{ lat: number; lng: number } | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation || !window.isSecureContext) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { timeout: GEO_TIMEOUT_MS, maximumAge: 60_000, enableHighAccuracy: false },
    );
  });
}

/** 回報人潮（FR-9.1）。送出時嘗試取得定位，作為計點資格之一（§4.5）。 */
export function CrowdReportForm({
  courtCode,
  loggedIn,
  onReported,
}: {
  courtCode: string;
  loggedIn: boolean;
  onReported: () => void;
}) {
  const [state, action] = useActionState(reportCrowdAction, initialFormState);
  const [level, setLevel] = useState<CrowdLevel | "">("");
  const [locating, setLocating] = useState(false);
  const [pending, startTransition] = useTransition();
  const done = useRef(state);

  useEffect(() => {
    if (state === done.current) return;
    done.current = state;
    if (state.status === "success") {
      setLevel("");
      onReported();
    }
  }, [state, onReported]);

  if (!loggedIn) {
    return (
      <div className="grid gap-3 py-4">
        <p className="text-muted-foreground text-[15px]">
          登入後就能回報人潮；剛在這裡借還球或人在球場旁，每次 +{POINTS.CROWD_REPORT} 點。
        </p>
        <Link
          href={`/login?next=${encodeURIComponent(`/courts/${courtCode}`)}`}
          className={buttonVariants({ variant: "outline", size: "lg", className: "w-fit" })}
        >
          登入後回報
        </Link>
      </div>
    );
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (fd.get("level")) {
      setLocating(true);
      const pos = await getPosition();
      setLocating(false);
      if (pos) {
        fd.set("lat", String(pos.lat));
        fd.set("lng", String(pos.lng));
      }
    }
    startTransition(() => action(fd));
  }

  const busy = locating || pending;
  return (
    <form onSubmit={submit} className="grid gap-3 py-4">
      <input type="hidden" name="courtCode" value={courtCode} />
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-[15px]">現在球場人多嗎？</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {CROWD_LEVELS.map((l) => (
            <label
              key={l}
              className="has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-ring/50 grid min-h-14 cursor-pointer content-center justify-items-center rounded-lg border px-2 py-1.5 text-center has-[:focus-visible]:ring-3"
            >
              <input
                type="radio"
                name="level"
                value={l}
                checked={level === l}
                onChange={() => setLevel(l)}
                className="sr-only"
              />
              <span className="font-medium">{CROWD_LEVEL_LABELS[l]}</span>
              <span className="text-muted-foreground text-sm">{LEVEL_HINT[l]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Button type="submit" size="lg" disabled={busy || level === ""} className="w-full sm:w-fit">
        {busy && <Loader2 className="animate-spin" aria-hidden />}
        {locating ? "確認位置中…" : pending ? "送出中…" : "送出回報"}
      </Button>
      <FormMessage state={state} />
      <p className="text-muted-foreground text-sm">
        近 {POINTS.CROWD_ELIGIBLE_RECENT_BORROW_HOURS} 小時在這裡借還過球，或允許定位且人在球場{" "}
        {POINTS.CROWD_ELIGIBLE_DISTANCE_M} 公尺內，每次 +{POINTS.CROWD_REPORT} 點（同一球場{" "}
        {POINTS.CROWD_REPORT_COOLDOWN_MIN} 分鐘 1 次，每天最多 {POINTS.CROWD_REPORT_DAILY_MAX}{" "}
        次）。
      </p>
    </form>
  );
}
