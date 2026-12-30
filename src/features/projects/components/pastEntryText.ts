/** The words and tags of past workers and ended leads on the project's page. */

import { formatRelativeDate } from "../../../shared/utils/formatDate";
import { formatTimeOfDay } from "../../../shared/utils/formatTime";
import type { PastWorker, PastWorkerEnd } from "../state/useWorkerHistoryStore";

/** How a tag looks: its words and its colour classes. */
export interface TagLook {
  text: string;
  className: string;
  dot: string;
}

const MUTED_TAG = "border-rim-line-strong text-rim-text-muted";

/** The tag of a session that ended in a way that is not known. */
export const ENDED_TAG: TagLook = {
  text: "Ended",
  className: MUTED_TAG,
  dot: "bg-rim-text-faint",
};

const END_TAGS: Record<Exclude<PastWorkerEnd, "running">, TagLook> = {
  done: {
    text: "Done",
    className: "border-rim-success/40 text-rim-success",
    dot: "bg-rim-success",
  },
  stopped: { ...ENDED_TAG, text: "Stopped" },
  failed: {
    text: "Failed",
    className: "border-rim-danger/40 text-rim-danger",
    dot: "bg-rim-danger",
  },
  ended_with_lead: {
    text: "Ended with its lead",
    className: "border-rim-warm/40 text-rim-warm",
    dot: "bg-rim-warm",
  },
  app_closed: { ...ENDED_TAG, text: "Ended when RIM closed" },
};

/** The tag of a past entry: how it ended, or what its clean-up removed. */
export function tagOf(entry: PastWorker): TagLook {
  if (entry.cleaned === "all") return { ...ENDED_TAG, text: "Cleaned up" };
  if (entry.cleaned === "folder") {
    return { ...ENDED_TAG, text: entry.folderKept ? "Worktrees removed" : "Folder removed" };
  }
  return END_TAGS[entry.end === "running" ? "app_closed" : entry.end];
}

/** What a cleaned entry's line says was removed, and whether its folder stayed. */
export function cleanedText(entry: PastWorker): string {
  if (entry.folderKept) {
    const removed =
      entry.cleaned === "all"
        ? "Worktrees and branch removed."
        : "Worktrees removed; the branch stays.";
    return `${removed} The folder still holds files the ${entry.role} wrote or changed.`;
  }
  return entry.cleaned === "all"
    ? "Folder and branch removed."
    : "Folder removed; the branch stays.";
}

/** Whether `iso` is today on this device. */
function isToday(iso: string): boolean {
  return new Date(iso).toDateString() === new Date().toDateString();
}

/**
 * When a session ran: its start and end times today, else how many days ago it started.
 *
 * @param endedAt - When it ended, or `null` when unknown.
 */
export function whenText(startedAt: string, endedAt: string | null): string {
  if (!isToday(startedAt)) return formatRelativeDate(startedAt).toLowerCase();
  const start = formatTimeOfDay(startedAt);
  return endedAt === null ? start : `${start}–${formatTimeOfDay(endedAt)}`;
}
