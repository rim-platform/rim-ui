import { useClockFormatStore } from "../state/useClockFormatStore";
import { useDateFormatStore, type DateFormat } from "../state/useDateFormatStore";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function toDate(value: Date | string | number): Date {
  return value instanceof Date ? value : new Date(value);
}

function two(n: number): string {
  return String(n).padStart(2, "0");
}

/** The date alone, written as the device's date format says; "—" when unreadable. */
export function formatDate(value: Date | string | number): string {
  return formatDateAs(value, useDateFormatStore.getState().dateFormat);
}

/** The date alone, written in `dateFormat` whatever the device's choice is; "—" when unreadable. */
export function formatDateAs(value: Date | string | number, dateFormat: DateFormat): string {
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return "—";
  const year = String(date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  switch (dateFormat) {
    case "D. M. YYYY":
      return `${day}. ${month}. ${year}`;
    case "DD/MM/YYYY":
      return `${two(day)}/${two(month)}/${year}`;
    case "MM/DD/YYYY":
      return `${two(month)}/${two(day)}/${year}`;
    case "YYYY-MM-DD":
      return `${year}-${two(month)}-${two(day)}`;
    case "MMM D, YYYY":
      return `${MONTHS[month - 1]} ${day}, ${year}`;
    default:
      return date.toLocaleDateString([], {
        year: "numeric",
        month: "numeric",
        day: "numeric",
        numberingSystem: "latn",
      });
  }
}

/**
 * The date without its year when it falls in the current year, in the device's date format, else
 * the full date; "—" when unreadable.
 */
export function formatShortDate(value: Date | string | number): string {
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return "—";
  if (date.getFullYear() !== new Date().getFullYear()) return formatDate(date);
  const month = date.getMonth() + 1;
  const day = date.getDate();
  switch (useDateFormatStore.getState().dateFormat) {
    case "D. M. YYYY":
      return `${day}. ${month}.`;
    case "DD/MM/YYYY":
      return `${two(day)}/${two(month)}`;
    case "MM/DD/YYYY":
      return `${two(month)}/${two(day)}`;
    case "YYYY-MM-DD":
      return `${two(month)}-${two(day)}`;
    case "MMM D, YYYY":
      return `${MONTHS[month - 1]} ${day}`;
    default:
      return dayComesFirst() ? `${day} ${MONTHS[month - 1]}` : `${MONTHS[month - 1]} ${day}`;
  }
}

let cachedDayFirst: boolean | undefined;
let cachedSystem12Hour: boolean | undefined;

/** Forgets the computer's date order and clock, for tests that change the system locale. */
export function resetSystemDateCache(): void {
  cachedDayFirst = undefined;
  cachedSystem12Hour = undefined;
}

/** Whether the computer's date pattern puts the day before the month. */
function dayComesFirst(): boolean {
  if (cachedDayFirst !== undefined) return cachedDayFirst;
  const parts = new Intl.DateTimeFormat([], {
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date(2026, 2, 31));
  const order = parts.map((part) => part.type);
  cachedDayFirst = order.indexOf("day") < order.indexOf("month");
  return cachedDayFirst;
}

/** Whether the computer shows times on a 12-hour clock. */
function systemUses12Hour(): boolean {
  if (cachedSystem12Hour !== undefined) return cachedSystem12Hour;
  const { hourCycle: cycle } = new Intl.DateTimeFormat([], {
    hour: "numeric",
  }).resolvedOptions() as { hourCycle?: string };
  cachedSystem12Hour = cycle === "h11" || cycle === "h12";
  return cachedSystem12Hour;
}

/** The time of day alone, with the device's clock choice applied; "—" when unreadable. */
export function formatTimeOfDay(value: Date | string | number): string {
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString(timeLocale(), timeOfDayOptions());
}

/** The date and the time of day, each as the device's settings say. */
export function formatDateTime(value: Date | string | number): string {
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return "—";
  return `${formatDate(date)} ${formatTimeOfDay(date)}`;
}

/** Intl options that apply the device's clock choice; empty when the computer's clock decides. */
export function hourCycleOptions(): Intl.DateTimeFormatOptions {
  const { clockFormat } = useClockFormatStore.getState();
  if (clockFormat === "12h") return { hourCycle: "h12" };
  if (clockFormat === "24h") return { hourCycle: "h23" };
  return {};
}

function uses24Hour(): boolean {
  const { hourCycle } = hourCycleOptions();
  return hourCycle ? hourCycle === "h23" : !systemUses12Hour();
}

/** The language a time is written in: English, 12-hour or 24-hour, never the computer's words. */
export function timeLocale(): string {
  return uses24Hour() ? "en-GB" : "en-US";
}

/** Options for a bare time of day: 24-hour times always have two-digit hours. */
export function timeOfDayOptions(): Intl.DateTimeFormatOptions {
  const h24 = uses24Hour();
  return {
    hour: h24 ? "2-digit" : "numeric",
    minute: "2-digit",
    hourCycle: h24 ? "h23" : "h12",
    numberingSystem: "latn",
  };
}

export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  if (isToday) {
    return date.toLocaleTimeString(timeLocale(), timeOfDayOptions());
  }
  return `${formatShortDate(date)} ${formatTimeOfDay(date)}`;
}

/** Human-friendly relative time string (e.g. "3m ago", "2d ago"). */
export function formatRelativeTime(sentAt: string): string {
  const now = Date.now();
  const then = new Date(sentAt).getTime();
  const diffMs = now - then;
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return formatDate(sentAt);
}

/** A full date and time for a tooltip, in the device's date format and clock; "—" when unreadable. */
export function formatEditedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return formatDateTime(date);
}
