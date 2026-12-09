/**
 * The notices of cloud tasks: that one was sent, and the changes RIM sees in a Copilot task.
 * Sending is always a toast. A change is a toast at the RIM window and a desktop notification
 * away from it, following the device's notification settings and the open workspace's pause and
 * quiet hours, as agent session notices do.
 */

import { logger } from "../../../core/logger";
import { detectPlatform } from "../../../core/runtime/runtime";
import { toast, useToastStore } from "../../../shared/toast/useToastStore";
import { openExternalUrl } from "../../../shared/ui/contextMenu/menuActions";
import { windowHasFocus } from "../../../shared/utils/windowFocus";
import { showDesktopNotification } from "../../notifications/runtime/desktopNotification";
import { useNotificationSettingsStore } from "../../notifications/state/useNotificationSettingsStore";
import { agentNoticesQuiet } from "../runtime/agentSessionNotifications";
import type { CloudTask } from "./useCloudTasksStore";

/** What a cloud task notice is about. */
export interface CloudTaskNotice {
  kind: "sent" | "waiting" | "pull_request" | "finished" | "failed";
  task: CloudTask;
}

/** Where the list of cloud tasks is, for the notices that point to it. */
const LIST_HINT = "It's listed under Agent sessions › Cloud.";

/** How a failed task ended, as the title says it. */
function failedHow(task: CloudTask): string {
  if (task.state === "timed_out") return "timed out";
  if (task.state === "cancelled") return "was cancelled";
  return "failed";
}

/** The notice's title and body. */
export function formatCloudTaskNotice(notice: CloudTaskNotice): { title: string; body: string } {
  const { task } = notice;
  const title =
    notice.kind === "sent"
      ? `Sent to ${task.agentLabel}`
      : notice.kind === "waiting"
        ? "Copilot is waiting for you"
        : notice.kind === "pull_request"
          ? "Copilot opened a pull request"
          : notice.kind === "finished"
            ? "Copilot finished"
            : `Copilot's task ${failedHow(task)}`;
  const quoted = `“${task.firstLine}”`;
  const body =
    task.provider === "github" && task.owner && task.repo
      ? `${quoted} in ${task.owner}/${task.repo}`
      : quoted;
  return { title, body };
}

/** The toast's button to the task at its provider, when it has a link. */
function openAction(task: CloudTask) {
  if (!task.link) return undefined;
  const link = task.link;
  const label = task.provider === "github" ? "Open on GitHub ↗" : "Open on claude.ai ↗";
  return { label, onClick: () => openExternalUrl(link) };
}

/** The id of a task's toast, so a newer notice of it replaces the one showing. */
function toastId(task: CloudTask): string {
  return `cloud-task-${task.key}`;
}

/**
 * Tells the person about the notice: `sent` always as a toast; the others as a toast while they
 * are at the window, a desktop notification while they are away, and nothing while
 * notifications are held back.
 */
export function notifyCloudTask(notice: CloudTaskNotice): void {
  if (detectPlatform() !== "desktop" || typeof document === "undefined") return;
  const { title, body } = formatCloudTaskNotice(notice);
  const pointsToList = notice.kind === "sent" || notice.kind === "pull_request";
  const description = pointsToList ? `${body}. ${LIST_HINT}` : body;
  if (notice.kind === "sent" || (!agentNoticesQuiet() && windowHasFocus())) {
    useToastStore.getState().remove(toastId(notice.task));
    const show =
      notice.kind === "waiting"
        ? toast.warning
        : notice.kind === "failed"
          ? toast.error
          : notice.kind === "sent"
            ? toast.info
            : toast.success;
    show(title, { id: toastId(notice.task), description, action: openAction(notice.task) });
    return;
  }
  if (agentNoticesQuiet()) return;
  showDesktopNotification({
    title,
    body,
    sound: useNotificationSettingsStore.getState().soundEnabled,
  }).catch((error: unknown) => {
    logger.debug("[RIM:agents] cloud task notification unavailable", error);
  });
}
