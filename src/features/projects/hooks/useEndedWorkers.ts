import { useMemo } from "react";

import { useWorkerHistoryStore, type PastWorker } from "../state/useWorkerHistoryStore";

/**
 * The project's ended workers on this device, newest first, without those still running.
 *
 * @param projectId - The project whose workers to list.
 * @returns The entries, a new list only when the stored entries change.
 */
export function useEndedWorkers(projectId: string): PastWorker[] {
  const all = useWorkerHistoryStore((s) => s.workers);
  return useMemo(
    () =>
      all
        .filter((worker) => worker.projectId === projectId && worker.end !== "running")
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    [all, projectId],
  );
}
