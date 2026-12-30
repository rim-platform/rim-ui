import { useCallback, useEffect, useState } from "react";

import { toast } from "../../../shared/toast";
import { Button } from "../../../shared/ui/Button";
import { Dialog } from "../../../shared/ui/Dialog";
import { workerChanges, type RepoChanges } from "../../agents/acp/workerFolder";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import {
  cleanPastEntry,
  cleanUpRefusal,
  copyBranchName,
  errorMessage,
  openFolderOf,
} from "../runtime/pastWorkerActions";
import type { PastWorker } from "../state/useWorkerHistoryStore";

/** What a past worker's changes are while the dialog reads them from git. */
type ChangesLoad =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | { kind: "loaded"; repos: RepoChanges[] };

/** `count` with `word`, adding an `s` unless it is one. */
function counted(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** "{n} files and folders", or "1 file or folder", for files git ignores. */
function ignoredFiles(count: number): string {
  return count === 1 ? "1 file or folder" : `${count} files and folders`;
}

/** Most ignored paths the clean-up dialog names. */
const IGNORED_SHOWN = 5;

/** The branch a merge was checked against, in words: its name, or the commit checked out. */
function mergeTarget(mergedInto: string | null): string {
  return mergedInto === null ? "the commit checked out" : showInvisibleCharacters(mergedInto);
}

/** A past worker's changes as read from git, and a way to read them again. */
interface WorkerChangesRead {
  load: ChangesLoad;
  /** Reads the changes from git again, showing them as loading meanwhile. */
  reload: () => void;
}

/**
 * Reads a past worker's changes from git while the component using it is shown, and again when
 * asked.
 */
function useWorkerChanges(worker: PastWorker): WorkerChangesRead {
  const [load, setLoad] = useState<ChangesLoad>({ kind: "loading" });
  const [round, setRound] = useState(0);
  const { worktree, bases } = worker;
  useEffect(() => {
    let current = true;
    workerChanges(worktree, bases).then(
      (repos) => {
        if (current) setLoad({ kind: "loaded", repos });
      },
      (error: unknown) => {
        if (current) setLoad({ kind: "failed", message: errorMessage(error) });
      },
    );
    return () => {
      current = false;
    };
  }, [worktree, bases, round]);
  const reload = useCallback(() => {
    setLoad({ kind: "loading" });
    setRound((value) => value + 1);
  }, []);
  return { load, reload };
}

/** `names` joined with commas and a final "and". */
function joinNames(names: readonly string[]): string {
  return names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * The warning for folders whose status git couldn't read: the folder, or, for a worker of several
 * repositories, the named repository folders.
 */
function unreadWarning(unread: readonly RepoChanges[], several: boolean): string {
  const which = several
    ? unread.length === 1
      ? `the ${showInvisibleCharacters(unread[0].repo)} folder has`
      : `the ${joinNames(unread.map((repo) => showInvisibleCharacters(repo.repo)))} folders have`
    : "the folder has";
  return `Git couldn't read whether ${which} uncommitted changes or files it ignores. Cleaning up removes whatever is in it.`;
}

/**
 * What a past worker or an ended lead changed, read from git when it opens: for each repository its
 * commits, changed files, whether it is merged, what is left uncommitted and what git ignores.
 */
export function WorkerChangesDialog({
  worker,
  onClose,
}: {
  worker: PastWorker;
  onClose: () => void;
}) {
  const { load } = useWorkerChanges(worker);
  const folderThere =
    worker.cleaned === null &&
    (load.kind !== "loaded" || load.repos.some((repo) => repo.folderExists));

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Changes on ${showInvisibleCharacters(worker.branch)}`}
      maxWidth="max-w-2xl"
      footer={
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => copyBranchName(worker.branch)}>
            Copy branch name
          </Button>
          {folderThere && (
            <Button type="button" variant="secondary" onClick={() => openFolderOf(worker.worktree)}>
              Open folder
            </Button>
          )}
          <Button type="button" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      {load.kind === "loading" && <p className="text-sm text-rim-text-muted">Reading git…</p>}
      {load.kind === "failed" && (
        <p role="alert" className="text-sm text-rim-danger">
          {load.message}
        </p>
      )}
      {load.kind === "loaded" && (
        <div className="space-y-5">
          {load.repos.map((repo) => (
            <RepoChangesView key={repo.repo} repo={repo} named={load.repos.length > 1} />
          ))}
        </div>
      )}
    </Dialog>
  );
}

/**
 * One repository's changes: since when, commits, files, whether it is merged and clean, and what
 * git ignores.
 */
function RepoChangesView({ repo, named }: { repo: RepoChanges; named: boolean }) {
  const baseBranch = showInvisibleCharacters(repo.baseBranch);
  const state = [
    repo.branchExists
      ? `${repo.merged ? "Merged" : "Not merged"} into ${mergeTarget(repo.mergedInto)}.`
      : "The branch was deleted.",
    !repo.folderExists
      ? "The folder was removed."
      : !repo.statusRead
        ? "Git couldn't read this folder's status."
        : repo.uncommitted === 0
          ? "No uncommitted changes."
          : `${counted(repo.uncommitted, "uncommitted change")}.`,
    repo.folderExists && repo.statusRead && repo.ignored > 0
      ? `${ignoredFiles(repo.ignored)} git ignores.`
      : null,
  ]
    .filter((part) => part !== null)
    .join(" ");
  return (
    <section className="space-y-3">
      {named && (
        <h4 className="font-mono text-sm font-semibold text-rim-text">
          {showInvisibleCharacters(repo.repo)}
        </h4>
      )}
      <p className="text-xs text-rim-text-muted">
        Since it started from <span className="font-mono">{baseBranch}</span> at{" "}
        <span className="font-mono">{repo.baseSha.slice(0, 7)}</span>. Read from git now.
      </p>
      <div>
        <h5 className="text-sm font-semibold text-rim-text">
          {repo.commits.length === 0 ? "No commits" : counted(repo.commits.length, "commit")}
        </h5>
        {repo.commits.length > 0 && (
          <ul className="mt-1.5 space-y-1 font-mono text-xs text-rim-text">
            {repo.commits.map((commit) => (
              <li key={commit.sha} className="whitespace-pre-wrap break-words">
                <span className="text-rim-text-muted">{commit.sha}</span>
                {"  "}
                {showInvisibleCharacters(commit.subject)}
              </li>
            ))}
            {repo.moreCommits && <li className="text-rim-text-muted">and more</li>}
          </ul>
        )}
      </div>
      <div>
        <h5 className="text-sm font-semibold text-rim-text">
          {repo.files.length === 0
            ? "No files changed"
            : `${counted(repo.files.length, "file")}, +${repo.added} −${repo.removed}`}
        </h5>
        {repo.files.length > 0 && (
          <ul className="mt-1.5 space-y-1 font-mono text-xs text-rim-text">
            {repo.files.map((file) => (
              <li key={file.path} className="flex gap-3">
                <span className="min-w-0 flex-1 break-all">
                  {showInvisibleCharacters(file.path)}
                </span>
                {file.added === null || file.removed === null ? (
                  <span className="text-rim-text-muted">binary</span>
                ) : (
                  <>
                    <span className="text-rim-success">+{file.added}</span>
                    <span className="text-rim-danger">−{file.removed}</span>
                  </>
                )}
              </li>
            ))}
            {repo.moreFiles && <li className="text-rim-text-muted">and more</li>}
          </ul>
        )}
      </div>
      <p className="text-xs text-rim-text-muted">{state}</p>
    </section>
  );
}

/**
 * Confirms removing the folder of a past worker or an ended lead and, unless kept, its branch. One
 * that runs again is refused. It reads git first, and asks the person to agree to lose uncommitted
 * changes, files git ignores or commits that aren't merged before it lets them go on.
 */
export function CleanUpWorkerDialog({
  worker,
  onClose,
}: {
  worker: PastWorker;
  onClose: () => void;
}) {
  const { load, reload } = useWorkerChanges(worker);
  const [keepBranch, setKeepBranch] = useState(false);
  const [discardUncommitted, setDiscardUncommitted] = useState(false);
  const [discardIgnored, setDiscardIgnored] = useState(false);
  const [discardUnmerged, setDiscardUnmerged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState(() => cleanUpRefusal(worker));
  const [error, setError] = useState<string | null>(null);
  const name = showInvisibleCharacters(worker.name);
  const branch = showInvisibleCharacters(worker.branch);
  const repos = load.kind === "loaded" ? load.repos : [];
  const uncommitted = repos.reduce((sum, repo) => sum + repo.uncommitted, 0);
  const ignored = repos.reduce((sum, repo) => sum + repo.ignored, 0);
  const unread = repos.filter((repo) => !repo.statusRead);
  const askUncommitted = uncommitted > 0 || unread.length > 0;
  const askIgnored = ignored > 0 || unread.length > 0;
  const ignoredPaths = repos
    .flatMap((repo) =>
      repo.ignoredPaths.map((path) => (repo.repo === "" ? path : `${repo.repo}/${path}`)),
    )
    .slice(0, IGNORED_SHOWN);
  const unmergedRepos = repos.filter(
    (repo) => repo.branchExists && !repo.merged && repo.commits.length > 0,
  );
  const unmerged = unmergedRepos.reduce((sum, repo) => sum + repo.commits.length, 0);
  const unmergedInto = [...new Set(unmergedRepos.map((repo) => mergeTarget(repo.mergedInto)))].join(
    " or ",
  );
  const ready =
    refusal === null &&
    load.kind === "loaded" &&
    !busy &&
    (!askUncommitted || discardUncommitted) &&
    (!askIgnored || discardIgnored) &&
    (unmerged === 0 || keepBranch || discardUnmerged);

  const clean = () => {
    setBusy(true);
    setError(null);
    cleanPastEntry(worker, {
      keepBranch,
      discardUncommitted,
      discardIgnored,
      discardUnmerged,
    })
      .then(({ folderKept }) => {
        onClose();
        toast.success(
          `Cleaned up ${name}.${folderKept ? ` Its folder still holds files the ${worker.role} wrote or changed.` : ""}`,
        );
      })
      .catch((failure: unknown) => {
        // What changed since the dialog read git is read again, so its choices fit the refusal.
        recheck();
        setError(errorMessage(failure));
        setBusy(false);
      });
  };

  /** Reads git again and clears the choices made for what it read before. */
  const recheck = () => {
    setKeepBranch(false);
    setDiscardUncommitted(false);
    setDiscardIgnored(false);
    setDiscardUnmerged(false);
    setRefusal(cleanUpRefusal(worker));
    reload();
  };

  const checkAgain = () => {
    setError(null);
    recheck();
  };

  return (
    <Dialog
      open
      role="alertdialog"
      persistent={busy}
      onClose={onClose}
      title={`Clean up ${name}?`}
      maxWidth="max-w-lg"
      footer={
        <div className="mt-4 flex justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            className="mr-auto"
            disabled={busy || load.kind === "loading"}
            onClick={checkAgain}
          >
            Check again
          </Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="danger" disabled={!ready} isLoading={busy} onClick={clean}>
            Clean up
          </Button>
        </div>
      }
    >
      <div className="space-y-3.5 text-sm">
        <p className="text-rim-text">
          RIM removes the {worker.role}&apos;s folder and its branch. This can&apos;t be undone.
        </p>
        <dl className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
          <dt className="text-rim-text-muted">Folder</dt>
          <dd className="break-all font-mono text-rim-text">
            {showInvisibleCharacters(worker.worktree)}
          </dd>
          <dt className="text-rim-text-muted">Branch</dt>
          <dd className="break-all font-mono text-rim-text">{branch}</dd>
        </dl>
        {load.kind === "loading" && (
          <p className="text-rim-text-muted">Checking the folder and branch…</p>
        )}
        {load.kind === "failed" && (
          <p role="alert" className="text-rim-danger">
            {load.message}
          </p>
        )}
        {unread.length > 0 && (
          <p className="text-rim-warm">{unreadWarning(unread, repos.length > 1)}</p>
        )}
        {uncommitted > 0 && (
          <p className="text-rim-warm">
            {`The folder has uncommitted changes in ${counted(uncommitted, "file")}. They are lost if you remove it.`}
          </p>
        )}
        {ignored > 0 && (
          <p className="text-rim-warm">
            {`The folder has ${ignoredFiles(ignored)} git ignores, which are removed with it: ${ignoredPaths.map((path) => showInvisibleCharacters(path)).join(", ")}${ignored > ignoredPaths.length ? ", and more" : ""}.`}
          </p>
        )}
        {unmerged > 0 && (
          <p className="text-rim-warm">
            {`${branch} has ${counted(unmerged, "commit")} that ${unmerged === 1 ? "isn't" : "aren't"} merged into ${unmergedInto}.`}
          </p>
        )}
        {load.kind === "loaded" && (
          <div className="flex flex-col gap-2">
            {askUncommitted && (
              <Check checked={discardUncommitted} onChange={setDiscardUncommitted}>
                Remove the uncommitted changes too
              </Check>
            )}
            {askIgnored && (
              <Check checked={discardIgnored} onChange={setDiscardIgnored}>
                Remove the ignored files too
              </Check>
            )}
            {unmerged > 0 && !keepBranch && (
              <Check checked={discardUnmerged} onChange={setDiscardUnmerged}>
                Lose those commits too
              </Check>
            )}
            <Check checked={keepBranch} onChange={setKeepBranch}>
              Keep the branch, remove only the folder
            </Check>
          </div>
        )}
        {(refusal ?? error) !== null && (
          <p role="alert" className="text-rim-danger">
            {refusal ?? error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

/** A checkbox with its label. */
function Check({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex items-start gap-2 text-rim-text">
      <input
        type="checkbox"
        className="mt-1 accent-rim-accent"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}
