import { Button } from "../../../shared/ui/Button";
import { cn } from "../../../shared/ui/cn";
import { openExternalUrl } from "../../../shared/ui/contextMenu/menuActions";
import { formatRelativeTime } from "../../../shared/utils/formatTime";
import { NEW_CLOUD_TASK } from "../../commands/runtime/appCommands/agentCommandIds";
import { runCommandFromClick } from "../../commands/runtime/runFromClick";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import {
  isActiveCloudTask,
  useCloudTasksStore,
  type CloudTask,
  type CloudTaskState,
} from "./useCloudTasksStore";

const WORKING = "border-rim-card-running-line bg-rim-card-running text-rim-accent";
const WAITING = "border-rim-card-confirm-line bg-rim-card-confirm text-rim-warm";
const DONE = "border-rim-card-done-line bg-rim-card-done text-rim-success";
const ENDED = "border-rim-card-ended-line bg-rim-card-ended text-rim-text-muted";
const FAILED = "border-rim-card-denied-line bg-rim-card-denied text-rim-danger";

const FAILED_LABELS: Partial<Record<CloudTaskState, string>> = {
  failed: "Failed",
  timed_out: "Timed out",
  cancelled: "Cancelled",
};

/** A task's state as its pill says it, with the pill's colours. */
function cloudTaskPill(task: Pick<CloudTask, "state" | "pullRequestOpened">): {
  label: string;
  className: string;
} {
  const failed = FAILED_LABELS[task.state];
  if (failed) return { label: failed, className: FAILED };
  switch (task.state) {
    case "queued":
    case "in_progress":
      return { label: "Working", className: WORKING };
    case "waiting_for_user":
      return { label: "Waiting for you", className: WAITING };
    case "completed":
      return { label: task.pullRequestOpened ? "Done · PR opened" : "Done", className: DONE };
    case "idle":
      return task.pullRequestOpened
        ? { label: "Done · PR opened", className: DONE }
        : { label: "Idle", className: ENDED };
    case "started":
      return { label: "Started", className: ENDED };
    default:
      return { label: "Unknown", className: ENDED };
  }
}

/** Opens "Send to a cloud agent" for a task with no channel. */
function newTask(): void {
  void runCommandFromClick(NEW_CLOUD_TASK);
}

/**
 * The Cloud tab of the agent sessions page: the tasks handed to cloud agents from this computer,
 * the active ones first, each with its state and a way to its page at the provider.
 */
export function CloudTasksPanel() {
  const tasks = useCloudTasksStore((s) => s.tasks);
  const active = tasks.filter(isActiveCloudTask);
  const earlier = tasks.filter((task) => !isActiveCloudTask(task));

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <p className="min-w-0 flex-[1_1_16rem] text-sm text-rim-text-muted">
          Tasks you handed to agents in their providers&apos; clouds. This list stays on this
          computer; the work itself is on GitHub or claude.ai.
        </p>
        {tasks.length > 0 && (
          <Button type="button" size="sm" variant="secondary" onClick={newTask}>
            New task…
          </Button>
        )}
      </header>

      {tasks.length === 0 && (
        <div className="space-y-3 rounded-xl border border-rim-line bg-rim-panel p-6 text-center">
          <p className="text-sm font-semibold text-rim-text">No cloud tasks yet.</p>
          <Button type="button" size="sm" onClick={newTask}>
            New task…
          </Button>
        </div>
      )}

      {active.length > 0 && <TaskSection id="cloud-active" title="Active" tasks={active} />}
      {earlier.length > 0 && <TaskSection id="cloud-earlier" title="Earlier" tasks={earlier} />}
    </>
  );
}

function TaskSection({ id, title, tasks }: { id: string; title: string; tasks: CloudTask[] }) {
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h2 id={id} className="text-xs font-medium uppercase tracking-wider text-rim-text-faint">
        {title}
      </h2>
      <ul className="space-y-2">
        {tasks.map((task) => (
          <TaskRow key={task.key} task={task} />
        ))}
      </ul>
    </section>
  );
}

function TaskRow({ task }: { task: CloudTask }) {
  const pill = cloudTaskPill(task);
  const failed = FAILED_LABELS[task.state] !== undefined;
  const line = failed && task.errorMessage ? task.errorMessage : task.firstLine;
  const shownLine = showInvisibleCharacters(line);
  const channel = task.channel ? `from #${showInvisibleCharacters(task.channel.name)}` : null;
  const github = task.provider === "github";
  const link = task.link;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-rim-line bg-rim-panel px-4 py-3">
      <div className="min-w-0 flex-[1_1_14rem]">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 text-xs font-medium",
              pill.className,
            )}
          >
            {pill.label}
          </span>
          <span className="break-words text-sm font-medium text-rim-text">
            {showInvisibleCharacters(task.agentLabel)}
          </span>
        </div>
        <p
          title={shownLine}
          className={cn(
            "mt-0.5 truncate text-sm",
            failed && task.errorMessage ? "text-rim-danger" : "text-rim-text-muted",
          )}
        >
          {shownLine}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-rim-text-faint">
          {github ? (
            <span className="font-mono">
              {task.owner}/{task.repo}
            </span>
          ) : (
            <span>Progress is on claude.ai</span>
          )}
          {channel && <span>· {channel}</span>}
          <span>
            ·{" "}
            <time dateTime={task.updatedAt} className="whitespace-nowrap">
              {formatRelativeTime(task.updatedAt)}
            </time>
          </span>
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {link && (
          <Button type="button" size="sm" variant="secondary" onClick={() => openExternalUrl(link)}>
            {github ? "Open on GitHub ↗" : "Open on claude.ai ↗"}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={`Remove ${showInvisibleCharacters(task.firstLine)} from this list`}
          onClick={() => useCloudTasksStore.getState().remove(task.key)}
        >
          Remove
        </Button>
      </div>
    </li>
  );
}
