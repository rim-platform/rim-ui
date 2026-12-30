import { ChevronDown, ChevronRight, ChevronUp } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "../../../shared/ui/Button";
import { cn } from "../../../shared/ui/cn";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { copyBranchName, openFolderOf } from "../runtime/pastWorkerActions";
import { useTeamFoldStore } from "../state/useTeamFoldStore";
import {
  PAST_WORKERS_LIMIT,
  useWorkerHistoryStore,
  type PastWorker,
} from "../state/useWorkerHistoryStore";
import { cleanedText, type TagLook } from "./pastEntryText";
import { CleanUpWorkerDialog, WorkerChangesDialog } from "./PastWorkerDialogs";

/** What a list of past entries says under it. */
const PAST_FOOTNOTE = `Kept on this device, the last ${PAST_WORKERS_LIMIT} per project. Forget removes an entry, not its folder or branch.`;

/** The line under a list of past entries that says what this device keeps. */
export function PastFootnote() {
  return <p className="mt-2 text-xs text-rim-text-muted">{PAST_FOOTNOTE}</p>;
}

/**
 * A fold that is closed by default and keeps the person's choice on this device.
 *
 * @param foldKey - The key the fold's state is kept under, from `teamFoldKey`.
 * @param label - The fold's words, its count included.
 * @param heading - The heading level of the fold's button.
 * @param className - Classes of the fold's outer box.
 */
export function PastFold({
  foldKey,
  label,
  heading: Heading,
  className,
  children,
}: {
  foldKey: string;
  label: React.ReactNode;
  heading: "h3" | "h4";
  className: string;
  children: React.ReactNode;
}) {
  const open = useTeamFoldStore((s) => s.pastOpen[foldKey] === true);
  const togglePast = useTeamFoldStore((s) => s.togglePast);
  const listId = useId();
  return (
    <div className={className}>
      <Heading className="text-sm font-semibold text-rim-text">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => togglePast(foldKey)}
          className="flex items-center gap-1.5 rounded text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
        >
          {open ? (
            <ChevronDown aria-hidden className="h-3.5 w-3.5 shrink-0 text-rim-text-faint" />
          ) : (
            <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-rim-text-faint" />
          )}
          {label}
        </button>
      </Heading>
      {open && <div id={listId}>{children}</div>}
    </div>
  );
}

/**
 * The line of a past entry's branch, or what its clean-up removed, with a button to forget it.
 *
 * @param name - Its name, with invisible characters shown.
 */
export function PlaceLine({ entry, name }: { entry: PastWorker; name: string }) {
  const forget = useWorkerHistoryStore((s) => s.forget);
  if (entry.cleaned === null) {
    return (
      <p className="mt-0.5 break-all font-mono text-xs text-rim-text-muted">
        {showInvisibleCharacters(entry.branch)}
      </p>
    );
  }
  return (
    <p className="mt-0.5 text-xs text-rim-text-muted">
      {cleanedText(entry)}{" "}
      <button
        type="button"
        className="rounded text-rim-accent hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
        aria-label={`Forget ${name}`}
        onClick={() => forget(entry.id)}
      >
        Forget
      </button>
    </p>
  );
}

/**
 * The box of one past session: a line with its name, tag and what `meta` says, `line` under it, the
 * buttons always shown, and with `children` a button that opens them.
 *
 * @param name - Its name, with invisible characters shown.
 * @param toggleLabels - What the button that opens and folds `children` is called.
 */
export function PastBox({
  name,
  tag,
  meta,
  line,
  actions,
  toggleLabels,
  testId,
  children,
}: {
  name: string;
  tag: TagLook;
  meta: readonly (string | null)[];
  line: React.ReactNode;
  actions?: React.ReactNode;
  toggleLabels?: { open: string; fold: string };
  testId: string;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  return (
    <li
      aria-label={name}
      className="rounded-lg border border-rim-line bg-rim-void p-3"
      data-testid={testId}
    >
      <div className="flex items-start gap-2.5">
        <span aria-hidden className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", tag.dot)} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 break-words text-sm font-semibold text-rim-text">{name}</span>
            <span
              className={cn(
                "inline-flex items-center rounded-full border px-2 text-xs font-medium",
                tag.className,
              )}
            >
              {tag.text}
            </span>
            <span className="text-xs text-rim-text-muted">
              {meta.filter((part) => part !== null).join(" · ")}
            </span>
          </div>
          {line}
          {actions && <div className="mt-2 flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {toggleLabels && (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            aria-label={open ? toggleLabels.fold : toggleLabels.open}
            onClick={() => setOpen((value) => !value)}
            className="shrink-0 rounded p-1 text-rim-text-muted hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
          >
            {open ? (
              <ChevronUp aria-hidden className="h-4 w-4" />
            ) : (
              <ChevronDown aria-hidden className="h-4 w-4" />
            )}
          </button>
        )}
      </div>
      {open && (
        <div id={bodyId} className="ml-[18px] mt-3 flex flex-col gap-2.5">
          {children}
        </div>
      )}
    </li>
  );
}

/** Where a past entry's folder is; nothing once a clean-up removed it. */
export function PastFolderLine({ entry }: { entry: PastWorker }) {
  if (entry.cleaned !== null && !entry.folderKept) return null;
  return (
    <p className="text-xs text-rim-text-muted">
      Folder{" "}
      <span className="break-all font-mono text-rim-text">
        {showInvisibleCharacters(entry.worktree)}
      </span>
    </p>
  );
}

/**
 * Opens what a past entry changed, read from git; nothing once its folder and branch are gone.
 *
 * @param label - What the button is called when its words alone don't say of which entry it is.
 */
export function ShowChangesButton({ entry, label }: { entry: PastWorker; label?: string }) {
  const [open, setOpen] = useState(false);
  if (entry.cleaned === "all") return null;
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        aria-label={label}
        onClick={() => setOpen(true)}
      >
        Show changes
      </Button>
      {open && <WorkerChangesDialog worker={entry} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * Opens the clean-up of a past entry; nothing once its folder and branch are gone.
 *
 * @param label - What the button is called when its words alone don't say of which entry it is.
 */
export function CleanUpButton({ entry, label }: { entry: PastWorker; label?: string }) {
  const [open, setOpen] = useState(false);
  if (entry.cleaned === "all") return null;
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        aria-label={label}
        className="text-rim-danger hover:text-rim-danger"
        onClick={() => setOpen(true)}
      >
        Clean up…
      </Button>
      {open && <CleanUpWorkerDialog worker={entry} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Copy branch name while a past entry has its branch, and Open folder while it has its folder. */
export function PlaceButtons({ entry }: { entry: PastWorker }) {
  return (
    <>
      {entry.cleaned !== "all" && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => copyBranchName(entry.branch)}
        >
          Copy branch name
        </Button>
      )}
      {(entry.cleaned === null || entry.folderKept) && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => openFolderOf(entry.worktree)}
        >
          Open folder
        </Button>
      )}
    </>
  );
}

/**
 * Drops a past entry from the list; nothing once it is cleaned up, as its line offers that then.
 *
 * @param name - Its name, with invisible characters shown.
 */
export function ForgetButton({ entry, name }: { entry: PastWorker; name: string }) {
  const forget = useWorkerHistoryStore((s) => s.forget);
  if (entry.cleaned !== null) return null;
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      aria-label={`Forget ${name}`}
      onClick={() => forget(entry.id)}
    >
      Forget
    </Button>
  );
}
