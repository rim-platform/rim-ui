/** Which repositories of a project's folder a lead started from the dialog gets. */

import type { ReposCheck } from "../../../projects/hooks/useProjectRepos";
import { MAX_FOLDER_REPOS, type ProjectRepo } from "../../acp/workerFolder";

/** Whether the person has to choose the repositories a lead gets, as the folder holds too many. */
export function needsChoice(repos: readonly ProjectRepo[]): boolean {
  return repos.length > MAX_FOLDER_REPOS;
}

/** The repositories a lead gets, of those in the folder. */
export function leadRepos(
  repos: readonly ProjectRepo[],
  chosen: ReadonlySet<string>,
): ProjectRepo[] {
  return needsChoice(repos) ? repos.filter((repo) => chosen.has(repo.repo)) : [...repos];
}

/**
 * What a lead can start with, given what was read of the project's folder and the repositories the
 * person ticked.
 *
 * @returns The repositories to name, `undefined` for all of them, or `null` while it can't start.
 */
export function leadStartRepos(
  check: ReposCheck,
  chosen: ReadonlySet<string>,
): { repos: string[] | undefined } | null {
  if (check.kind !== "read") return null;
  if (!needsChoice(check.repos)) return { repos: undefined };
  const repos = leadRepos(check.repos, chosen).map((repo) => repo.repo);
  return repos.length >= 1 && repos.length <= MAX_FOLDER_REPOS ? { repos } : null;
}
