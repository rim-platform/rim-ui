import { useId } from "react";

import { Button } from "../../../../shared/ui/Button";
import { BaseBranch, CodeName } from "../../../projects/components/LeadBranch";
import type { ReposCheck } from "../../../projects/hooks/useProjectRepos";
import { MAX_FOLDER_REPOS, type ProjectRepo } from "../../acp/workerFolder";
import { showInvisibleCharacters } from "../../runtime/invisibleCharacters";
import { leadRepos, needsChoice } from "./leadRepos";
import { LABEL_CLASS } from "./sessionText";

/** The most repositories with uncommitted changes named one by one. */
const NAMED_UNCOMMITTED = 5;

/**
 * Where a lead to be started works, in the start dialog: its new branch and what it starts from,
 * the repositories to choose when the project's folder holds too many, and the uncommitted changes
 * it won't have. While the folder is being checked it says so, and when that failed, why.
 *
 * @param branch - The branch the lead gets.
 * @param chosen - The repositories ticked, by folder name.
 */
export function LeadFolderInfo({
  check,
  onCheckAgain,
  branch,
  chosen,
  onChoose,
}: {
  check: ReposCheck;
  onCheckAgain: () => void;
  branch: string;
  chosen: ReadonlySet<string>;
  onChoose: (chosen: ReadonlySet<string>) => void;
}) {
  if (check.kind === "checking") {
    return (
      <p role="status" className="text-xs text-rim-text-muted">
        Checking the project&apos;s folder…
      </p>
    );
  }
  if (check.kind === "failed") {
    return (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-rim-danger">
          {showInvisibleCharacters(check.message)}
        </p>
        <Button type="button" size="sm" variant="secondary" onClick={onCheckAgain}>
          Check again
        </Button>
      </div>
    );
  }
  const { repos } = check;
  return (
    <div className="space-y-2">
      {needsChoice(repos) && <RepoChoice repos={repos} chosen={chosen} onChoose={onChoose} />}
      <p className="text-xs text-rim-text-muted">
        <WorksIn repos={repos} branch={branch} /> Its workers start from that branch.
      </p>
      <UncommittedWarning repos={leadRepos(repos, chosen)} />
    </div>
  );
}

/** The sentence that says what folder RIM makes for the lead, and on which branch. */
function WorksIn({ repos, branch }: { repos: readonly ProjectRepo[]; branch: string }) {
  if (repos.length === 1 && repos[0].repo === "") {
    return (
      <>
        Works in a new git worktree next to the project&apos;s folder, on{" "}
        <CodeName>{branch}</CodeName> from <BaseBranch branch={repos[0].branch} />.
      </>
    );
  }
  const of = needsChoice(repos)
    ? "a worktree of each repository you choose, all"
    : repos.length === 1
      ? "a worktree of its 1 repository,"
      : `a worktree of each of its ${repos.length} repositories, all`;
  return (
    <>
      Works in a new folder next to the project&apos;s, with {of} on <CodeName>{branch}</CodeName>.
    </>
  );
}

/** What isn't committed in the repositories the lead gets, which it won't have; or nothing. */
export function UncommittedWarning({ repos }: { repos: readonly ProjectRepo[] }) {
  const changed = repos.filter((repo) => repo.uncommitted > 0);
  const files = changed.reduce((sum, repo) => sum + repo.uncommitted, 0);
  if (files === 0) return null;
  const one = files === 1;
  const named = changed.filter((repo) => repo.repo !== "").slice(0, NAMED_UNCOMMITTED);
  const more = named.length === 0 ? 0 : changed.length - named.length;
  return (
    <p className="text-xs text-rim-warm">
      {one ? "1 file" : `${files} files`} in the project&apos;s folder {one ? "has" : "have"}{" "}
      uncommitted changes
      {named.map((repo, index) => (
        <span key={repo.repo}>
          {index === 0 ? ": " : ", "}
          <CodeName>{repo.repo}</CodeName> ({repo.uncommitted})
        </span>
      ))}
      {more > 0 && ` and ${more} more`}. The lead won&apos;t have {one ? "it" : "them"}. Commit{" "}
      {one ? "it" : "them"} first if it needs {one ? "it" : "them"}.
    </p>
  );
}

/** The repositories of a folder that holds too many, to tick the ones the lead gets. */
function RepoChoice({
  repos,
  chosen,
  onChoose,
}: {
  repos: readonly ProjectRepo[];
  chosen: ReadonlySet<string>;
  onChoose: (chosen: ReadonlySet<string>) => void;
}) {
  const baseId = useId();
  const count = leadRepos(repos, chosen).length;
  const toggle = (name: string) => {
    const next = new Set(chosen);
    if (!next.delete(name)) next.add(name);
    onChoose(next);
  };
  return (
    <fieldset className="min-w-0" aria-describedby={`${baseId}-count`}>
      <legend className={LABEL_CLASS}>Repositories</legend>
      <p id={`${baseId}-count`} role="status" className="mb-1 text-xs text-rim-text-muted">
        The project&apos;s folder holds {repos.length} repositories. Choose 1 to {MAX_FOLDER_REPOS}{" "}
        for the lead: {count} chosen.
      </p>
      <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-rim-line px-3 py-2">
        {repos.map((repo) => (
          <li key={repo.repo}>
            <label className="flex items-center gap-2 text-sm text-rim-text">
              <input
                type="checkbox"
                className="accent-rim-accent"
                checked={chosen.has(repo.repo)}
                disabled={!chosen.has(repo.repo) && count >= MAX_FOLDER_REPOS}
                onChange={() => toggle(repo.repo)}
              />
              <span className="min-w-0 break-all font-mono text-xs">
                {showInvisibleCharacters(repo.repo)}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
