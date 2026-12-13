import { getLanguage } from "./store";
import { languageInfo } from "./languages";

/** Dates, numbers and relative times in the interface language. Use these instead of building text by hand. */

function locale(): string {
  return languageInfo(getLanguage()).locale;
}

export function formatDate(value: Date | string | number, options: Intl.DateTimeFormatOptions = { dateStyle: "medium" }): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(locale(), options).format(date);
  } catch {
    return date.toLocaleDateString();
  }
}

export function formatTime(value: Date | string | number): string {
  return formatDate(value, { hour: "numeric", minute: "2-digit" });
}

export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  try {
    return new Intl.NumberFormat(locale(), options).format(value);
  } catch {
    return String(value);
  }
}

/** "3 days ago", "yesterday", "in 2 hours", in the interface language. */
export function formatRelative(value: Date | string | number, now: number = Date.now()): string {
  const then = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (Number.isNaN(then)) return "";
  const seconds = Math.round((then - now) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  try {
    const formatter = new Intl.RelativeTimeFormat(locale(), { numeric: "auto" });
    for (const [unit, size] of units) {
      if (Math.abs(seconds) >= size) return formatter.format(Math.round(seconds / size), unit);
    }
    return formatter.format(0, "second");
  } catch {
    return "";
  }
}
