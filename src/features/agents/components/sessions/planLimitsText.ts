import type { PlanLimit, PlanLimitWindow, PlanLimits } from "../../acp/acpClient";
import { formatShare } from "./contextUse";

/** The windows in the order they are shown. */
export const PLAN_LIMIT_ORDER: readonly PlanLimitWindow[] = ["five_hour", "seven_day"];

const WARM_FROM = 0.8;
const DANGER_FROM = 0.95;

/** @returns The text colour class for `limit`. */
export function limitColorClass(limit: PlanLimit): string {
  if (limit.reached || limit.share >= DANGER_FROM) return "text-rim-danger";
  if (limit.share >= WARM_FROM) return "text-rim-warm";
  return "text-rim-text-muted";
}

/** @returns `share` as a percent for display, never above 100%. */
function percent(share: number): string {
  return formatShare(Math.min(1, share));
}

/** @returns The window's short text in the session bar. */
export function limitLabel(window: PlanLimitWindow, limit: PlanLimit): string {
  if (limit.reached) return window === "five_hour" ? "5h limit reached" : "Weekly limit reached";
  return `${window === "five_hour" ? "5h" : "Week"} ${percent(limit.share)}`;
}

/** @returns When a window resets: the time today, else the weekday, date and time. */
export function formatReset(resetsAt: number, now: Date = new Date()): string {
  const at = new Date(resetsAt);
  const sameDay = at.toDateString() === now.toDateString();
  return new Intl.DateTimeFormat(
    undefined,
    sameDay
      ? { hour: "2-digit", minute: "2-digit" }
      : { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" },
  ).format(at);
}

/** @returns The tooltip line of a window, such as `5-hour limit: 12% used · resets 14:00`. */
export function limitLine(window: PlanLimitWindow, limit: PlanLimit, now?: Date): string {
  const name = window === "five_hour" ? "5-hour limit" : "Weekly limit";
  const reset = limit.resetsAt === null ? "" : ` · resets ${formatReset(limit.resetsAt, now)}`;
  return `${name}: ${percent(limit.share)} used${reset}`;
}

/** @returns The limits present, in display order. */
export function shownLimits(limits: PlanLimits | null): [PlanLimitWindow, PlanLimit][] {
  const shown: [PlanLimitWindow, PlanLimit][] = [];
  for (const window of PLAN_LIMIT_ORDER) {
    const limit = limits?.[window];
    if (limit) shown.push([window, limit]);
  }
  return shown;
}

/** @returns The accessible name for the limits, such as `Plan limits: 5-hour 12% used`. */
export function limitsAriaLabel(shown: [PlanLimitWindow, PlanLimit][]): string {
  const parts = shown.map(([window, limit]) => {
    const name = window === "five_hour" ? "5-hour" : "weekly";
    return limit.reached ? `${name} limit reached` : `${name} ${percent(limit.share)} used`;
  });
  return `Plan limits: ${parts.join(", ")}`;
}
