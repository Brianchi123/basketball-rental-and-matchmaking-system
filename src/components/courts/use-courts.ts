"use client";

import useSWR from "swr";
import { POLLING } from "@/config/rules";
import type { CourtSummary } from "@/server/services/court";

async function fetchCourts(url: string): Promise<CourtSummary[]> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`讀取球場資料失敗（${res.status}）`);
  return ((await res.json()) as { courts: CourtSummary[] }).courts;
}

/** 球場即時摘要，每 5 秒輪詢（FR-2.4）。 */
export function useCourts(initial: CourtSummary[]) {
  const { data, error } = useSWR("/api/courts", fetchCourts, {
    fallbackData: initial,
    refreshInterval: POLLING.REALTIME_MS,
    revalidateOnMount: false,
  });
  return { courts: data ?? initial, error: error as Error | undefined };
}
