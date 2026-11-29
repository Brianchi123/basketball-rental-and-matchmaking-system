"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { POLLING } from "@/config/rules";
import type { CourtSummary } from "@/server/services/court";

async function fetchCourts(url: string): Promise<CourtSummary[]> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`讀取球場資料失敗（${res.status}）`);
  return ((await res.json()) as { courts: CourtSummary[] }).courts;
}

/**
 * 球場即時摘要，每 5 秒輪詢（FR-2.4）。
 * updatedAt 是最後一次成功取得資料的 performance.now()（只用來顯示「幾秒前更新」，
 * 不是業務時間，所以不經過 clock.ts）。
 */
export function useCourts(initial: CourtSummary[]) {
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const { data, error } = useSWR("/api/courts", fetchCourts, {
    fallbackData: initial,
    refreshInterval: POLLING.REALTIME_MS,
    revalidateOnMount: false,
    onSuccess: () => setUpdatedAt(performance.now()),
  });
  // 首次渲染用伺服器資料，視為剛更新
  useEffect(() => setUpdatedAt((v) => v ?? performance.now()), []);
  return { courts: data ?? initial, error: error as Error | undefined, updatedAt };
}

/** 每秒重算「距離上次更新幾秒」。 */
export function useSecondsSince(at: number | null): number | null {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, []);
  return at == null ? null : Math.max(0, Math.floor((performance.now() - at) / 1000));
}
