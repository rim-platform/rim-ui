import { useMemo } from "react";

import {
  useWorkerHistoryStore,
  type PastWorker,
  type PastWorkerRole,
} from "../state/useWorkerHistoryStore";

/** The project's ended entries of `role` on this device, newest first. */
function useEnded(projectId: string, role: PastWorkerRole): PastWorker[] {
  const all = useWorkerHistoryStore((s) => s.workers);
  return useMemo(
    () =>
      all
        .filter(
          (entry) =>
            entry.projectId === projectId && entry.role === role && entry.end !== "running",
        )
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    [all, projectId, role],
  );
}

/**
 * The project's ended workers on this device, newest first, without those still running and
 * without leads.
 *
 * @param projectId - The project whose workers to list.
 * @returns The entries, a new list only when the stored entries change.
 */
export function useEndedWorkers(projectId: string): PastWorker[] {
  return useEnded(projectId, "worker");
}

/**
 * The project's ended leads with a folder of their own on this device, newest first, without those
 * still running.
 *
 * @param projectId - The project whose leads to list.
 * @returns The entries, a new list only when the stored entries change.
 */
export function useEndedLeads(projectId: string): PastWorker[] {
  return useEnded(projectId, "lead");
}
