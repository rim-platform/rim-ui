/**
 * What the project page does with a past worker's branch and folder, saying in a toast how it
 * went.
 */

import { toast } from "../../../shared/toast";
import { copyToClipboard } from "../../../shared/ui/contextMenu/menuActions";
import { openWorkerFolder } from "../../agents/acp/workerFolder";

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
