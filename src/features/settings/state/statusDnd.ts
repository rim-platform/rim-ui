import type { QueryClient } from "@tanstack/react-query";

import { queryKeys } from "../../../core/query/keys";
import { getStatusExpiry } from "./statusExpiry";

const STATUS_DND_KEY = "rim_status_dnd";

/** Remembers on this device that `statusText` was set as Do not disturb. */
export function markStatusDnd(statusText: string): void {
  localStorage.setItem(STATUS_DND_KEY, statusText);
}

/** Forgets that the status is Do not disturb. */
export function clearStatusDnd(): void {
  localStorage.removeItem(STATUS_DND_KEY);
}

/**
 * Whether Do not disturb from the status is on: it was set here, the status still reads the same
 * (a change from another device ends it) and its expiry, if any, has not passed.
 */
export function isStatusDndActive(
  currentStatusText: string | null | undefined,
  now: number = Date.now(),
): boolean {
  const marked = localStorage.getItem(STATUS_DND_KEY);
  if (!marked || currentStatusText !== marked) return false;
  const expiry = getStatusExpiry();
  return !expiry || new Date(expiry).getTime() > now;
}

/** The signed-in person's status text as the cache holds it, or null when unknown or unset. */
export function currentStatusText(qc: QueryClient): string | null {
  return qc.getQueryData<{ statusText?: string | null }>(queryKeys.me)?.statusText ?? null;
}

/** The ready-made statuses of older versions, in Czech, and the current wording of each. */
const LEGACY_STATUSES: Record<string, { text: string; dnd: boolean }> = {
  "\u{1F355} Na ob\u011bd\u011b": { text: "\u{1F355} Out for lunch", dnd: false },
  "\u{1F507} Neru\u0161it": { text: "\u{1F507} Do not disturb", dnd: true },
  "\u{1F4C5} V meetingu": { text: "\u{1F4C5} In a meeting", dnd: false },
  "\u{1F3E0} Pracuji z domu": { text: "\u{1F3E0} Working from home", dnd: false },
};

/**
 * The current wording of a status that exactly equals an old Czech ready-made one, and whether it
 * is Do not disturb; null when it is not one.
 */
export function legacyStatusReplacement(
  statusText: string | null | undefined,
): { text: string; dnd: boolean } | null {
  return (statusText ? LEGACY_STATUSES[statusText] : undefined) ?? null;
}
