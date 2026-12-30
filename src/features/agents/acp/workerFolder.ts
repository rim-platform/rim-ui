/**
 * Git worktrees the desktop app makes for agent team leads and workers, and the names they get.
 */

import { callDesktop } from "./desktopIpc";

/**
 * A worker's folder the desktop app made: its session's folder, the worktree (or the folder
 * holding the worktrees) and the branch.
 */
export interface WorkerFolder {
  folder: string;
  worktree: string;
  branch: string;
  /**
   * The repository folder names given worktrees; empty when the project's folder is one
   * repository.
   */
  repos: string[];
  /** Where each repository started, in the order of `repos`; one entry for one repository. */
  bases: WorkerBase[];
}

/** Where one repository of a worker started: the repository, the commit and its branch then. */
export interface WorkerBase {
  /** The repository's folder name in the project's folder; empty for one repository. */
  repo: string;
  /** The repository's top folder, a full path: the original checkout, not the worktree. */
  repository: string;
  /** The full commit id the worktree started from. */
  sha: string;
  /** The branch the repository was on then, or `HEAD` when detached. */
  branch: string;
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

/** A stored repository start, or `null` when it is not well formed. */
export function readWorkerBase(value: unknown): WorkerBase | null {
  if (typeof value !== "object" || value === null) return null;
  const { repo, repository, sha, branch } = value as Record<string, unknown>;
  if (!isString(repo) || !isString(repository) || !isString(sha) || !isString(branch)) return null;
  return { repo, repository, sha, branch };
}

/** A stored folder the desktop app made, or `null` when any part of it is not well formed. */
export function readWorkerFolder(value: unknown): WorkerFolder | null {
  if (typeof value !== "object" || value === null) return null;
  const { folder, worktree, branch, repos, bases } = value as Record<string, unknown>;
  if (!isString(folder) || !isString(worktree) || !isString(branch)) return null;
  if (folder === "" || worktree === "" || branch === "") return null;
  if (!Array.isArray(repos) || !repos.every(isString) || !Array.isArray(bases)) return null;
  const read = bases.flatMap((base) => readWorkerBase(base) ?? []);
  if (read.length !== bases.length) return null;
  return { folder, worktree, branch, repos: [...repos], bases: read };
}

/** The state of one repository in a project's folder. */
export interface ProjectRepo {
  /** The repository's folder name in the project's folder; empty for one repository. */
  repo: string;
  /** The branch checked out, or `HEAD` when detached. */
  branch: string;
  /** Entries `git status` lists. */
  uncommitted: number;
}

/** The most repositories one lead or worker gets worktrees of. */
export const MAX_FOLDER_REPOS = 20;

/** One commit on a worker's branch. */
export interface CommitLine {
  /** The commit id's first 7 characters. */
  sha: string;
  /** The commit's subject, at most 200 characters. */
  subject: string;
}

/** One file a worker's branch changed; `null` counts mean a binary file. */
export interface FileChange {
  path: string;
  added: number | null;
  removed: number | null;
}

/** What changed in one repository of a worker since it started, read from git. */
export interface RepoChanges {
  repo: string;
  /** The worker's branch, `rim/<slug>`. */
  branch: string;
  baseSha: string;
  baseBranch: string;
  branchExists: boolean;
  folderExists: boolean;
  /** Newest first, at most 100. */
  commits: CommitLine[];
  moreCommits: boolean;
  /** Sorted by path, at most 500. */
  files: FileChange[];
  moreFiles: boolean;
  /** Lines added over all files; binary files count 0. */
  added: number;
  /** Lines removed over all files; binary files count 0. */
  removed: number;
  /** Whether the branch's tip is in {@link RepoChanges.mergedInto}. */
  merged: boolean;
  /**
   * The branch the merge was checked against: the one the worker started from, or the current
   * branch when that one is gone; `null` when the repository's current commit is on no branch.
   */
  mergedInto: string | null;
  /** Entries `git status` lists in the worker's folder; 0 when it's gone or git can't read it. */
  uncommitted: number;
  /** Files and folders git ignores in the worker's folder; 0 when it's gone or unreadable. */
  ignored: number;
  /** The first 20 of those, sorted, relative to the folder; a folder ends with `/`. */
  ignoredPaths: string[];
  /**
   * Whether git read the folder's status: `false` when the folder exists and git couldn't list its
   * uncommitted changes or the files it ignores.
   */
  statusRead: boolean;
}

/** What a clean-up left. */
export interface CleanedWorker {
  /**
   * Whether the top folder of a worker of several repositories is still there, holding files the
   * worker wrote or changed.
   */
  folderKept: boolean;
}

/** What a clean-up may lose, each `false` unless the person agreed. */
export interface CleanWorkerOptions {
  /** Delete only the folder and keep the branch. */
  keepBranch: boolean;
  /** Lose the folder's uncommitted changes. */
  discardUncommitted: boolean;
  /** Lose the files git ignores in the folder, such as build output. */
  discardIgnored: boolean;
  /** Lose the branch's commits that aren't merged. */
  discardUnmerged: boolean;
}

/**
 * Asks the desktop app to make a git worktree for a worker of a project.
 *
 * @param projectFolder - The project's folder, a full path.
 * @param slug - The worker's folder and branch name: lowercase letters, digits and hyphens.
 * @param repos - When the folder holds several repositories: the ones, by folder name, to make
 *   worktrees of; all of them when left out. Refused for a folder that is one repository.
 * @param from - The top folder of the lead's worktree to start from; the project's folder when
 *   left out.
 * @returns The folder made. Rejects with the app's sentence when it can't.
 */
export function makeWorkerFolder(
  projectFolder: string,
  slug: string,
  repos?: readonly string[],
  from?: string,
): Promise<WorkerFolder> {
  return callDesktop<WorkerFolder>("agent_runner_make_worker_folder", {
    projectFolder,
    slug,
    repos: repos ?? null,
    from: from ?? null,
  });
}

/**
 * Asks the desktop app for the branch and uncommitted changes of each repository in a project's
 * folder.
 *
 * @param projectFolder - The project's folder, a full path.
 * @returns One entry per repository. Rejects with the app's sentence when it can't.
 */
export function projectRepos(projectFolder: string): Promise<ProjectRepo[]> {
  return callDesktop<ProjectRepo[]>("agent_runner_project_repos", { projectFolder });
}

/**
 * Asks the desktop app what an ended worker changed in each repository since it started.
 *
 * @param worktree - The worker's top folder, as `WorkerFolder.worktree` gave it.
 * @param bases - Where each repository started, as `WorkerFolder.bases` gave them.
 * @returns One entry per repository. Rejects with the app's sentence when it can't.
 */
export function workerChanges(
  worktree: string,
  bases: readonly WorkerBase[],
): Promise<RepoChanges[]> {
  return callDesktop<RepoChanges[]>("agent_runner_worker_changes", { worktree, bases });
}

/**
 * Asks the desktop app to delete an ended worker's folder and, unless kept, its branch. The app
 * checks first and changes nothing when uncommitted changes, files git ignores or commits not
 * merged would be lost without the person's agreement; a folder whose status git can't read needs
 * both the uncommitted changes and the ignored files agreed to.
 *
 * @param worktree - The worker's top folder, as `WorkerFolder.worktree` gave it.
 * @param bases - Where each repository started, as `WorkerFolder.bases` gave them.
 * @param options - What the person agreed to lose, and whether to keep the branch.
 * @returns Whether the top folder stayed. Rejects with the app's sentence when it refused or
 *   failed.
 */
export function cleanWorker(
  worktree: string,
  bases: readonly WorkerBase[],
  options: CleanWorkerOptions,
): Promise<CleanedWorker> {
  return callDesktop<CleanedWorker>("agent_runner_clean_worker", {
    worktree,
    bases,
    keepBranch: options.keepBranch,
    discardUncommitted: options.discardUncommitted,
    discardIgnored: options.discardIgnored,
    discardUnmerged: options.discardUnmerged,
  });
}

/**
 * Asks the desktop app to open an ended worker's folder in the computer's file manager.
 *
 * @param worktree - The worker's top folder, as `WorkerFolder.worktree` gave it.
 * @returns Resolves once opened. Rejects with the app's sentence when it can't.
 */
export function openWorkerFolder(worktree: string): Promise<void> {
  return callDesktop<void>("agent_runner_open_worker_folder", { worktree });
}

const SUFFIX_LENGTH = 6;
const SUFFIX_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
/** Longest part of a slug taken from the worker's name. */
const MAX_NAME_PART = 41;

/** Six random lowercase letters or digits, as {@link workerSlug} ends a slug. */
export function randomSuffix(): string {
  const values = crypto.getRandomValues(new Uint8Array(SUFFIX_LENGTH));
  return Array.from(values, (value) => SUFFIX_ALPHABET[value % SUFFIX_ALPHABET.length]).join("");
}

/**
 * A worker's slug from its name: lowercase without accents, runs of other characters as one
 * hyphen, trimmed of hyphens, cut to 41 characters, then `-` and 6 random lowercase letters or
 * digits.
 * A name with nothing left uses `worker`.
 *
 * @param name - The worker's name.
 * @param random - Gives the 6-character suffix; random by default.
 */
export function workerSlug(name: string, random: () => string = randomSuffix): string {
  const part = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_NAME_PART)
    .replace(/-+$/g, "");
  return `${part || "worker"}-${random()}`;
}
