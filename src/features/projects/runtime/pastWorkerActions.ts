/**
 * What the project page does with the branch and folder of a past worker or an ended lead.
 */

import { toast } from "../../../shared/toast";
import { copyToClipboard } from "../../../shared/ui/contextMenu/menuActions";
import {
  cleanWorker,
  openWorkerFolder,
  type CleanedWorker,
  type CleanWorkerOptions,
} from "../../agents/acp/workerFolder";
import {
  agentSessionOf,
  isLiveStatus,
  useAgentSessionsStore,
} from "../../agents/state/useAgentSessionsStore";
import { useWorkerHistoryStore, type PastWorker } from "../state/useWorkerHistoryStore";

/** The message of an error the desktop app gave. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Copies a worker's branch name and says so. */
export function copyBranchName(branch: string): void {
  copyToClipboard(branch, "Branch name copied");
}

/** Opens a worker's folder in the file manager, or says why it can't. */
export function openFolderOf(worktree: string): void {
  openWorkerFolder(worktree).catch((error: unknown) => {
    toast.error(errorMessage(error));
  });
}

/** Why the entry can't be cleaned up now: its session runs. `null` when it can. */
export function cleanUpRefusal({ id, role }: Pick<PastWorker, "id" | "role">): string | null {
  const session = agentSessionOf(id);
  return session !== undefined && isLiveStatus(session.status)
    ? `This ${role} is running. Stop it before you clean it up.`
    : null;
}

/**
 * Deletes the folder of a past worker or an ended lead and, unless kept, its branch, and notes it in
 * its entry. A lead cleaned up is no longer offered to reopen, since its folder is gone.
 *
 * @param options - What the person agreed to lose, and whether to keep the branch.
 * @returns Whether the top folder stayed. Rejects with the sentence that says why when its session
 *   runs, or when the desktop app refused or failed.
 */
export async function cleanPastEntry(
  entry: PastWorker,
  options: CleanWorkerOptions,
): Promise<CleanedWorker> {
  const refusal = cleanUpRefusal(entry);
  if (refusal !== null) throw new Error(refusal);
  const cleaned = await cleanWorker(entry.worktree, entry.bases, options);
  useWorkerHistoryStore.getState().update(entry.id, {
    cleaned: options.keepBranch ? "folder" : "all",
    folderKept: cleaned.folderKept,
  });
  const { recent, upsert } = useAgentSessionsStore.getState();
  const session = recent.find((item) => item.key === entry.id);
  if (session) upsert({ ...session, canReopen: false });
  return cleaned;
}
