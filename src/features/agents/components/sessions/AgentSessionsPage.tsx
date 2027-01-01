import { useId, useRef, useState, type KeyboardEvent } from "react";

import { detectPlatform } from "../../../../core/runtime/runtime";
import { useShellStore } from "../../../../shell/state/useShellStore";
import { Button } from "../../../../shared/ui/Button";
import { IsolatedMenu } from "../../../../shared/ui/contextMenu/IsolatedMenu";
import { useContextMenu } from "../../../../shared/ui/contextMenu/useContextMenu";
import { HoverTooltip } from "../../../../shared/ui/HoverTooltip";
import { cn } from "../../../../shared/ui/cn";
import { formatRelativeTime } from "../../../../shared/utils/formatTime";
import type { AgentSession, AgentSessionStatus } from "../../acp/agentSession";
import { DESKTOP_ONLY_MESSAGE } from "../../acp/agentRunner";
import { InOwnWindowIcon } from "../../../windows/components/InOwnWindowIcon";
import { IN_OWN_WINDOW } from "../../../windows/runtime/windowWords";
import { showInvisibleCharacters } from "../../runtime/invisibleCharacters";
import { openSessionWindow, sessionWindowItems } from "../../runtime/openSessionWindow";
import { useSessionWindow } from "../../runtime/sessionWindow";
import { CloudTasksPanel } from "../../cloud/CloudTasksPanel";
import { useCloudTasksStore } from "../../cloud/useCloudTasksStore";
import { useAgentProgramsStore } from "../../state/useAgentProgramsStore";
import { useConnectedAgentsStore } from "../../state/useConnectedAgentsStore";
import {
  isLiveStatus,
  reopenAgentSession,
  removeRecentAgentSession,
  renameAgentSession,
  shownTitle,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
  type RecentAgentSession,
} from "../../state/useAgentSessionsStore";
import { useStartAgentSessionStore } from "../../state/useStartAgentSessionStore";
import { BackgroundCount, SessionStatusChip } from "./sessionParts";
import { SessionRenameField, useRestoreRenameFocus } from "./SessionRename";
import { useSessionProject, type SessionProject } from "./useSessionProject";
import { useStatuses } from "./useSessionStatuses";
import {
  noProgramText,
  folderName,
  openAgentSession,
  openAgentsSettings,
  UNTITLED_SESSION,
} from "./sessionText";

/**
 * A page's top line, as the other main pages have it. On a narrow page it takes more lines where
 * it does not fit.
 *
 * @param wrap - Lets it take more lines at every width, as in a small window.
 */
export function PageBar({ children, wrap = false }: { children: React.ReactNode; wrap?: boolean }) {
  return (
    <div
      className={cn(
        "flex shrink-0 items-center gap-2 border-b border-rim-line px-4",
        wrap
          ? "min-h-10 flex-wrap py-1.5"
          : "h-10 @max-[700px]/conversation:h-auto @max-[700px]/conversation:min-h-10 @max-[700px]/conversation:flex-wrap @max-[700px]/conversation:py-1",
      )}
    >
      {children}
    </div>
  );
}

/** The agent sessions page's tabs, in order. */
const TABS = [
  { id: "local", label: "On this computer" },
  { id: "cloud", label: "Cloud" },
] as const;

type SessionsTab = (typeof TABS)[number]["id"];

/**
 * The agent sessions page: on the desktop app, a tab with the sessions running now and the
 * recent ones, and a tab with the tasks handed to cloud agents.
 */
export function AgentSessionsPage() {
  if (detectPlatform() !== "desktop") {
    return (
      <div className="flex h-full flex-col">
        <PageBar>
          <h1 className="text-sm font-medium text-rim-text">Agent sessions</h1>
        </PageBar>
        <div className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6">
          <p className="text-sm text-rim-text-muted">{DESKTOP_ONLY_MESSAGE}.</p>
        </div>
      </div>
    );
  }
  return <SessionTabs />;
}

/** The sessions the local tab lists: the running ones, and the recent ones not running. */
function useLocalSessions() {
  const sessions = useRunningAgentSessionsStore((s) => s.sessions);
  const recent = useAgentSessionsStore((s) => s.recent);
  const statuses = useStatuses(sessions);
  const running = Object.keys(sessions).filter((key) => {
    const status = statuses[key];
    return status !== undefined && (isLiveStatus(status) || status === "failed");
  });
  const runningKeys = new Set(running);
  const recentShown = recent.filter((entry) => !runningKeys.has(entry.key));
  return { sessions, recent, statuses, running, recentShown };
}

type LocalSessions = ReturnType<typeof useLocalSessions>;

function SessionTabs() {
  const surface = useShellStore((s) => s.mainSurface);
  const selected: SessionsTab =
    surface.kind === "agent-sessions" && surface.tab === "cloud" ? "cloud" : "local";
  const local = useLocalSessions();
  const cloudCount = useCloudTasksStore((s) => s.tasks.length);
  const counts: Record<SessionsTab, number> = {
    local: local.running.length + local.recentShown.length,
    cloud: cloudCount,
  };
  const baseId = useId();
  const tabsRef = useRef<HTMLDivElement>(null);
  const choose = (tab: SessionsTab) =>
    useShellStore.getState().setMainSurface({ kind: "agent-sessions", tab });

  const moveTab = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = TABS.findIndex((tab) => tab.id === selected);
    const last = TABS.length - 1;
    const next =
      event.key === "ArrowRight"
        ? index === last
          ? 0
          : index + 1
        : event.key === "ArrowLeft"
          ? index === 0
            ? last
            : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    choose(TABS[next].id);
    tabsRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <div className="flex h-full flex-col">
      <PageBar>
        <h1 className="text-sm font-medium text-rim-text">Agent sessions</h1>
      </PageBar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-5 px-4 py-5 sm:px-6">
          <div
            ref={tabsRef}
            role="tablist"
            aria-label="Agent sessions"
            onKeyDown={moveTab}
            className="flex flex-wrap gap-1 border-b border-rim-line"
          >
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`${baseId}-tab-${tab.id}`}
                aria-selected={tab.id === selected}
                aria-controls={`${baseId}-panel`}
                tabIndex={tab.id === selected ? 0 : -1}
                onClick={() => choose(tab.id)}
                className={cn(
                  "-mb-px flex items-center gap-1.5 rounded-t-md border-b-2 px-3 py-1.5 text-sm transition-colors",
                  tab.id === selected
                    ? "border-rim-accent text-rim-text"
                    : "border-transparent text-rim-text-muted hover:text-rim-text",
                )}
              >
                {tab.label}
                <span className="rounded-full border border-rim-line bg-rim-panel-soft px-1.5 text-xs text-rim-text-muted">
                  {counts[tab.id]}
                </span>
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            id={`${baseId}-panel`}
            aria-labelledby={`${baseId}-tab-${selected}`}
            className="space-y-5"
          >
            {selected === "cloud" ? <CloudTasksPanel /> : <SessionList local={local} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function SessionList({ local }: { local: LocalSessions }) {
  const { sessions, recent, statuses, running, recentShown } = local;
  const hasPrograms = useAgentProgramsStore((s) => s.profiles.length > 0);
  const agents = useConnectedAgentsStore((s) => s.agents);
  const showStart = useStartAgentSessionStore((s) => s.show);
  const entryOf = (key: string) => recent.find((entry) => entry.key === key);
  const empty = running.length === 0 && recentShown.length === 0;

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <p className="min-w-0 flex-[1_1_16rem] text-sm text-rim-text-muted">
          Agents RIM started on this computer. RIM keeps no transcripts: they stay in memory while
          the app runs.
        </p>
        {!empty && hasPrograms && (
          <Button type="button" size="sm" variant="secondary" onClick={showStart}>
            Start a session
          </Button>
        )}
      </header>

      {empty && (
        <div className="space-y-3 rounded-xl border border-rim-line bg-rim-panel p-6 text-center">
          <p className="text-sm font-semibold text-rim-text">No agent sessions yet.</p>
          {hasPrograms ? (
            <Button type="button" size="sm" onClick={showStart}>
              Start a session
            </Button>
          ) : (
            <>
              <p className="text-xs text-rim-text-muted">{noProgramText(agents)}</p>
              <Button type="button" size="sm" variant="secondary" onClick={openAgentsSettings}>
                Open Settings &gt; Agents
              </Button>
            </>
          )}
        </div>
      )}

      {running.length > 0 && (
        <section aria-labelledby="running-sessions" className="space-y-2">
          <h2
            id="running-sessions"
            className="text-xs font-medium uppercase tracking-wider text-rim-text-faint"
          >
            Running
          </h2>
          <ul className="space-y-2">
            {running.map((key) => (
              <RunningRow
                key={key}
                sessionKey={key}
                session={sessions[key]}
                status={statuses[key]}
                entry={entryOf(key)}
              />
            ))}
          </ul>
        </section>
      )}

      {recentShown.length > 0 && (
        <section aria-labelledby="recent-sessions" className="space-y-2">
          <h2
            id="recent-sessions"
            className="text-xs font-medium uppercase tracking-wider text-rim-text-faint"
          >
            Recent
          </h2>
          <ul className="space-y-2">
            {recentShown.map((entry) => (
              <RecentRow key={entry.key} entry={entry} inMemory={entry.key in sessions} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** A folder's name, with its full path on hover or focus. */
export function FolderName({ path }: { path: string }) {
  return (
    <HoverTooltip content={<span className="font-mono">{path}</span>}>
      <span
        tabIndex={0}
        aria-label={`Folder ${path}`}
        className="min-w-0 truncate rounded font-mono text-xs text-rim-text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
      >
        {folderName(path)}
      </span>
    </HoverTooltip>
  );
}

interface RowProps {
  /** The session's key, which its rename acts on. */
  sessionKey: string;
  /** Whether the session has a recent entry, which a name is kept in. */
  renamable: boolean;
  name: string;
  title: string | null;
  cwd: string | null;
  lastActivityAt: string | null;
  status?: AgentSessionStatus;
  /** Whether it finished a turn or started waiting since the person last had its page open. */
  unseen: boolean;
  onOpen: () => void;
  /** Opens it in a window of its own. */
  onOpenWindow: () => void;
  openLabel: string;
  /** The session's project, when it has one that still exists. */
  project: SessionProject | null;
  children?: React.ReactNode;
}

function Row({
  sessionKey,
  renamable,
  name,
  title,
  cwd,
  lastActivityAt,
  status,
  unseen,
  onOpen,
  onOpenWindow,
  openLabel,
  project,
  children,
}: RowProps) {
  const shownName = showInvisibleCharacters(name);
  const inWindow = useSessionWindow(sessionKey) !== null;
  const { bind, menu } = useContextMenu();
  const [renaming, setRenaming] = useState(false);
  const renameRef = useRef<HTMLButtonElement>(null);
  useRestoreRenameFocus(renaming, renameRef);
  const openButton = (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${openLabel} ${shownName}: ${title ?? UNTITLED_SESSION}${unseen ? ", new" : ""}${inWindow ? `, ${IN_OWN_WINDOW}` : ""}`}
      className="min-w-0 flex-[1_1_14rem] rounded text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rim-accent"
    >
      <span className="flex flex-wrap items-center gap-2">
        {unseen && (
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-rim-accent" />
        )}
        <span className="text-sm font-medium text-rim-text">{shownName}</span>
        {status && <SessionStatusChip status={status} />}
        {status && <BackgroundCount sessionKey={sessionKey} />}
        {inWindow && <InOwnWindowIcon />}
      </span>
      <span className="mt-0.5 block truncate text-sm text-rim-text-muted">
        {title ? showInvisibleCharacters(title) : UNTITLED_SESSION}
      </span>
    </button>
  );
  return (
    <li
      {...(renaming
        ? {}
        : bind(() => sessionWindowItems(sessionKey, onOpenWindow), {
            label: `${shownName}: ${title ?? UNTITLED_SESSION}`,
          }))}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-rim-line bg-rim-panel px-4 py-3"
    >
      {renaming ? (
        <div className="min-w-0 flex-[1_1_14rem]">
          <span className="block text-sm font-medium text-rim-text">{shownName}</span>
          <div className="mt-0.5 flex">
            <SessionRenameField
              value={title ?? ""}
              onSave={(text) => {
                renameAgentSession(sessionKey, text);
                setRenaming(false);
              }}
              onCancel={() => setRenaming(false)}
            />
          </div>
        </div>
      ) : (
        openButton
      )}
      <span className="flex min-w-0 items-center gap-3">
        {cwd && <FolderName path={cwd} />}
        {project && (
          <button
            type="button"
            aria-label={`Open project ${showInvisibleCharacters(project.name)}`}
            onClick={() =>
              useShellStore.getState().setMainSurface({ kind: "project", id: project.id })
            }
            className="min-w-0 max-w-40 truncate rounded text-xs text-rim-text-muted hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
          >
            {showInvisibleCharacters(project.name)}
          </button>
        )}
        {lastActivityAt && (
          <time dateTime={lastActivityAt} className="shrink-0 text-xs text-rim-text-faint">
            {formatRelativeTime(lastActivityAt)}
          </time>
        )}
        {renamable && !renaming && (
          <Button
            ref={renameRef}
            type="button"
            size="sm"
            variant="ghost"
            aria-label={`Rename ${shownName}: ${title ?? UNTITLED_SESSION}`}
            onClick={() => setRenaming(true)}
          >
            Rename
          </Button>
        )}
        {children}
      </span>
      <IsolatedMenu>{menu}</IsolatedMenu>
    </li>
  );
}

function RunningRow({
  sessionKey,
  session,
  status,
  entry,
}: {
  sessionKey: string;
  session: AgentSession;
  status: AgentSessionStatus;
  entry: RecentAgentSession | undefined;
}) {
  const snapshot = session.getSnapshot();
  const unseen = useRunningAgentSessionsStore((s) => s.unseen[sessionKey] === true);
  const project = useSessionProject(sessionKey);
  return (
    <Row
      sessionKey={sessionKey}
      renamable={entry !== undefined}
      project={project}
      unseen={unseen}
      name={snapshot.name}
      title={entry ? shownTitle(entry) : null}
      cwd={snapshot.cwd}
      lastActivityAt={entry?.lastActivityAt ?? null}
      status={status}
      openLabel="Open"
      onOpen={() => openAgentSession(sessionKey)}
      onOpenWindow={() => openSessionWindow(sessionKey)}
    />
  );
}

function RecentRow({ entry, inMemory }: { entry: RecentAgentSession; inMemory: boolean }) {
  const profileThere = useAgentProgramsStore((s) =>
    s.profiles.some((profile) => profile.id === entry.profileId),
  );
  const reopens = !inMemory && entry.canReopen && profileThere;
  const unseen = useRunningAgentSessionsStore((s) => s.unseen[entry.key] === true);
  const project = useSessionProject(entry.key);
  const then = (open: (key: string) => void) => () => {
    if (reopens) reopenAgentSession(entry.key);
    open(entry.key);
  };
  return (
    <Row
      sessionKey={entry.key}
      renamable
      project={project}
      unseen={unseen}
      name={entry.agentName}
      title={shownTitle(entry)}
      cwd={entry.cwd}
      lastActivityAt={entry.lastActivityAt}
      openLabel={reopens ? "Reopen" : "Open"}
      onOpen={then(openAgentSession)}
      onOpenWindow={then(openSessionWindow)}
    >
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-label={`Remove ${showInvisibleCharacters(entry.agentName)}: ${shownTitle(entry) ?? UNTITLED_SESSION} from the list`}
        onClick={() => removeRecentAgentSession(entry.key)}
      >
        Remove
      </Button>
    </Row>
  );
}
