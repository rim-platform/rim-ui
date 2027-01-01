import { FolderKanban } from "lucide-react";

import { cn } from "../../../../shared/ui/cn";
import { IsolatedMenu } from "../../../../shared/ui/contextMenu/IsolatedMenu";
import { useContextMenu } from "../../../../shared/ui/contextMenu/useContextMenu";
import { formatRelativeTime } from "../../../../shared/utils/formatTime";
import { detectOs } from "../../../../core/runtime/runtime";
import { useShellStore } from "../../../../shell/state/useShellStore";
import { keystrokeLabel } from "../../../commands/runtime/keystrokeLabel";
import { useProjectsStore } from "../../../projects/state/useProjectsStore";
import { InOwnWindowIcon } from "../../../windows/components/InOwnWindowIcon";
import { IN_OWN_WINDOW } from "../../../windows/runtime/windowWords";
import { showInvisibleCharacters } from "../../runtime/invisibleCharacters";
import { openSessionWindow, sessionWindowItems } from "../../runtime/openSessionWindow";
import { showAgentSession } from "../../runtime/sessionSwitch";
import { useSessionWindow } from "../../runtime/sessionWindow";
import { useAgentSessionDisplayStore } from "../../state/useAgentSessionDisplayStore";
import { useStartAgentSessionStore } from "../../state/useStartAgentSessionStore";
import { formatShare } from "./contextUse";
import { BackgroundCount, SessionStatusChip } from "./sessionParts";
import { openAgentSession, UNTITLED_SESSION } from "./sessionText";
import type { AgentSessionRow } from "./useAgentSessionRows";
import { useSessionProject } from "./useSessionProject";

const ROW_CLASS =
  "block w-full rounded-lg border border-rim-line bg-rim-panel px-3 py-2.5 text-left text-sm text-rim-text transition hover:bg-rim-panel-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent";
const LINK_CLASS =
  "rounded px-1.5 py-0.5 text-xs text-rim-accent hover:bg-rim-panel-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent";

/** What the list marks and how its rows open when it is the top bar's menu. */
export interface SessionMenuRows {
  /** The session the switch keybind would open, or `null`. */
  switchKey: string | null;
  /** The keystroke of the switch keybind, as stored, or `null` when none is bound. */
  keystroke: string | null;
  /** The session whose page is open, or `null`. */
  currentKey: string | null;
}

/** A keystroke as `aria-keyshortcuts` names it. */
function ariaKeys(keystroke: string): string {
  return keystroke.replace("Ctrl+", detectOs() === "macos" ? "Meta+" : "Control+");
}

/** A link-like button under the list. */
function ListAction({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={LINK_CLASS}>
      {label}
    </button>
  );
}

/**
 * One session: its agent, the team it leads, its project unless the list is a project's own, its
 * status or when it was last active, and its title. In the top bar's menu it also shows the
 * switch keystroke on the session that keybind would open, and which session is open now, and a
 * right click offers a window of its own.
 */
function SessionRowButton({
  row,
  onOpen,
  onOpenWindow,
  showProject,
  menu,
}: {
  row: AgentSessionRow;
  onOpen: () => void;
  onOpenWindow: () => void;
  showProject: boolean;
  menu?: SessionMenuRows;
}) {
  const sessionProject = useSessionProject(row.key);
  const project =
    showProject && sessionProject ? showInvisibleCharacters(sessionProject.name) : null;
  const teamName = useProjectsStore((s) => {
    if (row.leadOf === null || !sessionProject) return null;
    const team = s.projects
      .find((item) => item.id === sessionProject.id)
      ?.local.teams.teams.find((item) => item.id === row.leadOf);
    return team ? showInvisibleCharacters(team.name) : null;
  });
  const title = row.title ? showInvisibleCharacters(row.title) : UNTITLED_SESSION;
  const name = showInvisibleCharacters(row.agentName);
  const role = teamName !== null ? `${teamName} lead` : null;
  const showContext = useAgentSessionDisplayStore((s) => s.showListContext);
  const current = menu?.currentKey === row.key;
  const shortcut = menu?.switchKey === row.key ? menu.keystroke : null;
  const inWindow = useSessionWindow(row.key) !== null;
  const contextMenu = useContextMenu();
  const button = (
    <button
      type="button"
      onClick={onOpen}
      {...(menu
        ? contextMenu.bind(() => sessionWindowItems(row.key, onOpenWindow), {
            label: `${name}: ${title}`,
          })
        : {})}
      aria-label={`Open ${name}${role !== null ? `, ${role}` : ""}${project !== null ? ` in ${project}` : ""}: ${title}${row.unseen ? ", new" : ""}${inWindow ? `, ${IN_OWN_WINDOW}` : ""}`}
      aria-current={current ? "page" : undefined}
      aria-keyshortcuts={shortcut !== null ? ariaKeys(shortcut) : undefined}
      data-session-row={row.key}
      className={ROW_CLASS}
    >
      <span className="flex min-w-0 items-center gap-2">
        {row.unseen && (
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-rim-accent" />
        )}
        <span className={cn("min-w-0 truncate", row.unseen && "font-semibold")}>{name}</span>
        {role !== null && (
          <span className="min-w-0 max-w-32 shrink truncate text-xs text-rim-text-muted">
            {role}
          </span>
        )}
        {project !== null && (
          <span className="flex min-w-0 max-w-32 shrink items-center gap-1 text-xs text-rim-text-muted">
            <FolderKanban aria-hidden="true" className="h-3 w-3 shrink-0" />
            <span className="truncate">{project}</span>
          </span>
        )}
        {row.status !== null ? (
          <>
            <SessionStatusChip status={row.status} />
            <BackgroundCount sessionKey={row.key} />
            {showContext && row.contextShare !== null && (
              <span className="shrink-0 text-xs text-rim-text-faint">
                {formatShare(row.contextShare)} context
              </span>
            )}
          </>
        ) : (
          row.lastActivityAt && (
            <time dateTime={row.lastActivityAt} className="shrink-0 text-xs text-rim-text-faint">
              {formatRelativeTime(row.lastActivityAt)}
            </time>
          )
        )}
        {inWindow && <InOwnWindowIcon />}
        {current && <span className="ml-auto shrink-0 text-xs text-rim-text-faint">Open now</span>}
        {shortcut !== null && (
          <kbd
            aria-hidden="true"
            className="ml-auto shrink-0 rounded border border-rim-line px-1.5 font-mono text-[11px] text-rim-text-muted"
          >
            {keystrokeLabel(shortcut)}
          </kbd>
        )}
      </span>
      <span className="block truncate text-xs text-rim-text-muted">{title}</span>
    </button>
  );
  return (
    <>
      {button}
      <IsolatedMenu>{contextMenu.menu}</IsolatedMenu>
    </>
  );
}

/**
 * A short list of agent sessions, as Home's box and the top bar's menu show it: the running
 * sessions, then the recent ones, each opening its page, the ones that finished or wait since the
 * person last looked marked, then New session and All sessions. With no session it says so and
 * offers New session.
 *
 * @param rows - The sessions, in order.
 * @param onDone - Runs after any of its buttons did what it does, such as closing a menu.
 * @param project - The project whose page shows the list: its New session starts one there.
 * @param menu - Given by the top bar's menu: rows then give focus to the session they open.
 */
export function AgentSessionList({
  rows,
  onDone,
  project,
  menu,
}: {
  rows: readonly AgentSessionRow[];
  onDone?: () => void;
  project?: { id: string; profileId: string | null; folder: string | null };
  menu?: SessionMenuRows;
}) {
  const then = (action: () => void) => () => {
    action();
    onDone?.();
  };
  const newSession = (
    <ListAction
      label="New session"
      onClick={then(() => {
        const start = useStartAgentSessionStore.getState();
        if (project) {
          start.showFor({
            projectId: project.id,
            profileId: project.profileId,
            folder: project.folder,
          });
        } else {
          start.show();
        }
      })}
    />
  );
  if (rows.length === 0) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-rim-text-muted">
          {project ? "No sessions in this project yet." : "No agent sessions yet."}
        </p>
        {newSession}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.key}>
            <SessionRowButton
              row={row}
              showProject={!project}
              onOpen={then(() => (menu ? showAgentSession : openAgentSession)(row.key))}
              onOpenWindow={then(() => openSessionWindow(row.key))}
              menu={menu}
            />
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-1">
        {newSession}
        <ListAction
          label="All sessions"
          onClick={then(() => useShellStore.getState().setMainSurface({ kind: "agent-sessions" }))}
        />
      </div>
    </div>
  );
}
