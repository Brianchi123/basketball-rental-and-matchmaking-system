import { APP } from "@/config/rules";

const dateTime = new Intl.DateTimeFormat(APP.LOCALE, {
  timeZone: APP.TIMEZONE,
  month: "numeric",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const date = new Intl.DateTimeFormat(APP.LOCALE, {
  timeZone: APP.TIMEZONE,
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

const time = new Intl.DateTimeFormat(APP.LOCALE, {
  timeZone: APP.TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** 12/1（週一）14:30 */
export function formatDateTime(d: Date): string {
  return dateTime.format(d);
}
export function formatDate(d: Date): string {
  return date.format(d);
}
export function formatTime(d: Date): string {
  return time.format(d);
}
export function formatNT(amount: number): string {
  return `NT$${amount.toLocaleString(APP.LOCALE)}`;
}
