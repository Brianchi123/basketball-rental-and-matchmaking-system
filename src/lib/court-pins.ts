import { distanceMeters, type LatLng } from "@/lib/geo";

/** 地圖標記的純邏輯（不依賴 Leaflet，方便單元測試）。 */

/** 標記下方的短名稱：「河堤籃球場 A1」→「A1」；名稱沒有短代號時用球場代號。 */
export function shortLabel(court: { code: string; name: string }): string {
  const last = court.name.trim().split(/\s+/).at(-1) ?? "";
  return /^[A-Za-z0-9-]{1,4}$/.test(last) ? last : court.code;
}

/**
 * 很近的球場（同一區）並排顯示：跟群組內任一球場距離 < nearMeters 就併入同一組，
 * 回傳每個球場的水平位移（px），組內置中排開。
 */
export function fanOffsets<T extends LatLng & { code: string }>(
  courts: T[],
  nearMeters: number,
  step: number,
): Record<string, number> {
  const groups: T[][] = [];
  for (const c of courts) {
    const g = groups.find((grp) => grp.some((m) => distanceMeters(m, c) < nearMeters));
    if (g) g.push(c);
    else groups.push([c]);
  }
  const out: Record<string, number> = {};
  for (const g of groups) g.forEach((c, i) => (out[c.code] = (i - (g.length - 1) / 2) * step));
  return out;
}

/** 使用者看到的球名稱：「A7 第 1 格的球」（球編號 B-C07-01 只給管理者看）。 */
export function ballLabel(court: { code: string; name: string }, slotNo: number): string {
  return `${shortLabel(court)} 第 ${slotNo} 格的球`;
}
