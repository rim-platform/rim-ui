import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Pencil,
} from "lucide-react";

import { confirmShortcutLabel, detectPlatform } from "../../../../core/runtime/runtime";
import { focusPageSoon } from "../../../../shell/navigation/focusPage";
import { goUpTo } from "../../../../shell/navigation/history";
import { toast } from "../../../../shared/toast";
import { Button } from "../../../../shared/ui/Button";
import { copyToClipboard } from "../../../../shared/ui/contextMenu/menuActions";
import { useOwnWindow } from "../../../../shared/ui/ownWindow";
import { CANCEL_AGENT_TURN } from "../../../commands/runtime/appCommands/agentCommandIds";
import { keystrokeLabel } from "../../../commands/runtime/keystrokeLabel";
import { runCommandFromClick } from "../../../commands/runtime/runFromClick";
import { useKeybindProfileStore } from "../../../commands/state/useKeybindProfileStore";
import { ConfirmActionDialog } from "../../../conversations/components/ConfirmActionDialog";
import { CodeName, LeadBranch } from "../../../projects/components/LeadBranch";
import { WrapUpPanel } from "../../../projects/components/WrapUpPanel";
import { useProjectTeamViews } from "../../../projects/hooks/useProjectTeamViews";
import { stopLeadText } from "../../../projects/runtime/agentTeam";
import { isWrapUpPrompt } from "../../../projects/state/handoffNote";
import type { AgentTeam } from "../../../projects/state/projectTeam";
import { useProjectsStore } from "../../../projects/state/useProjectsStore";
import { useWorkerHistoryStore } from "../../../projects/state/useWorkerHistoryStore";
import { sendWrapUp, showWrapUp, useWrapUpStore } from "../../../projects/state/useWrapUpStore";
import { closeSmallWindow, focusSmallWindow } from "../../../windows/runtime/smallWindows";
import { DESKTOP_ONLY_MESSAGE } from "../../acp/agentRunner";
import {
  cannotReopenSentence,
  type AgentSession,
  type AgentSessionSnapshot,
  type QueuedPrompt,
} from "../../acp/agentSession";
import {
  backgroundCount,
  backgroundStopText,
  type BackgroundTask,
} from "../../acp/backgroundTasks";
import { isAgentCommand, leadPrompt } from "../../runtime/addedByRim";
import { askContext } from "../../runtime/askContext";
import { showInvisibleCharacters } from "../../runtime/invisibleCharacters";
import {
  OPEN_IN_NEW_WINDOW,
  openSessionWindow,
  SHOW_WINDOW,
} from "../../runtime/openSessionWindow";
import { useSessionWindow } from "../../runtime/sessionWindow";
import { useAgentProgramsStore } from "../../state/useAgentProgramsStore";
import { useConnectedAgentsStore } from "../../state/useConnectedAgentsStore";
import {
  agentSessionOf,
  askToStopAgentSession,
  dismissAgentSession,
  endedWithLead,
  endRenameAgentSession,
  isLiveStatus,
  keepSessionPage,
  markAgentSessionSeen,
  renameAgentSession,
  reopenAgentSession,
  requestRenameAgentSession,
  requestStopAgentSession,
  retryAgentSession,
  setLeadInstructions,
  shownTitle,
  stopAgentSession,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
  type RecentAgentSession,
  type SessionTeam,
} from "../../state/useAgentSessionsStore";
import { removeAbout, setAbout, useAskAgentStore } from "../../state/useAskAgentStore";
import { useSessionPageStore } from "../../state/useSessionPageStore";
import { useStartAgentSessionStore } from "../../state/useStartAgentSessionStore";
import { AgentSignInDialog } from "../AgentSignInDialog";
import { AgentTranscript } from "./AgentTranscript";
import { UnaskedPostingLine } from "./UnaskedPosting";
import { PageBar } from "./AgentSessionsPage";
import { ApprovalCard } from "./ApprovalCard";
import { AboutChip, RefusalCards } from "./AskAgentParts";
import { BackgroundList } from "./BackgroundList";
import { ContextUsage } from "./ContextUsage";
import { LeadInstructions } from "./LeadInstructions";
import { PlanLimits } from "./PlanLimits";
import { QueuedList } from "./QueuedList";
import { SessionStatusChip } from "./sessionParts";
import { SessionRenameField, useRestoreRenameFocus } from "./SessionRename";
import { SessionSettings } from "./SessionSettings";
import {
  agentCannotSentence,
  BACKGROUND_TITLE,
  bridgeOffSentence,
  cannotReadRimSentence,
  openAgentSession,
  openAgentsSettings,
  PROFILE_GONE,
  sandboxSentence,
  UNTITLED_SESSION,
} from "./sessionText";
import { useSessionProject, type SessionProject } from "./useSessionProject";
import { useLiveTitles } from "./useSessionStatuses";
import { useSessionSnapshot } from "./useSessionSnapshot";

/** How close to the bottom, in pixels, still counts as following the transcript. */
const FOLLOW_SLACK = 40;

/** No keys: the same array each render, so a subscription is not remade. */
const NO_KEYS: readonly string[] = [];

/** Goes up to the agent sessions list, back through the history when the list came just before. */
function backToList(): void {
  goUpTo({ kind: "agent-sessions" });
}

/** A session's place in its project's agent team, with the team's name. */
interface SessionTeamPlace {
  place: SessionTeam;
  /** The team, or `null` when it is gone. */
  team: AgentTeam | null;
  /** The team's name, or `null` when the team is gone. */
  teamName: string | null;
}

/**
 * The team place of the session with `key`, the one in memory first, then its recent entry, with
 * the team from its project.
 *
 * @returns The place, or `null` when the session has none.
 */
function useSessionTeam(key: string): SessionTeamPlace | null {
  const running = useRunningAgentSessionsStore((s) => s.teams[key]);
  const stored = useAgentSessionsStore((s) => s.recent.find((item) => item.key === key)?.team);
  const project = useSessionProject(key);
  const place = running ?? stored ?? null;
  const team = useProjectsStore((s) =>
    place === null || project === null
      ? null
      : (s.projects
          .find((item) => item.id === project.id)
          ?.local.teams.teams.find((item) => item.id === place.teamId) ?? null),
  );
  return place === null ? null : { place, team, teamName: team?.name ?? null };
}

/**
 * One agent session's page, by its key. In the main window a note stands in for it while the
 * session is in a window of its own.
 */
export function AgentSessionPage({ sessionKey }: { sessionKey: string }) {
  const { id } = useOwnWindow();
  const sessionWindow = useSessionWindow(sessionKey);
  if (id === null && sessionWindow !== null) {
    return <InOwnWindowNote sessionKey={sessionKey} windowId={sessionWindow} />;
  }
  return <SessionPage sessionKey={sessionKey} />;
}

function SessionPage({ sessionKey }: { sessionKey: string }) {
  const session = useRunningAgentSessionsStore((s) => s.sessions[sessionKey]);
  const entry = useAgentSessionsStore((s) => s.recent.find((item) => item.key === sessionKey));
  const snapshot = useSessionSnapshot(session);
  const unseen = useRunningAgentSessionsStore((s) => s.unseen[sessionKey] === true);
  // The page being shown is the person looking at the session.
  useEffect(() => {
    markAgentSessionSeen(sessionKey);
  }, [sessionKey, unseen]);
  if (detectPlatform() !== "desktop") {
    return (
      <div className="flex h-full flex-col">
        <SessionBar sessionKey={sessionKey} name="Agent session" />
        <div className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6">
          <p className="text-sm text-rim-text-muted">{DESKTOP_ONLY_MESSAGE}.</p>
        </div>
      </div>
    );
  }
  if (!session || !snapshot) return <NotRunning sessionKey={sessionKey} entry={entry} />;
  return (
    <LiveSession sessionKey={sessionKey} session={session} snapshot={snapshot} entry={entry} />
  );
}

/** Goes up from a session's page to its project's, or to the agent sessions list. */
function BackButton({ project }: { project: SessionProject | null }) {
  return (
    <button
      type="button"
      aria-label={
        project ? `Back to ${showInvisibleCharacters(project.name)}` : "Back to agent sessions"
      }
      onClick={project ? () => goUpTo({ kind: "project", id: project.id }) : backToList}
      className="rounded p-1 text-rim-text-muted hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
    >
      <ArrowLeft className="h-4 w-4" />
    </button>
  );
}

/** What the main window shows of a session that is in a window of its own, with both ways to it. */
function InOwnWindowNote({ sessionKey, windowId }: { sessionKey: string; windowId: string }) {
  const project = useSessionProject(sessionKey);
  const agentName = useAgentSessionsStore(
    (s) => s.recent.find((item) => item.key === sessionKey)?.agentName,
  );
  const session = useRunningAgentSessionsStore((s) => s.sessions[sessionKey]);
  const name = agentName ?? session?.getSnapshot().name ?? "Agent session";
  const bringBack = () => {
    closeSmallWindow(windowId);
    focusPageSoon();
  };
  return (
    <div className="flex h-full flex-col">
      <PageBar>
        <BackButton project={project} />
        <span className="min-w-0 truncate text-sm text-rim-text-muted">
          {showInvisibleCharacters(name)}
        </span>
      </PageBar>
      <div className="mx-auto w-full max-w-3xl space-y-3 px-4 py-5 sm:px-6">
        <h1 className="text-sm font-medium text-rim-text">This session is in its own window</h1>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => focusSmallWindow(windowId)}>
            {SHOW_WINDOW}
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={bringBack}>
            Bring it back here
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Moves the session's page into a window of its own; nothing in a window that is one. */
function OpenInWindowButton({ sessionKey }: { sessionKey: string }) {
  const { id } = useOwnWindow();
  if (id !== null) return null;
  return (
    <button
      type="button"
      aria-label={OPEN_IN_NEW_WINDOW}
      title={OPEN_IN_NEW_WINDOW}
      onClick={() => openSessionWindow(sessionKey)}
      className="shrink-0 rounded p-1 text-rim-text-muted hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
    >
      <ExternalLink aria-hidden="true" className="h-4 w-4" />
    </button>
  );
}

/**
 * The session's top line: the way back, up to its project's page when it has one that exists, else
 * to the agent sessions list, and the session's name after the project's, then its title with a
 * button that renames it, once the session has a recent entry. In a window of its own there is no
 * way back, and the title bar has the name and the title.
 */
function SessionBar({
  sessionKey,
  name,
  entry,
  children,
}: {
  sessionKey: string;
  name: string;
  entry?: RecentAgentSession;
  children?: React.ReactNode;
}) {
  const renaming = useRunningAgentSessionsStore((s) => s.renameKey === sessionKey) && !!entry;
  const title = entry ? shownTitle(entry) : null;
  const sessions = useRunningAgentSessionsStore((s) => s.sessions);
  const liveKeys = useMemo(() => (entry ? NO_KEYS : [sessionKey]), [entry, sessionKey]);
  const liveTitle = useLiveTitles(sessions, liveKeys)[sessionKey];
  const renameRef = useRef<HTMLButtonElement>(null);
  useRestoreRenameFocus(renaming, renameRef);
  const project = useSessionProject(sessionKey);
  const projectName = project ? showInvisibleCharacters(project.name) : null;
  const team = useSessionTeam(sessionKey);
  const leads = team?.place.role === "lead" && team.teamName !== null ? team.teamName : null;
  const ownWindow = useOwnWindow().id !== null;
  const projectLink = project && projectName !== null && (
    <button
      type="button"
      onClick={() => goUpTo({ kind: "project", id: project.id })}
      className="max-w-48 shrink-0 truncate rounded text-rim-text-muted hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
    >
      {projectName}
    </button>
  );
  const renameField = renaming && (
    <SessionRenameField
      value={title ?? ""}
      onSave={(text) => {
        renameAgentSession(sessionKey, text);
        endRenameAgentSession();
      }}
      onCancel={endRenameAgentSession}
    />
  );
  const heading = ownWindow ? (
    (projectLink || renameField) && (
      <div className="flex min-w-0 items-center gap-1 text-sm font-medium">
        {projectLink}
        {renameField}
      </div>
    )
  ) : (
    <>
      <BackButton project={project} />
      <h1 className="flex min-w-0 items-center gap-1 text-sm font-medium text-rim-text">
        {projectLink && (
          <>
            {projectLink}
            <span aria-hidden className="text-rim-text-faint">
              /
            </span>
          </>
        )}
        <span className="min-w-0 shrink-0 truncate">{showInvisibleCharacters(name)}</span>
        {entry && (
          <>
            <span aria-hidden className="text-rim-text-faint">
              /
            </span>
            {renameField || (
              <span className="min-w-0 truncate font-normal text-rim-text-muted">
                {title ? showInvisibleCharacters(title) : UNTITLED_SESSION}
              </span>
            )}
          </>
        )}
        {!entry && liveTitle !== undefined && (
          <>
            <span aria-hidden className="text-rim-text-faint">
              /
            </span>
            <span className="min-w-0 truncate font-normal text-rim-text-muted">
              {showInvisibleCharacters(liveTitle)}
            </span>
          </>
        )}
      </h1>
    </>
  );
  return (
    <PageBar wrap={ownWindow}>
      {heading}
      {leads !== null && (
        <span className="max-w-40 shrink-0 truncate text-xs text-rim-text-muted">
          {showInvisibleCharacters(leads)} lead
        </span>
      )}
      {entry && !renaming && (
        <button
          ref={renameRef}
          type="button"
          aria-label="Rename session"
          title="Rename session"
          onClick={() => requestRenameAgentSession(sessionKey)}
          className="shrink-0 rounded p-1 text-rim-text-muted hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
        >
          <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      )}
      {children}
    </PageBar>
  );
}

/** The folder's full path, with a Copy button. */
function FolderLine({ path }: { path: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <code className="min-w-0 flex-1 truncate font-mono text-xs text-rim-text" title={path}>
        {path}
      </code>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-label="Copy the folder's path"
        onClick={() => copyToClipboard(path)}
      >
        Copy
      </Button>
    </div>
  );
}

function SandboxNote({ folder }: { folder: string }) {
  return <p className="text-xs text-rim-text-muted">{sandboxSentence(folder)}</p>;
}

/** A session that isn't in memory: what is known of it, and opening it again where it can be. */
function NotRunning({
  sessionKey,
  entry,
}: {
  sessionKey: string;
  entry: RecentAgentSession | undefined;
}) {
  const profileThere = useAgentProgramsStore((s) =>
    entry ? s.profiles.some((profile) => profile.id === entry.profileId) : false,
  );
  const project = useSessionProject(sessionKey);
  const projectFolder = useProjectsStore(
    (s) => s.projects.find((item) => item.id === project?.id)?.local.folder ?? null,
  );
  const cleaned = useWorkerHistoryStore((s) =>
    s.workers.some((item) => item.id === sessionKey && item.cleaned !== null),
  );
  const team = useSessionTeam(sessionKey);
  // A new session in the same project starts with this one's program and folder, or the project's
  // for a lead, whose folder is its own.
  const showStart = () => {
    const start = useStartAgentSessionStore.getState();
    if (project && entry) {
      const ownFolder = entry.team?.role === "lead" && entry.team.folder !== null;
      start.showFor({
        projectId: project.id,
        profileId: entry.profileId,
        folder: ownFolder ? projectFolder : entry.cwd,
      });
    } else {
      start.show();
    }
  };
  if (!entry) {
    return (
      <div className="flex h-full flex-col">
        <SessionBar sessionKey={sessionKey} name="Agent session" />
        <div className="mx-auto w-full max-w-3xl space-y-3 px-4 py-5 sm:px-6">
          <p className="text-sm text-rim-text-muted">
            {endedWithLead(sessionKey)
              ? "This worker ended with its lead."
              : "That agent session is no longer here."}
          </p>
          <Button type="button" size="sm" variant="secondary" onClick={backToList}>
            Agent sessions
          </Button>
        </div>
      </div>
    );
  }
  const reopen = () => {
    const refused = reopenAgentSession(sessionKey);
    if (refused === "profile_gone") toast.error(PROFILE_GONE);
    else if (refused === "cannot_reopen") toast.error(cannotReopenSentence(entry.agentName));
  };
  return (
    <div className="flex h-full flex-col">
      <SessionBar sessionKey={sessionKey} name={entry.agentName} entry={entry}>
        <SessionStatusChip status="ended" />
        <div className="ml-auto flex shrink-0 items-center">
          <OpenInWindowButton sessionKey={sessionKey} />
        </div>
      </SessionBar>
      <div className="space-y-2 border-b border-rim-line px-4 py-2">
        {team?.place.role === "lead" && project && (
          <LeadTeamLines
            sessionKey={sessionKey}
            project={project}
            place={team.place}
            teamName={team.teamName}
          />
        )}
        <FolderLine path={entry.cwd} />
        <SandboxNote folder={entry.cwd} />
      </div>
      <div className="mx-auto w-full max-w-3xl space-y-3 px-4 py-5 sm:px-6">
        <p className="text-sm font-medium text-rim-text">
          {shownTitle(entry) ? showInvisibleCharacters(shownTitle(entry) ?? "") : UNTITLED_SESSION}
        </p>
        {!profileThere ? (
          <p className="text-sm text-rim-text-muted">{PROFILE_GONE}</p>
        ) : entry.canReopen ? (
          <>
            <p className="text-sm text-rim-text-muted">
              This session isn&apos;t running. Reopening starts{" "}
              {showInvisibleCharacters(entry.agentName)} again, and it shows the session&apos;s
              history.
            </p>
            <Button type="button" size="sm" onClick={reopen}>
              Reopen
            </Button>
          </>
        ) : (
          <>
            <p className="text-sm text-rim-text-muted">
              {cleaned
                ? "This lead's folder was cleaned up, so it can't be reopened."
                : cannotReopenSentence(showInvisibleCharacters(entry.agentName))}
            </p>
            <Button type="button" size="sm" onClick={showStart}>
              Start a session
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** The identity a lead or worker reads RIM with, or nothing when it has none. */
function IdentityLine({ name }: { name: string | undefined }) {
  if (name === undefined) return null;
  return (
    <p className="break-words">
      Reads RIM as <span className="text-rim-text">{showInvisibleCharacters(name)}</span>
    </p>
  );
}

/** What the session's team is called: by its name, or that it was removed. */
function teamText(teamName: string | null): string {
  return teamName !== null ? `the ${showInvisibleCharacters(teamName)} team` : "a removed team";
}

/** How many workers a lead runs, in words. */
function ownWorkers(count: number): string {
  return `${count === 0 ? "no" : count} ${count === 1 ? "worker" : "workers"} of its own`;
}

/**
 * A lead's team lines: its team, how many of its workers run while it runs, where it works, and the
 * identity it reads RIM with while it has one.
 */
function LeadTeamLines({
  sessionKey,
  project,
  place,
  teamName,
}: {
  sessionKey: string;
  project: SessionProject;
  place: Extract<SessionTeam, { role: "lead" }>;
  teamName: string | null;
}) {
  const views = useProjectTeamViews(project.id);
  const lead = views.flatMap((view) => view.leads).find((item) => item.key === sessionKey);
  const identity = useConnectedAgentsStore(
    (s) => s.agents.find((agent) => agent.leadKey === sessionKey)?.name,
  );
  const { folder } = place;
  const several = folder !== null && folder.repos.length > 0;
  return (
    <div className="space-y-1 text-xs text-rim-text-muted">
      <p className="break-words">
        Leads {teamText(teamName)}
        {lead && `, ${ownWorkers(lead.runningWorkers)}`}
        {" · "}
        {folder === null ? (
          "works in the project's folder"
        ) : (
          <>
            {several ? "works in worktrees of its own, on " : "works in its own worktree, on "}
            <LeadBranch
              branch={folder.branch}
              baseBranch={!several && folder.bases.length === 1 ? folder.bases[0].branch : null}
              repos={folder.repos}
            />
          </>
        )}
      </p>
      <IdentityLine name={identity} />
    </div>
  );
}

/**
 * A worker's team lines: its team, the lead that started it, opening that session, the lead's
 * program, the worker's branch and repositories, the lead's branch it started from, and the
 * identity it reads RIM with while it has one.
 */
function WorkerTeamLine({
  sessionKey,
  project,
  place,
  teamName,
}: {
  sessionKey: string;
  project: SessionProject;
  place: Extract<SessionTeam, { role: "worker" }>;
  teamName: string | null;
}) {
  const views = useProjectTeamViews(project.id);
  const lead =
    views.flatMap((view) => view.leads).find((item) => item.key === place.leadKey) ?? null;
  const identity = useConnectedAgentsStore(
    (s) => s.agents.find((agent) => agent.workerKey === sessionKey)?.name,
  );
  return (
    <div className="space-y-1 text-xs text-rim-text-muted">
      <p className="flex flex-wrap items-baseline gap-x-1">
        <span>
          {teamName !== null ? `${showInvisibleCharacters(teamName)} team` : "Its team"}, led by
        </span>
        {lead ? (
          <>
            <button
              type="button"
              onClick={() => openAgentSession(lead.key)}
              className="rounded text-rim-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
            >
              {showInvisibleCharacters(lead.name)}
            </button>
            <span>({showInvisibleCharacters(lead.program)})</span>
          </>
        ) : (
          <span>{showInvisibleCharacters(place.leadName)}</span>
        )}
        <span aria-hidden>·</span>
        <span>
          <CodeName>{place.branch}</CodeName>
          {place.repos && place.repos.length > 0 && (
            <>
              {" "}
              in <CodeName>{place.repos.join(", ")}</CodeName>
            </>
          )}
          {lead !== null && lead.branch !== null && (
            <>
              , started from <CodeName>{lead.branch}</CodeName>
            </>
          )}
        </span>
      </p>
      <IdentityLine name={identity} />
    </div>
  );
}

/** Whether the agent offers settings the header shows. */
function hasSettings(snapshot: AgentSessionSnapshot): boolean {
  return snapshot.configOptions.length > 0 || snapshot.models !== null || snapshot.modes.length > 0;
}

/** How many run in the session's background, which shows or hides their list; nothing for none. */
function BackgroundChip({
  sessionKey,
  background,
}: {
  sessionKey: string;
  background: readonly BackgroundTask[];
}) {
  const hidden = useSessionPageStore((s) => s.pages[sessionKey]?.backgroundHidden === true);
  if (background.length === 0) return null;
  return (
    <button
      type="button"
      aria-expanded={!hidden}
      title={BACKGROUND_TITLE}
      onClick={() => keepSessionPage(sessionKey, { backgroundHidden: !hidden })}
      className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-rim-accent/40 bg-rim-accent/10 px-2 text-xs text-rim-accent hover:border-rim-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
    >
      {backgroundCount(background)}
    </button>
  );
}

function LiveSession({
  sessionKey,
  session,
  snapshot,
  entry,
}: {
  sessionKey: string;
  session: AgentSession;
  snapshot: AgentSessionSnapshot;
  entry: RecentAgentSession | undefined;
}) {
  const { status, name, cwd } = snapshot;
  const live = isLiveStatus(status);
  const turnRunning = status === "working" || status === "waiting";
  const confirmingStop = useRunningAgentSessionsStore((s) => s.stopConfirmKey === sessionKey);
  const profileThere = useAgentProgramsStore((s) =>
    s.profiles.some((profile) => profile.id === snapshot.profileId),
  );
  const shownName = showInvisibleCharacters(name);
  const queuedCount = snapshot.queued.length;
  const queuedSentence =
    queuedCount === 0
      ? ""
      : queuedCount === 1
        ? " Your queued message is not sent."
        : " Your queued messages are not sent.";
  const canReopen = !live && entry?.canReopen === true && profileThere;
  const project = useSessionProject(sessionKey);
  const team = useSessionTeam(sessionKey);
  const leads = team?.place.role === "lead";
  const { id: windowId } = useOwnWindow();
  const leadTitle = leads && entry ? shownTitle(entry) : null;
  // Read while the question shows, so that it tells the workers and leads running then.
  const leadStop = confirmingStop ? stopLeadText(sessionKey) : null;
  const backgroundStop = confirmingStop
    ? backgroundStopText(snapshot.background, snapshot.transcript)
    : null;
  const stopText = [
    turnRunning
      ? `${shownName} is in the middle of a turn. Stopping ends the agent program, and what it was doing stops where it is.${queuedSentence}`
      : null,
    backgroundStop === null ? null : showInvisibleCharacters(backgroundStop),
    leadStop === null ? null : showInvisibleCharacters(leadStop),
  ]
    .filter((part) => part !== null)
    .join(" ");
  // An open draft that was closed opens again; otherwise the request goes to the agent.
  const wrapUp = () => {
    const current = useWrapUpStore.getState().wrapUps[sessionKey];
    if (current && !current.shown) {
      showWrapUp(sessionKey, true);
      return;
    }
    if (project) sendWrapUp(sessionKey, session, project.id).catch(showSendError);
  };

  return (
    <div className="flex h-full flex-col">
      <SessionBar sessionKey={sessionKey} name={name} entry={entry}>
        <SessionStatusChip status={status} />
        <BackgroundChip sessionKey={sessionKey} background={snapshot.background} />
        <ContextUsage snapshot={snapshot} agentName={shownName} />
        <PlanLimits snapshot={snapshot} agentName={shownName} />
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {turnRunning && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              title={`Cancel turn (${keystrokeLabel("Esc")})`}
              onClick={() => void runCommandFromClick(CANCEL_AGENT_TURN)}
            >
              Cancel turn
            </Button>
          )}
          {live && project && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={status !== "ready"}
              title={turnRunning ? `Wait until ${shownName} is done` : undefined}
              onClick={wrapUp}
            >
              Wrap up
            </Button>
          )}
          {live ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="border-rim-danger/50 text-rim-danger hover:text-rim-danger"
              onClick={() =>
                leads ? askToStopAgentSession(sessionKey) : requestStopAgentSession(sessionKey)
              }
            >
              {leads ? "Stop…" : "Stop"}
            </Button>
          ) : (
            <>
              {canReopen && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => reopenAgentSession(sessionKey)}
                >
                  Reopen
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  dismissAgentSession(sessionKey);
                  if (windowId === null) backToList();
                  else closeSmallWindow(windowId);
                }}
              >
                Close
              </Button>
            </>
          )}
          <OpenInWindowButton sessionKey={sessionKey} />
        </div>
      </SessionBar>

      <div className="relative flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="space-y-2 border-b border-rim-line px-4 py-2">
            {team?.place.role === "lead" && project && (
              <LeadTeamLines
                sessionKey={sessionKey}
                project={project}
                place={team.place}
                teamName={team.teamName}
              />
            )}
            {team?.place.role === "worker" && project && (
              <WorkerTeamLine
                sessionKey={sessionKey}
                project={project}
                place={team.place}
                teamName={team.teamName}
              />
            )}
            {live && <UnaskedPostingLine agentId={snapshot.rimAgentId} />}
            {live && hasSettings(snapshot) && (
              <div
                role="group"
                aria-label={`${shownName}'s settings`}
                className="flex flex-wrap items-start gap-x-4 gap-y-1"
              >
                <SessionSettings sessionKey={sessionKey} session={session} snapshot={snapshot} />
              </div>
            )}
            {cwd && <FolderLine path={cwd} />}
            {cwd && <SandboxNote folder={cwd} />}
          </div>

          <ToolsBanner state={snapshot.rimTools} agentName={shownName} />

          <Transcript
            snapshot={snapshot}
            agentName={name}
            sessionKey={sessionKey}
            teamName={team?.teamName ?? null}
          />

          {live && (
            <RefusalCards
              sessionKey={sessionKey}
              agentId={snapshot.rimAgentId}
              agentName={shownName}
            />
          )}

          {snapshot.needsSignIn && (
            <SignInBar sessionKey={sessionKey} snapshot={snapshot} agentName={shownName} />
          )}

          {snapshot.pendingPermissions.length > 0 && (
            <Approvals session={session} snapshot={snapshot} agentName={name} />
          )}

          <Composer
            sessionKey={sessionKey}
            session={session}
            snapshot={snapshot}
            agentName={shownName}
          />
        </div>
        <WrapUpPanel sessionKey={sessionKey} agentName={shownName} canStop={live} />
      </div>

      {confirmingStop && (
        <ConfirmActionDialog
          title={`Stop ${leadTitle !== null ? showInvisibleCharacters(leadTitle) : shownName}?`}
          description={stopText || "Stopping ends the agent program."}
          confirmLabel={leads ? "Stop lead" : "Stop"}
          danger
          onConfirm={() => void stopAgentSession(sessionKey)}
          onClose={() => useRunningAgentSessionsStore.setState({ stopConfirmKey: null })}
        />
      )}
    </div>
  );
}

/**
 * Signing in to the session's agent when it said it needs it, then trying again in a new run of
 * it, which sends the refused prompt again.
 */
function SignInBar({
  sessionKey,
  snapshot,
  agentName,
}: {
  sessionKey: string;
  snapshot: AgentSessionSnapshot;
  agentName: string;
}) {
  const profile = useAgentProgramsStore((s) =>
    s.profiles.find((item) => item.id === snapshot.profileId),
  );
  const [open, setOpen] = useState(false);
  const [finished, setFinished] = useState(false);
  if (!profile) return null;
  const retry = () => {
    void retryAgentSession(sessionKey).then((refused) => {
      if (refused === "profile_gone") toast.error(PROFILE_GONE);
    });
  };
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-rim-line bg-rim-panel px-4 py-2">
      <p className="min-w-0 flex-[1_1_16rem] text-xs text-rim-warm">
        {finished
          ? `Once you've signed in, try again: RIM starts ${agentName} again in the same folder.`
          : `Sign in once so ${agentName} can work, then try again.`}
      </p>
      <Button
        type="button"
        size="sm"
        variant={finished ? "secondary" : "primary"}
        onClick={() => setOpen(true)}
      >
        Sign in to {agentName}
      </Button>
      {finished && (
        <Button type="button" size="sm" onClick={retry}>
          Try again
        </Button>
      )}
      {open && (
        <AgentSignInDialog
          profile={profile}
          onClose={() => setOpen(false)}
          onFinished={() => setFinished(true)}
        />
      )}
    </div>
  );
}

/** What the session says about RIM's tools: nothing while the agent has them. */
function ToolsBanner({
  state,
  agentName,
}: {
  state: AgentSessionSnapshot["rimTools"];
  agentName: string;
}) {
  if (state === "bridge_off") {
    return (
      <div className="flex flex-wrap items-center gap-3 border-b border-rim-line bg-rim-panel px-4 py-2">
        <p className="min-w-0 flex-[1_1_16rem] text-xs text-rim-warm">
          {bridgeOffSentence(agentName)}
        </p>
        <Button type="button" size="sm" variant="secondary" onClick={openAgentsSettings}>
          Open Settings &gt; Agents
        </Button>
      </div>
    );
  }
  if (state === "agent_cannot") {
    return (
      <div className="border-b border-rim-line bg-rim-panel px-4 py-2">
        <p className="text-xs text-rim-text-muted">{agentCannotSentence(agentName)}</p>
      </div>
    );
  }
  if (state === "no_identity") {
    return (
      <div className="border-b border-rim-line bg-rim-panel px-4 py-2">
        <p className="text-xs text-rim-text-muted">
          {cannotReadRimSentence(agentName, "no_identity")}
        </p>
      </div>
    );
  }
  return null;
}

/**
 * The transcript, following new content unless the person scrolled up. A place above the bottom is
 * kept as the person scrolls, for when the page shows again, there or in another window.
 */
function Transcript({
  snapshot,
  agentName,
  sessionKey,
  teamName,
}: {
  snapshot: AgentSessionSnapshot;
  agentName: string;
  sessionKey: string;
  teamName: string | null;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { transcript, status, error, stderrTail } = snapshot;
  const [kept] = useState(() => useSessionPageStore.getState().pages[sessionKey]?.scroll ?? null);
  const following = useRef(kept === null);
  const [behind, setBehind] = useState(
    () =>
      kept !== null && (kept.behind || kept.transcript !== transcript || kept.status !== status),
  );
  const behindRef = useRef(behind);
  /** The transcript and status last handled. */
  const handled = useRef({ transcript, status });

  useLayoutEffect(() => {
    behindRef.current = behind;
  }, [behind]);

  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    if (kept !== null) element.scrollTop = kept.top;
  }, [kept]);

  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const changed = handled.current.transcript !== transcript || handled.current.status !== status;
    handled.current = { transcript, status };
    if (following.current) element.scrollTop = element.scrollHeight;
    else if (changed) setBehind(true);
  }, [transcript, status]);

  const jump = () => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
    following.current = true;
    setBehind(false);
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scrollRef}
        className="h-full overflow-y-auto"
        onScroll={(event) => {
          const element = event.currentTarget;
          const atEnd =
            element.scrollHeight - element.scrollTop - element.clientHeight <= FOLLOW_SLACK;
          following.current = atEnd;
          if (atEnd) setBehind(false);
          keepSessionPage(sessionKey, {
            scroll: atEnd
              ? null
              : { top: element.scrollTop, behind: behindRef.current, ...handled.current },
          });
        }}
      >
        <div className="mx-auto max-w-3xl space-y-3 px-4 py-4 sm:px-6">
          {transcript.length === 0 && status === "starting" && (
            <p className="text-sm text-rim-text-muted">
              Starting {showInvisibleCharacters(agentName)}…
            </p>
          )}
          <AgentTranscript
            items={transcript}
            agentName={agentName}
            sessionKey={sessionKey}
            turnStatus={status}
            teamName={teamName}
          />
          {status === "failed" && error && <StartFailure error={error} stderrTail={stderrTail} />}
          {status === "ended" && <p className="text-xs text-rim-text-muted">Session ended.</p>}
        </div>
      </div>
      {behind && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={jump}
          className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 shadow"
        >
          <ArrowDown className="h-3 w-3" />
          Jump to latest
        </Button>
      )}
    </div>
  );
}

/** Why the session failed, with the program's last output lines folded away. */
export function StartFailure({
  error,
  stderrTail,
}: {
  error: string;
  stderrTail: readonly string[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-1">
      <p role="alert" className="text-sm text-rim-danger">
        {error}
      </p>
      {stderrTail.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="flex items-center gap-1 rounded text-xs text-rim-text-faint hover:text-rim-text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
          >
            {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            The program&apos;s last output
          </button>
          {open && (
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-rim-void px-2 py-1 font-mono text-xs text-rim-text-muted">
              {stderrTail.join("\n")}
            </pre>
          )}
        </>
      )}
    </div>
  );
}

/** The permission requests waiting for the person; the first takes focus when it appears. */
function Approvals({
  session,
  snapshot,
  agentName,
}: {
  session: AgentSession;
  snapshot: AgentSessionSnapshot;
  agentName: string;
}) {
  const firstRef = useRef<HTMLDivElement>(null);
  const firstId = snapshot.pendingPermissions[0]?.requestId;
  useEffect(() => {
    if (firstId !== undefined) firstRef.current?.focus();
  }, [firstId]);
  return (
    <div
      aria-label="Waiting for your answer"
      className="max-h-[50%] shrink-0 space-y-2 overflow-y-auto border-t border-rim-line px-4 py-3"
    >
      <div className="mx-auto max-w-3xl space-y-2">
        {snapshot.pendingPermissions.map((pending, index) => (
          <ApprovalCard
            key={pending.requestId}
            ref={index === 0 ? firstRef : undefined}
            session={session}
            agentName={agentName}
            pending={pending}
          />
        ))}
      </div>
    </div>
  );
}

/** What Enter does while a turn runs, why the composer is off, or `null` when it sends. */
function composerHint(
  snapshot: AgentSessionSnapshot,
  agentName: string,
  vimMode: boolean,
): string | null {
  const steering = snapshot.agent?.steering === true;
  // In Vim mode, Escape first leaves the prompt field.
  const escape = vimMode ? "" : " Esc cancels the turn.";
  const sendNow = `Enter sends your message now, ${confirmShortcutLabel()} when it finishes.`;
  switch (snapshot.status) {
    case "ready":
      return null;
    case "starting":
      return `${agentName} is starting…`;
    case "working":
      return steering
        ? `${agentName} is working. ${sendNow}${escape}`
        : `${agentName} is working. Enter queues your message for when it finishes.${escape}`;
    case "waiting":
      return steering
        ? `Waiting for your answer above. ${sendNow}${escape}`
        : `Waiting for your answer above. Enter queues your message.${escape}`;
    case "ended":
    case "failed":
      return "Session ended";
  }
}

/**
 * Where the person writes the next prompt: only what is typed here is sent, with the link and
 * hint of what the chip above says it is about and, on a lead's first task, the instructions the
 * line above the box says go with it. While a turn runs, Enter sends the message into
 * it when the agent can take it and queues it otherwise; Ctrl+Enter or Cmd+Enter queues it.
 */
function Composer({
  sessionKey,
  session,
  snapshot,
  agentName,
}: {
  sessionKey: string;
  session: AgentSession;
  snapshot: AgentSessionSnapshot;
  agentName: string;
}) {
  const text = useSessionPageStore((s) => s.pages[sessionKey]?.text ?? "");
  const setText = (value: string) => keepSessionPage(sessionKey, { text: value });
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const vimMode = useKeybindProfileStore((s) => s.profile.vimMode);
  const hint = composerHint(snapshot, agentName, vimMode);
  const { status, queued } = snapshot;
  const turnRunning = status === "working" || status === "waiting";
  const open = status === "ready" || turnRunning;
  const focusWanted = useRunningAgentSessionsStore((s) => s.focusComposerKey === sessionKey);
  const project = useSessionProject(sessionKey);

  // Puts the cursor where it was left, or at the end, and keeps it when the page is left.
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const kept = useSessionPageStore.getState().pages[sessionKey]?.selection;
    const end = input.value.length;
    input.setSelectionRange(kept?.start ?? end, kept?.end ?? end, kept?.direction);
    return () => {
      keepSessionPage(sessionKey, {
        selection: {
          start: input.selectionStart,
          end: input.selectionEnd,
          direction: input.selectionDirection,
        },
      });
    };
  }, [sessionKey]);

  // Takes the text a command put in for this composer, once.
  useEffect(() => {
    const take = () => {
      const fill = useRunningAgentSessionsStore.getState().fillComposer[sessionKey];
      if (fill === undefined) return;
      useRunningAgentSessionsStore.setState((state) => {
        const { [sessionKey]: _taken, ...fillComposer } = state.fillComposer;
        return { fillComposer };
      });
      keepSessionPage(sessionKey, { text: fill });
    };
    take();
    return useRunningAgentSessionsStore.subscribe(take);
  }, [sessionKey]);

  useEffect(() => {
    if (!open || !focusWanted) return;
    inputRef.current?.focus();
    useRunningAgentSessionsStore.setState({ focusComposerKey: null });
  }, [open, focusWanted]);

  const about = useAskAgentStore((s) => s.about[sessionKey]);
  const instructions = useRunningAgentSessionsStore((s) => s.leadInstructions[sessionKey]);
  const team = useSessionTeam(sessionKey)?.team ?? null;
  const goes = turnRunning
    ? "with the first message you send once it finishes"
    : queued.length > 0
      ? "with the first message you send after the queued ones"
      : isAgentCommand(text)
        ? "with the message after this command"
        : "with your next message";

  const send = (later = false) => {
    if (!open || text.trim() === "") return;
    const prompt = text;
    const context = about ? askContext(about) : undefined;
    setText("");
    if (about) removeAbout(sessionKey);
    // Text typed since the prompt was sent stays after it.
    const putBack = () => {
      const typed = useSessionPageStore.getState().pages[sessionKey]?.text ?? "";
      setText(typed === "" ? prompt : `${prompt}\n\n${typed}`);
      if (about) setAbout(sessionKey, about);
    };
    const current = session.getSnapshot();
    // The Wrap up request sent unchanged in a project session is a wrap-up, as the button's is.
    const wrapUp = project && !about && isWrapUpPrompt(prompt) ? project : null;
    if (current.status === "working" || current.status === "waiting") {
      if (!later && !wrapUp && session.canSteer(prompt)) {
        session.steer(prompt, context).catch((error: unknown) => {
          putBack();
          showSendError(error);
        });
        return;
      }
      try {
        session.enqueue(prompt, context);
      } catch (error) {
        putBack();
        showSendError(error);
      }
      return;
    }
    if (current.queued.length === 0 && wrapUp) {
      sendWrapUp(sessionKey, session, wrapUp.id, prompt).catch((error: unknown) => {
        putBack();
        showSendError(error);
      });
      return;
    }
    if (current.queued.length === 0) {
      const changed = useRunningAgentSessionsStore.getState().leadInstructions[sessionKey];
      const lead = changed !== undefined && !isAgentCommand(prompt) ? team : null;
      const sent = lead ? leadPrompt(prompt, lead.name, changed ?? lead.leadInstructions) : prompt;
      if (lead) setLeadInstructions(sessionKey, undefined);
      session.prompt(sent, context).catch((error: unknown) => {
        putBack();
        if (lead && agentSessionOf(sessionKey) === session) {
          setLeadInstructions(sessionKey, changed);
        }
        showSendError(error);
      });
      return;
    }
    session.sendQueued({ text: prompt, context }).catch((error: unknown) => {
      // A refused send keeps every message in the queue; one refused before joining it goes back.
      if (!session.getSnapshot().queued.some((entry) => entry.text === prompt)) putBack();
      showSendError(error);
    });
  };

  const sendQueued = () => {
    session.sendQueued().catch(showSendError);
  };

  const sendNow = (entry: QueuedPrompt) => {
    session.steerQueued(entry.id).catch(showSendError);
  };

  const canEdit = text === "" && !about;
  const edit = (entry: QueuedPrompt) => {
    if (!canEdit || session.removeQueued(entry.id) === null) return;
    setText(entry.text);
    if (entry.context?.subject) setAbout(sessionKey, entry.context.subject);
    inputRef.current?.focus();
  };

  return (
    <div className="shrink-0 border-t border-rim-line px-4 py-3">
      <div className="mx-auto max-w-3xl space-y-1">
        <BackgroundList sessionKey={sessionKey} session={session} snapshot={snapshot} />
        {open && (
          <QueuedList
            entries={queued}
            agentName={agentName}
            turnRunning={turnRunning}
            canEdit={canEdit}
            onEdit={edit}
            onRemove={(entry) => session.removeQueued(entry.id)}
            onSend={sendQueued}
            canSendNow={(entry) => session.canSteer(entry.text)}
            onSendNow={sendNow}
          />
        )}
        <AboutChip sessionKey={sessionKey} />
        {instructions !== undefined && team && (open || status === "starting") && (
          <LeadInstructions
            teamName={team.name}
            instructions={team.leadInstructions}
            changed={instructions}
            goes={goes}
            onChange={(changed) => setLeadInstructions(sessionKey, changed)}
          />
        )}
        <textarea
          ref={inputRef}
          data-session-composer
          rows={3}
          value={text}
          disabled={!open}
          aria-label={`Prompt for ${agentName}`}
          aria-describedby={hint !== null ? `${sessionKey}-composer-hint` : undefined}
          placeholder={`Tell ${agentName} what to do…`}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            send(event.ctrlKey || event.metaKey);
          }}
          className="w-full resize-y rounded-lg border border-rim-line bg-rim-void px-3 py-2 text-sm text-rim-text outline-none transition placeholder:text-rim-text-faint focus:border-rim-accent/40 disabled:opacity-60"
        />
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p id={`${sessionKey}-composer-hint`} className="min-h-4 text-xs text-rim-text-muted">
            {hint ?? "Enter sends, Shift+Enter adds a line."}
          </p>
          {turnRunning && snapshot.agent?.steering === true && text.trim() !== "" && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              title={confirmShortcutLabel()}
              onClick={() => {
                send(true);
                inputRef.current?.focus();
              }}
            >
              Send when it finishes
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Says why a prompt or a queued message did not reach the agent. */
function showSendError(error: unknown): void {
  toast.error(error instanceof Error ? error.message : "The prompt did not reach the agent.");
}
