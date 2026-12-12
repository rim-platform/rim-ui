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
