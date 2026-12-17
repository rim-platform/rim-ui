/**
 * Git worktrees the desktop app makes for agent team workers, and the names they get.
 */

import { callDesktop } from "./desktopIpc";

/** A worker's folder the desktop app made: its session's folder, the worktree and the branch. */
export interface WorkerFolder {
  folder: string;
  worktree: string;
  branch: string;
}

/**
 * Asks the desktop app to make a git worktree for a worker of a project.
 *
 * @param projectFolder - The project's folder, a full path.
 * @param slug - The worker's folder and branch name: lowercase letters, digits and hyphens.
 * @returns The folder made. Rejects with the app's sentence when it can't.
 */
export function makeWorkerFolder(projectFolder: string, slug: string): Promise<WorkerFolder> {
  return callDesktop<WorkerFolder>("agent_runner_make_worker_folder", { projectFolder, slug });
}

const SUFFIX_LENGTH = 6;
const SUFFIX_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
/** Longest part of a slug taken from the worker's name. */
const MAX_NAME_PART = 41;

/** Six random lowercase letters or digits. */
function randomSuffix(): string {
  const values = crypto.getRandomValues(new Uint8Array(SUFFIX_LENGTH));
  return Array.from(values, (value) => SUFFIX_ALPHABET[value % SUFFIX_ALPHABET.length]).join("");
}

/**
 * A worker's slug from its name: lowercase, runs of other characters as one hyphen, trimmed of
 * hyphens, cut to 41 characters, then `-` and 6 random lowercase letters or digits.
 * A name with nothing left uses `worker`.
 *
 * @param name - The worker's name.
 * @param random - Gives the 6-character suffix; random by default.
 */
export function workerSlug(name: string, random: () => string = randomSuffix): string {
  const part = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_NAME_PART)
    .replace(/-+$/g, "");
  return `${part || "worker"}-${random()}`;
}
