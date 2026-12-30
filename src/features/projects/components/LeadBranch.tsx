import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";

/** What git gives as the branch of a checkout that is on none. */
const DETACHED = "HEAD";

/** A branch, path or folder name as code. */
export function CodeName({ children }: { children: string }) {
  return (
    <code className="break-all font-mono text-rim-text">{showInvisibleCharacters(children)}</code>
  );
}

/** The branch a worktree starts from, or that it starts from a checkout on no branch. */
export function BaseBranch({ branch }: { branch: string }) {
  return branch === DETACHED ? <>the commit checked out</> : <CodeName>{branch}</CodeName>;
}

/**
 * A lead's branch, with what it started from, or the repositories it has worktrees of.
 *
 * @param baseBranch - The branch it started from, or `null` for several repositories.
 * @param repos - The repositories, by folder name; empty when the project is one.
 */
export function LeadBranch({
  branch,
  baseBranch,
  repos,
}: {
  branch: string;
  baseBranch: string | null;
  repos: readonly string[];
}) {
  return (
    <>
      <CodeName>{branch}</CodeName>
      {baseBranch !== null && (
        <>
          {" "}
          from <BaseBranch branch={baseBranch} />
        </>
      )}
      {repos.length > 0 && (
        <>
          {" "}
          in <CodeName>{repos.join(", ")}</CodeName>
        </>
      )}
    </>
  );
}
