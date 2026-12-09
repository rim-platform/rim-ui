/**
 * Follows the person's active Copilot tasks while the desktop app runs: every 30 seconds it asks
 * GitHub for each one's state, one request at a time, keeps it in the task list and raises a
 * notice when the task starts waiting, opens a pull request, finishes or fails.
 */

import { useEffect } from "react";

import { useAccountVault } from "../../../core/accountVault/accountVault";
import { logger } from "../../../core/logger";
import { detectPlatform } from "../../../core/runtime/runtime";
import { CloudAgentError, githubTask, type CloudTaskInfo } from "./cloudAgentsIpc";
import { notifyCloudTask, type CloudTaskNotice } from "./cloudTaskNotices";
import { isActiveCloudTask, useCloudTasksStore, type CloudTask } from "./useCloudTasksStore";

/** How often active tasks are checked. */
export const CLOUD_POLL_MS = 30_000;

/** How old a task may be and still be checked. */
const POLL_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const FAILED_STATES: ReadonlySet<string> = new Set(["failed", "timed_out", "cancelled"]);

/** Whether the hook is mounted in the desktop app with the vault unlocked. */
let enabled = false;
/** Whether GitHub rejected the token, which stops checking until it is connected again. */
let halted = false;
/** Whether a round of checks is running. */
let running = false;
let timer: ReturnType<typeof setInterval> | null = null;

/** The Copilot tasks to check now: active, and sent within the last 7 days. */
function pollable(now: number = Date.now()): CloudTask[] {
  return useCloudTasksStore
    .getState()
    .tasks.filter(
      (task) =>
        task.provider === "github" &&
        task.owner !== null &&
        task.repo !== null &&
        isActiveCloudTask(task) &&
        now - new Date(task.createdAt).getTime() <= POLL_AGE_MS,
    );
}

/** Starts the interval while there is something to check, and stops it otherwise. */
function sync(): void {
  const wanted = enabled && !halted && pollable().length > 0;
  if (wanted && timer === null) {
    timer = setInterval(() => void pollCloudTasksOnce(), CLOUD_POLL_MS);
  } else if (!wanted && timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

/** The notice a change from `before` to `after` raises, or `null` for none. */
export function cloudTaskChange(
  before: CloudTask,
  after: CloudTask,
): CloudTaskNotice["kind"] | null {
  if (after.pullRequestOpened && !before.pullRequestOpened) return "pull_request";
  if (after.state === before.state) return null;
  if (after.state === "waiting_for_user") return "waiting";
  if (after.state === "completed" || (after.state === "idle" && !after.pullRequestOpened)) {
    return "finished";
  }
  if (FAILED_STATES.has(after.state)) return "failed";
  return null;
}

/** The task as GitHub reports it now. */
function updated(task: CloudTask, info: CloudTaskInfo): CloudTask {
  const changed = info.state !== task.state || info.pullRequestOpened !== task.pullRequestOpened;
  return {
    ...task,
    state: info.state,
    pullRequestOpened: info.pullRequestOpened,
    errorMessage: info.errorMessage,
    link: info.htmlUrl ?? task.link,
    updatedAt: changed ? new Date().toISOString() : task.updatedAt,
  };
}

/**
 * Checks each active Copilot task once, one after another. A rejected token stops checking
 * until {@link resumeCloudTaskPolling}; any other failure waits for the next round.
 */
export async function pollCloudTasksOnce(): Promise<void> {
  if (running || halted || !enabled) return;
  running = true;
  try {
    for (const task of pollable()) {
      try {
        const info = await githubTask(task.owner!, task.repo!, task.taskId);
        const current = useCloudTasksStore.getState().tasks.find((item) => item.key === task.key);
        if (!current) continue;
        const next = updated(current, info);
        useCloudTasksStore.getState().upsert(next);
        const kind = cloudTaskChange(current, next);
        if (kind) notifyCloudTask({ kind, task: next });
      } catch (error) {
        if (error instanceof CloudAgentError && error.failure.kind === "token_rejected") {
          halted = true;
          break;
        }
        logger.debug("[RIM:agents] could not read a Copilot task", error);
      }
      if (!enabled) break;
    }
  } finally {
    running = false;
    sync();
  }
}

/** Starts checking Copilot tasks again, after GitHub was connected anew. */
export function resumeCloudTaskPolling(): void {
  halted = false;
  sync();
}

/** Puts the checking back as it starts, for tests. */
export function resetCloudTaskPollingForTests(): void {
  enabled = false;
  halted = false;
  running = false;
  if (timer !== null) clearInterval(timer);
  timer = null;
}

/** Checks active Copilot tasks while the desktop app runs with the vault unlocked. */
export function useCloudTaskPolling(): void {
  const { account } = useAccountVault();
  useEffect(() => {
    if (detectPlatform() !== "desktop" || account === null) return;
    enabled = true;
    halted = false;
    sync();
    const unsubscribe = useCloudTasksStore.subscribe(sync);
    return () => {
      unsubscribe();
      enabled = false;
      sync();
    };
  }, [account]);
}
