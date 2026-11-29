/**
 * 系統唯一的「現在時間」來源（spec.md §9）。
 *
 * now() = 真實時間 + clockOffsetMs（管理後台時間快轉用），offset 存在 AppSetting。
 * 業務判斷一律呼叫 now()，禁止直接用 new Date() / Date.now()。
 * 本檔是唯一允許讀取真實時間的地方。
 *
 * now() 是同步函式，讀的是記憶體快取；server 端進入業務邏輯前請先 await syncClock()
 * （見 src/lib/clock-sync.ts 的 ensureClockSynced），讓快取跟 DB 一致。
 */
import { CLOCK } from "@/config/rules";
import { APP_SETTING_KEYS } from "@/lib/enums";
import type { PrismaClient } from "@/generated/prisma/client";

export const CLOCK_OFFSET_KEY = APP_SETTING_KEYS.CLOCK_OFFSET_MS;

/** clock 對 AppSetting 的存取；以介面注入，方便單元測試。 */
export interface ClockSettingStore {
  /** 讀取目前 offset（毫秒）；沒有設定時回傳 null。 */
  readOffset(): Promise<number | null>;
  /** 寫入 offset（毫秒）。 */
  writeOffset(offsetMs: number): Promise<void>;
  /** 原子地把 offset 加上 deltaMs，回傳新值。 */
  incrementOffset(deltaMs: number): Promise<number>;
}

function parseOffset(value: string | null | undefined): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

/** 以 Prisma 實作的 ClockSettingStore。 */
export function prismaClockStore(prisma: Pick<PrismaClient, "appSetting" | "$executeRaw">) {
  return {
    async readOffset() {
      const row = await prisma.appSetting.findUnique({ where: { key: CLOCK_OFFSET_KEY } });
      return parseOffset(row?.value);
    },
    async writeOffset(offsetMs: number) {
      const value = String(offsetMs);
      await prisma.appSetting.upsert({
        where: { key: CLOCK_OFFSET_KEY },
        update: { value },
        create: { key: CLOCK_OFFSET_KEY, value },
      });
    },
    async incrementOffset(deltaMs: number) {
      // 單一 SQL 敘述完成「讀＋加＋寫」，連點快轉也不會遺失其中一次。
      await prisma.$executeRaw`
        INSERT INTO "AppSetting" ("key", "value") VALUES (${CLOCK_OFFSET_KEY}, ${String(deltaMs)})
        ON CONFLICT("key") DO UPDATE SET "value" = CAST(CAST("value" AS INTEGER) + ${deltaMs} AS TEXT)`;
      const row = await prisma.appSetting.findUnique({ where: { key: CLOCK_OFFSET_KEY } });
      return parseOffset(row?.value) ?? 0;
    },
  } satisfies ClockSettingStore;
}

interface ClockState {
  offsetMs: number;
  loadedAt: number | null;
  /** 每次寫入 +1；用來丟棄「寫入前就開始讀」的過期同步結果。 */
  version: number;
  testNow: Date | null;
}

// 存在 globalThis：Next.js 開發模式下 instrumentation 與 route handler 可能各自載入模組。
const globalForClock = globalThis as unknown as { __clockState?: ClockState };
const state: ClockState = (globalForClock.__clockState ??= {
  offsetMs: 0,
  loadedAt: null,
  version: 0,
  testNow: null,
});

/** 取得目前（可能已快轉的）系統時間。 */
export function now(): Date {
  if (state.testNow) return new Date(state.testNow.getTime());
  return new Date(Date.now() + state.offsetMs);
}

/** 目前快取中的時間偏移（毫秒）。 */
export function getClockOffsetMs(): number {
  return state.offsetMs;
}

/** 測試用：固定 now() 的回傳值；傳 null 解除。 */
export function setTestNow(date: Date | null): void {
  state.testNow = date ? new Date(date.getTime()) : null;
}

function applyOffset(offsetMs: number) {
  state.offsetMs = offsetMs;
  state.loadedAt = Date.now();
  state.version += 1;
}

/** 從 DB 同步 offset（快取未過期時不讀 DB；force 強制讀）。 */
export async function syncClock(store: ClockSettingStore, opts: { force?: boolean } = {}) {
  if (
    !opts.force &&
    state.loadedAt !== null &&
    Date.now() - state.loadedAt < CLOCK.OFFSET_CACHE_TTL_MS
  ) {
    return state.offsetMs;
  }
  const versionAtStart = state.version;
  const offset = (await store.readOffset()) ?? 0;
  // 讀取期間若有人寫入新 offset，以寫入的值為準，不用舊讀數覆蓋。
  if (state.version === versionAtStart) applyOffset(offset);
  return state.offsetMs;
}

/** 設定時間偏移並寫入 DB。 */
export async function setClockOffset(store: ClockSettingStore, offsetMs: number) {
  if (!Number.isFinite(offsetMs)) throw new Error("offsetMs 必須是有限數字");
  const value = Math.trunc(offsetMs);
  await store.writeOffset(value);
  applyOffset(value);
  return value;
}

/** 時間快轉 deltaMs（在 DB 端原子累加）。 */
export async function advanceClock(store: ClockSettingStore, deltaMs: number) {
  if (!Number.isFinite(deltaMs)) throw new Error("deltaMs 必須是有限數字");
  const value = await store.incrementOffset(Math.trunc(deltaMs));
  applyOffset(value);
  return value;
}

/** 重設為真實時間。 */
export async function resetClock(store: ClockSettingStore) {
  return setClockOffset(store, 0);
}

/** 測試用：清除快取與固定時間。 */
export function resetClockStateForTests(): void {
  state.offsetMs = 0;
  state.loadedAt = null;
  state.version = 0;
  state.testNow = null;
}
