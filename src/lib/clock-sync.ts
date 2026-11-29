import "server-only";
import { prismaClockStore, syncClock } from "@/lib/clock";
import { prisma } from "@/lib/prisma";

const store = prismaClockStore(prisma);

/** Server 端進入業務邏輯前呼叫：讓 now() 的 offset 快取與 DB 一致（有 TTL 快取）。 */
export function ensureClockSynced(opts?: { force?: boolean }) {
  return syncClock(store, opts);
}

/** 管理後台時間快轉等寫入操作使用的 store。 */
export const clockStore = store;
