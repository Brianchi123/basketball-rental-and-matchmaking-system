"use client";

import { List, LoaderCircle, LocateFixed, Map as MapIcon, RefreshCw, WifiOff } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { distanceMeters, type LatLng } from "@/lib/geo";
import type { CourtSummary } from "@/server/services/court";
import { Legend } from "./availability";
import { CourtList } from "./court-list";
import { CourtSheet } from "./court-sheet";
import { useCourts, useSecondsSince } from "./use-courts";

const CourtMap = dynamic(() => import("./court-map"), {
  ssr: false,
  loading: () => (
    <div className="bg-muted text-muted-foreground grid h-full place-items-center text-sm">
      <span className="flex items-center gap-2">
        <LoaderCircle className="size-4 animate-spin" aria-hidden />
        地圖載入中…
      </span>
    </div>
  ),
});

type View = "map" | "list";
type LocateState = "idle" | "locating" | "denied";

/** 更新網址但不觸發伺服器重新渲染（可分享、重新整理後保留狀態）。 */
function syncUrl(view: View, court: string | null) {
  const params = new URLSearchParams();
  if (view === "list") params.set("view", "list");
  if (court) params.set("court", court);
  const qs = params.toString();
  window.history.replaceState(null, "", qs ? `/?${qs}` : "/");
}

export function CourtExplorer({
  initialCourts,
  initialView,
  initialCourt,
}: {
  initialCourts: CourtSummary[];
  initialView: View;
  initialCourt: string | null;
}) {
  const { courts, error, updatedAt } = useCourts(initialCourts);
  const secondsAgo = useSecondsSince(updatedAt);
  const [view, setView] = useState<View>(initialView);
  const [selected, setSelected] = useState<string | null>(initialCourt);
  const [position, setPosition] = useState<LatLng | null>(null);
  const [locate, setLocate] = useState<LocateState>("idle");

  const select = useCallback(
    (code: string | null) => {
      setSelected(code);
      syncUrl(view, code);
    },
    [view],
  );
  const close = useCallback(() => select(null), [select]);
  const switchView = (v: View) => {
    setView(v);
    syncUrl(v, selected);
  };

  const distances = useMemo(
    () =>
      position
        ? Object.fromEntries(courts.map((c) => [c.code, distanceMeters(position, c)]))
        : null,
    [courts, position],
  );
  const sorted = useMemo(
    () => (distances ? [...courts].sort((a, b) => distances[a.code] - distances[b.code]) : courts),
    [courts, distances],
  );

  const requestLocation = () => {
    if (!("geolocation" in navigator)) return setLocate("denied");
    setLocate("locating");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setPosition({ lat: p.coords.latitude, lng: p.coords.longitude });
        setLocate("idle");
      },
      () => setLocate("denied"),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  };

  const selectedCourt = courts.find((c) => c.code === selected);

  return (
    <div className="flex h-full flex-col">
      <div className="bg-background flex h-16 shrink-0 items-center justify-between gap-3 border-b px-4">
        <div role="group" aria-label="顯示方式" className="bg-muted flex shrink-0 rounded-lg p-1">
          {(
            [
              ["map", "地圖", MapIcon],
              ["list", "列表", List],
            ] as const
          ).map(([v, label, Icon]) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => switchView(v)}
              className="text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground flex h-11 min-w-[5rem] items-center justify-center gap-1.5 rounded-md px-3 text-[15px] font-medium whitespace-nowrap transition-colors aria-pressed:shadow-sm"
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </button>
          ))}
        </div>
        {secondsAgo != null && !error && (
          <p className="text-muted-foreground flex items-center gap-1.5 text-sm whitespace-nowrap">
            <RefreshCw className="size-3.5" aria-hidden />
            {secondsAgo < 3 ? "剛剛更新" : `${secondsAgo} 秒前更新`}
          </p>
        )}
      </div>

      {error && (
        <p
          role="status"
          className="bg-status-yellow-soft text-status-yellow-ink flex items-center gap-2 px-4 py-2 text-sm"
        >
          <WifiOff className="size-4 shrink-0" aria-hidden />
          連線不穩，球數可能不是最新的，會自動重試。
        </p>
      )}

      <div className="relative min-h-0 flex-1">
        {view === "map" ? (
          <>
            <CourtMap courts={courts} selected={selected} onSelect={select} onMapClick={close} />
            {!selectedCourt && (
              <div className="pointer-events-none absolute bottom-3 left-3 z-[1000]">
                <Legend />
              </div>
            )}
          </>
        ) : (
          <div className="h-full overflow-y-auto pb-[45vh]">
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <p className="text-muted-foreground text-sm">
                {distances
                  ? "依距離排序"
                  : locate === "denied"
                    ? "拿不到你的位置，先依編號排序"
                    : "依編號排序"}
              </p>
              {!distances && (
                <Button
                  variant="outline"
                  onClick={requestLocation}
                  disabled={locate === "locating"}
                >
                  {locate === "locating" ? (
                    <LoaderCircle className="animate-spin" aria-hidden />
                  ) : (
                    <LocateFixed aria-hidden />
                  )}
                  依距離排序
                </Button>
              )}
            </div>
            <CourtList
              courts={sorted}
              distances={distances}
              selected={selected}
              onSelect={select}
            />
          </div>
        )}

        {selectedCourt && (
          <CourtSheet
            court={selectedCourt}
            courts={courts}
            distance={distances?.[selectedCourt.code]}
            onClose={close}
            onSelect={select}
          />
        )}
      </div>
    </div>
  );
}
