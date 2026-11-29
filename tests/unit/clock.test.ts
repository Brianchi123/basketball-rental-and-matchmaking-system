import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  advanceClock,
  getClockOffsetMs,
  now,
  resetClock,
  resetClockStateForTests,
  setTestNow,
  syncClock,
  type ClockSettingStore,
} from "@/lib/clock";

function memoryStore(initial: number | null = null) {
  let value = initial;
  const store = {
    readOffset: vi.fn(async () => value),
    writeOffset: vi.fn(async (v: number) => {
      value = v;
    }),
    incrementOffset: vi.fn(async (d: number) => {
      value = (value ?? 0) + d;
      return value;
    }),
  } satisfies ClockSettingStore;
  return { store, get: () => value };
}

const REAL = new Date("2026-12-01T10:00:00+08:00");
const MIN = 60_000;

describe("clock.now()", () => {
  beforeEach(() => {
    resetClockStateForTests();
    vi.useFakeTimers();
    vi.setSystemTime(REAL);
  });
  afterEach(() => {
    vi.useRealTimers();
    resetClockStateForTests();
  });

  it("沒有偏移時等於真實時間", () => {
    expect(now().getTime()).toBe(REAL.getTime());
  });

  it("setTestNow 固定時間，傳 null 解除", () => {
    const fixed = new Date("2027-01-01T00:00:00+08:00");
    setTestNow(fixed);
    expect(now().toISOString()).toBe(fixed.toISOString());
    setTestNow(null);
    expect(now().getTime()).toBe(REAL.getTime());
  });

  it("從 DB 讀取 offset 並套用；沒有設定時視為 0", async () => {
    await syncClock(memoryStore(null).store);
    expect(getClockOffsetMs()).toBe(0);
    await syncClock(memoryStore(60 * MIN).store, { force: true });
    expect(now().getTime()).toBe(REAL.getTime() + 60 * MIN);
  });

  it("快取期間不重複讀 DB，TTL 過後或 force 會重讀", async () => {
    const { store } = memoryStore(0);
    await syncClock(store);
    await syncClock(store);
    expect(store.readOffset).toHaveBeenCalledTimes(1);
    await syncClock(store, { force: true });
    expect(store.readOffset).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(10_000);
    await syncClock(store);
    expect(store.readOffset).toHaveBeenCalledTimes(3);
  });

  it("advanceClock 快轉 75 分鐘並寫入 DB；resetClock 歸零", async () => {
    const { store, get } = memoryStore();
    await advanceClock(store, 75 * MIN);
    expect(now().getTime()).toBe(REAL.getTime() + 75 * MIN);
    expect(get()).toBe(75 * MIN);
    await resetClock(store);
    expect(getClockOffsetMs()).toBe(0);
    expect(now().getTime()).toBe(REAL.getTime());
  });

  it("同步讀取進行中若有新的快轉寫入，不會被舊讀數蓋掉", async () => {
    let release!: (v: number) => void;
    const { store } = memoryStore(0);
    store.readOffset.mockImplementationOnce(() => new Promise<number>((r) => (release = r)));

    const pending = syncClock(store, { force: true }); // 讀到舊值 0（尚未回來）
    await advanceClock(store, 60 * MIN); // 期間快轉 +60 分
    release(0);
    await pending;

    expect(getClockOffsetMs()).toBe(60 * MIN);
  });
});
