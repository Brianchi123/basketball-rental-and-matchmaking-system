import { APP } from "@/config/rules";

/**
 * 時間格式化（Asia/Taipei）。
 *
 * 刻意不用 Intl.DateTimeFormat 的星期等文字：Node 與瀏覽器的 ICU 資料不同（例如「週日」vs「日」），
 * 會造成 React hydration mismatch。台灣沒有日光節約時間，固定 UTC+8 即可精確換算。
 */
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

function taipeiParts(d: Date) {
  const t = new Date(d.getTime() + TAIPEI_OFFSET_MS);
  return {
    y: t.getUTCFullYear(),
    m: t.getUTCMonth() + 1,
    d: t.getUTCDate(),
    w: WEEKDAYS[t.getUTCDay()],
    hh: String(t.getUTCHours()).padStart(2, "0"),
    mm: String(t.getUTCMinutes()).padStart(2, "0"),
  };
}

/** 12/1（一）14:30 */
export function formatDateTime(d: Date): string {
  const p = taipeiParts(d);
  return `${p.m}/${p.d}（${p.w}）${p.hh}:${p.mm}`;
}

/** 2026/12/1 */
export function formatDate(d: Date): string {
  const p = taipeiParts(d);
  return `${p.y}/${p.m}/${p.d}`;
}

/** 14:30 */
export function formatTime(d: Date): string {
  const p = taipeiParts(d);
  return `${p.hh}:${p.mm}`;
}

/** NT$1,200（千分位用固定規則，避免伺服器／瀏覽器差異） */
export function formatNT(amount: number): string {
  return `NT$${String(Math.trunc(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

export const TIMEZONE = APP.TIMEZONE;

/** 與參考時間同一天（台北）只顯示時間，否則加上日期：「14:30」或「12/2（三）00:16」。 */
export function formatTimeFrom(d: Date, ref: Date): string {
  const a = taipeiParts(d);
  const b = taipeiParts(ref);
  return a.y === b.y && a.m === b.m && a.d === b.d ? formatTime(d) : formatDateTime(d);
}

/** 台北時間某一天的起訖（[start, end)）。day 為 "YYYY-MM-DD"；不給則用 ref 所在那天。 */
export function taipeiDayRange(ref: Date, day?: string): { start: Date; end: Date } | null {
  let y: number, m: number, d: number;
  if (day) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
    if (!match) return null;
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else {
    const p = taipeiParts(ref);
    [y, m, d] = [p.y, p.m, p.d];
  }
  const start = new Date(Date.UTC(y, m - 1, d) - TAIPEI_OFFSET_MS);
  if (Number.isNaN(start.getTime())) return null;
  // 2026-02-31 之類不存在的日期會被 Date.UTC 進位到下個月：直接拒絕
  const check = taipeiParts(start);
  if (check.y !== y || check.m !== m || check.d !== d) return null;
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

/** "YYYY-MM-DD"（台北） */
export function taipeiDateKey(d: Date): string {
  const p = taipeiParts(d);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** <input type="datetime-local"> 的值（台北時間）："2026-12-01T19:30" */
export function toTaipeiLocalInput(d: Date): string {
  const p = taipeiParts(d);
  return `${taipeiDateKey(d)}T${p.hh}:${p.mm}`;
}

/** 解析 datetime-local 的值為台北時間；格式錯誤回傳 null。 */
export function parseTaipeiLocal(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const t = Date.UTC(y, mo - 1, d, h, mi) - TAIPEI_OFFSET_MS;
  if (Number.isNaN(t)) return null;
  // 不存在的日期（例如 2/30）會被進位到下個月：直接拒絕
  const check = taipeiParts(new Date(t));
  if (check.y !== y || check.m !== mo || check.d !== d) return null;
  return new Date(t);
}

/** 「剛剛／N 分鐘前／N 小時前」，超過一天顯示日期時間（通知列表用）。 */
export function formatAgo(d: Date, ref: Date): string {
  const min = Math.floor((ref.getTime() - d.getTime()) / 60_000);
  if (min < 1) return "剛剛";
  if (min < 60) return `${min} 分鐘前`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} 小時前`;
  return formatDateTime(d);
}
