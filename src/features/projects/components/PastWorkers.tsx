import { ChevronDown, ChevronRight, ChevronUp } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { Button } from "../../../shared/ui/Button";
import { cn } from "../../../shared/ui/cn";
import { formatRelativeDate } from "../../../shared/utils/formatDate";
import { formatTimeOfDay } from "../../../shared/utils/formatTime";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { copyBranchName, openFolderOf } from "../runtime/pastWorkerActions";
import { teamFoldKey, useTeamFoldStore } from "../state/useTeamFoldStore";
import {
  PAST_WORKERS_LIMIT,
  useWorkerHistoryStore,
  type PastWorker,
  type PastWorkerEnd,
} from "../state/useWorkerHistoryStore";
import { CleanUpWorkerDialog, WorkerChangesDialog } from "./PastWorkerDialogs";

/** What the Past workers fold says under its list. */
const PAST_FOOTNOTE = `Kept on this device, the last ${PAST_WORKERS_LIMIT} per project. Forget removes an entry, not its folder or branch.`;

/** How a tag looks: its words and its colour classes. */
interface TagLook {
  text: string;
  className: string;
  dot: string;
}

const MUTED_TAG = "border-rim-line-strong text-rim-text-muted";

const END_TAGS: Record<Exclude<PastWorkerEnd, "running">, TagLook> = {
  done: {
    text: "Done",
    className: "border-rim-success/40 text-rim-success",
    dot: "bg-rim-success",
  },
  stopped: { text: "Stopped", className: MUTED_TAG, dot: "bg-rim-text-faint" },
  failed: {
    text: "Failed",
    className: "border-rim-danger/40 text-rim-danger",
    dot: "bg-rim-danger",
  },
  ended_with_lead: {
    text: "Ended with its lead",
    className: "border-rim-warm/40 text-rim-warm",
    dot: "bg-rim-warm",
  },
  app_closed: { text: "Ended when RIM closed", className: MUTED_TAG, dot: "bg-rim-text-faint" },
};

/** The tag of a past worker: how it ended, or what its clean-up removed. */
function tagOf(worker: PastWorker): TagLook {
  if (worker.cleaned === "all") {
    return { text: "Cleaned up", className: MUTED_TAG, dot: "bg-rim-text-faint" };
  }
  if (worker.cleaned === "folder") {
    return { text: "Folder removed", className: MUTED_TAG, dot: "bg-rim-text-faint" };
  }
  return END_TAGS[worker.end === "running" ? "app_closed" : worker.end];
}

/** Whether `iso` is today on this device. */
function isToday(iso: string): boolean {
  return new Date(iso).toDateString() === new Date().toDateString();
}

/** When a past worker ran: its start and end times today, else how many days ago it started. */
function whenText(worker: PastWorker): string {
  if (!isToday(worker.startedAt)) return formatRelativeDate(worker.startedAt).toLowerCase();
  const start = formatTimeOfDay(worker.startedAt);
  return worker.endedAt === null ? start : `${start}–${formatTimeOfDay(worker.endedAt)}`;
}

/**
 * A team's ended workers on this device, newest first, under a fold that is closed by default;
 * nothing until the team has one.
 *
 * @param liveKeys - The session keys of the team's workers in memory, which its rows show instead.
 */
export function PastWorkers({
  projectId,
  teamId,
  liveKeys,
}: {
  projectId: string;
  teamId: string;
  liveKeys: readonly string[];
}) {
  const all = useWorkerHistoryStore((s) => s.workers);
  const foldKey = teamFoldKey(projectId, teamId);
  const open = useTeamFoldStore((s) => s.pastOpen[foldKey] === true);
  const togglePast = useTeamFoldStore((s) => s.togglePast);
  const listId = useId();
  const workers = useMemo(() => {
    const live = new Set(liveKeys);
    return all
      .filter(
        (worker) =>
          worker.projectId === projectId &&
          worker.teamId === teamId &&
          worker.end !== "running" &&
          !live.has(worker.id),
      )
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }, [all, projectId, teamId, liveKeys]);
  if (workers.length === 0) return null;

  return (
    <div className="border-t border-rim-line px-3 py-2">
      <h4 className="text-sm font-semibold text-rim-text">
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
          Past workers
          <span className="text-xs font-normal text-rim-text-muted">· {workers.length}</span>
        </button>
      </h4>
      {open && (
        <div id={listId}>
          <ul className="mt-1 space-y-2">
            {workers.map((worker) => (
              <PastWorkerItem key={worker.id} worker={worker} />
            ))}
          </ul>
          <p className="mt-2 text-xs text-rim-text-muted">{PAST_FOOTNOTE}</p>
        </div>
      )}
    </div>
  );
}

/** The dialog a past worker has open, if any. */
type OpenDialog = "changes" | "clean" | null;

/** One past worker: a line that opens to its task, result, folder and what can be done with it. */
function PastWorkerItem({ worker }: { worker: PastWorker }) {
  const forget = useWorkerHistoryStore((s) => s.forget);
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const bodyId = useId();
  const name = showInvisibleCharacters(worker.name);
  const tag = tagOf(worker);
  const meta = [
    showInvisibleCharacters(worker.program),
    worker.model === null ? null : showInvisibleCharacters(worker.model),
    whenText(worker),
  ]
    .filter((part) => part !== null)
    .join(" · ");

  return (
    <li
      aria-label={name}
      className="rounded-lg border border-rim-line bg-rim-void p-3"
      data-testid="past-worker"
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
            <span className="text-xs text-rim-text-muted">{meta}</span>
          </div>
          {worker.cleaned === null ? (
            <p className="mt-0.5 break-all font-mono text-xs text-rim-text-muted">
              {showInvisibleCharacters(worker.branch)}
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-rim-text-muted">
              {worker.cleaned === "all"
                ? "Folder and branch removed."
                : "Folder removed; the branch stays."}{" "}
              <button
                type="button"
                className="rounded text-rim-accent hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
                aria-label={`Forget ${name}`}
                onClick={() => forget(worker.id)}
              >
                Forget
              </button>
            </p>
          )}
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={`${open ? "Fold" : "Open"} ${name}`}
          onClick={() => setOpen((value) => !value)}
          className="shrink-0 rounded p-1 text-rim-text-muted hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
        >
          {open ? (
            <ChevronUp aria-hidden className="h-4 w-4" />
          ) : (
            <ChevronDown aria-hidden className="h-4 w-4" />
          )}
        </button>
      </div>
      {open && (
        <div id={bodyId} className="ml-[18px] mt-3 flex flex-col gap-2.5">
          <div>
            <p className="text-xs font-semibold text-rim-text-muted">
              {`Task, from ${showInvisibleCharacters(worker.teamName)}'s lead`}
            </p>
            <p className="whitespace-pre-wrap break-words text-sm text-rim-text">
              {showInvisibleCharacters(worker.task)}
            </p>
          </div>
          <div className="rounded-lg border border-rim-line bg-rim-panel px-3 py-2">
            <p className="text-xs font-semibold text-rim-text-muted">
              Its result <span className="font-normal">· written by the worker</span>
            </p>
            {worker.result === null || worker.result.trim() === "" ? (
              <p className="text-sm text-rim-text-muted">No result yet.</p>
            ) : (
              <p className="whitespace-pre-wrap break-words text-sm text-rim-text">
                {showInvisibleCharacters(worker.result)}
              </p>
            )}
          </div>
          <p className="text-xs text-rim-text-muted">
            Folder{" "}
            <span className="break-all font-mono text-rim-text">
              {showInvisibleCharacters(worker.worktree)}
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setDialog("changes")}
            >
              Show changes
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => copyBranchName(worker.branch)}
            >
              Copy branch name
            </Button>
            {worker.cleaned === null && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => openFolderOf(worker.worktree)}
              >
                Open folder
              </Button>
            )}
            <span className="flex-1" />
            {worker.cleaned !== "all" && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="text-rim-danger hover:text-rim-danger"
                onClick={() => setDialog("clean")}
              >
                Clean up…
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label={`Forget ${name}`}
              onClick={() => forget(worker.id)}
            >
              Forget
            </Button>
          </div>
        </div>
      )}
      {dialog === "changes" && (
        <WorkerChangesDialog worker={worker} onClose={() => setDialog(null)} />
      )}
      {dialog === "clean" && (
        <CleanUpWorkerDialog worker={worker} onClose={() => setDialog(null)} />
      )}
    </li>
  );
}
