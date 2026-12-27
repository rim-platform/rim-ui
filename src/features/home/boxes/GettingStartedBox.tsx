import { type ReactNode } from "react";
import { useQueryClient, type InfiniteData } from "@tanstack/react-query";

import { Button } from "../../../shared/ui/Button";
import { toast } from "../../../shared/toast/useToastStore";
import type { MessagesPage } from "../../../core/types/messages";
import { agentAvailable, commandOfferedHere } from "../../agent/agentAvailability";
import { ExternalLink } from "../../auth/components/ExternalLink";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { useAgentProgramsStore } from "../../agents/state/useAgentProgramsStore";
import { useAgentsSettingsRequestStore } from "../../agents/state/useAgentsSettingsRequestStore";
import { useConnectedAgentsStore } from "../../agents/state/useConnectedAgentsStore";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { useCanManageBots } from "../../bots/availability";
import { useKeybindLabel } from "../../commands/hooks/useKeybindLabel";
import { OPEN_PROJECTS } from "../../commands/runtime/appCommands/projectCommandIds";
import { DISCOVER_PLUGINS_COMMAND_ID } from "../../commands/runtime/appCommands/generalDefinitions";
import { runCommandFromClick } from "../../commands/runtime/runFromClick";
import { settingsTabCommandId } from "../../settings/settingsTabs";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import { useMyServers } from "../../workspaces/api/useMyServers";
import { useWorkspaceCreationLimit } from "../../workspaces/hooks/useWorkspaceCreationLimit";
import { isDirectSpace, useRelayStore } from "../../relay/state/useRelayStore";
import { useShellStore } from "../../../shell/state/useShellStore";
import { EDIT_HOME_COMMAND_ID } from "../editHome";
import { useInviteSignals } from "../useWorkspaceInvited";
import { isNewHere } from "../newHere";
import { hasSaidHello } from "../saidHello";
import { useHomeLayoutStore } from "../state/useHomeLayoutStore";
import { useChannels } from "../../conversations/api/useChannels";
import { openFirstChannel } from "../../workspaces/api/openFirstChannel";
import { keystrokeLabel } from "../../commands/runtime/keystrokeLabel";

/** One more thing to try: what it is called, one muted line, and the command a click runs. */
interface TryRow {
  id: string;
  title: string;
  hint: string;
  /** A keystroke shown after the hint in parentheses, hidden at phone width. */
  keystroke?: string;
  commandId: string;
}

/** The command that opens the search box, which also runs commands. */
const OPEN_SEARCH_COMMAND_ID = "workspace.open_search";
/** The keystroke search has when the person has not changed it. */
const DEFAULT_SEARCH_KEYSTROKE = "Ctrl+Shift+F";
/** The command that opens the Unreads page. */
const OPEN_UNREADS_COMMAND_ID = "workspace.open_unreads";
/** The command that creates a workspace or joins one. */
const ADD_WORKSPACE_COMMAND_ID = "workspace.add";
/** The command that opens a workspace's invite dialog, taking its `server_id`. */
const INVITE_COMMAND_ID = "admin.invite_member";
/** The command that connects an agent from the app. */
const CONNECT_AGENT_COMMAND_ID = "agents.connect_agent";
/** The command that opens the dialog that starts an agent session. */
const START_SESSION_COMMAND_ID = "agents.start_session";
/** Where the desktop app is downloaded. */
const DESKTOP_APP_URL = "https://rim-platform.org/#download";
/** The Home page heading, which takes focus once this box is hidden. */
const HOME_HEADING_SELECTOR = "h1";

/** What the three steps of Getting started know about the person's progress. */
export interface StartProgress {
  /** The progress is still loading, so nothing is known to be done. */
  loading: boolean;
  /** The step's wording and whether it is done, in the order shown. */
  steps: StartStep[];
  /** How many counted steps are done. */
  done: number;
  /** How many steps count. */
  total: number;
  /** What the first step says once done: where the person is, or what they created. */
  workspaceTitle: string;
  /** The workspace the person owns, which Invite your team is about. */
  ownedWorkspaceId: string | null;
  /** Why creating a workspace is refused now, else `null`. */
  creationBlocked: string | null;
  /** Whether any connected agent has been seen. */
  agentConnected: boolean;
}

/** One counted step. */
export interface StartStep {
  id: "workspace" | "invite" | "hello";
  done: boolean;
}

/** Whether a message of `userId` is in any timeline this session has loaded. */
function hasLoadedMessageBy(
  entries: [unknown, InfiniteData<MessagesPage> | undefined][],
  userId: string | undefined,
): boolean {
  if (!userId) return false;
  return entries.some(([, data]) =>
    (data?.pages ?? []).some((page) => page.items.some((m) => m.authorId === userId)),
  );
}

/** Reads the signals that tick the counted steps off, each from data the app already holds. */
function useStartProgress(): StartProgress {
  const userId = useAuthStore((s) => s.session?.userId);
  const servers = useMyServers();
  // Direct spaces are not workspaces; subscribing keeps the filter current as spaces load.
  useRelayStore((s) => s.info?.directSpaceId);
  useRelayStore((s) => s.spaces);
  const workspaces = (servers.data ?? []).filter((server) => !isDirectSpace(server.id));
  const owned = workspaces.filter((server) => server.owner?.id === userId);
  const ownedWorkspaceId = owned[0]?.id ?? null;
  const owner = ownedWorkspaceId !== null;
  const joined = workspaces.find((server) => server.owner?.id !== userId);
  const workspaceTitle = joined
    ? `You're in ${joined.name}`
    : owner
      ? `You created ${owned[0]!.name}`
      : "Your workspace";
  const { invited, pending: invitePending } = useInviteSignals(ownedWorkspaceId, owner);
  const qc = useQueryClient();
  const savedLayout = useHomeLayoutStore((s) => s.copy !== null);
  const { blocked } = useWorkspaceCreationLimit();
  const agentConnected = useConnectedAgentsStore((s) =>
    s.agents.some((agent) => agent.lastSeenAt !== undefined),
  );

  const steps: StartStep[] = [{ id: "workspace", done: workspaces.length > 0 }];
  if (owner) steps.push({ id: "invite", done: invited });
  const hello =
    hasSaidHello(userId) ||
    savedLayout ||
    hasLoadedMessageBy(
      qc.getQueriesData<InfiniteData<MessagesPage>>({ queryKey: ["messages"] }),
      userId,
    );
  steps.push({ id: "hello", done: hello });
  const loading = servers.isPending || invitePending;
  return {
    loading,
    steps,
    workspaceTitle,
    done: steps.filter((step) => step.done).length,
    total: steps.length,
    ownedWorkspaceId,
    creationBlocked: blocked,
    agentConnected,
  };
}

/**
 * The rows under More to try, in order.
 *
 * @param canManageBots - Whether the person is an Owner or Moderator who is offered Bots.
 * @param desktop - Whether this is the desktop app, which has the Assistant.
 * @param projects - Whether this app offers Projects.
 * @param searchKeystroke - The keystroke bound to search, shown on the search row.
 */
function tryRows(
  canManageBots: boolean,
  desktop: boolean,
  projects: boolean,
  searchKeystroke: string,
): TryRow[] {
  const rows: TryRow[] = [
    {
      id: "search",
      title: "Search and run anything",
      hint: "One box for messages, channels and commands",
      keystroke: searchKeystroke,
      commandId: OPEN_SEARCH_COMMAND_ID,
    },
    {
      id: "unreads",
      title: "Catch up on Unreads",
      hint: "Everything you haven't read, across workspaces",
      commandId: OPEN_UNREADS_COMMAND_ID,
    },
    ...(projects
      ? [
          {
            id: "projects",
            title: "Keep a piece of work together",
            hint: "A project gathers its channels and links, with what's new in them",
            commandId: OPEN_PROJECTS,
          },
        ]
      : []),
    {
      id: "plugins",
      title: "Add a tool beside the conversation",
      hint: "Plugins show panels next to your chat",
      commandId: DISCOVER_PLUGINS_COMMAND_ID,
    },
  ];
  if (canManageBots) {
    rows.push({
      id: "webhooks",
      title: "Bring alerts into a channel",
      hint: "GitHub, Grafana or any service can post through a webhook",
      commandId: settingsTabCommandId("bots"),
    });
  }
  if (desktop) {
    rows.push({
      id: "assistant",
      title: "Ask the assistant",
      hint: "An AI panel with your own provider key",
      commandId: settingsTabCommandId("agent"),
    });
  }
  rows.push({
    id: "home",
    title: "Make Home yours",
    hint: "Add, move and remove these boxes",
    commandId: EDIT_HOME_COMMAND_ID,
  });
  return rows;
}

const ROW_CLASS = "flex items-start gap-2 rounded-lg px-2 py-1.5";
const HINT_CLASS = "block text-[13px] text-rim-text-muted";

/** A step's action: the shared secondary button. */
function ActionButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="secondary" size="sm" className="shrink-0" onClick={onClick}>
      {children}
    </Button>
  );
}

/** The tick or empty circle in front of a step. */
function Check({ done }: { done: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={
        done
          ? "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-rim-accent text-[10px] text-rim-void"
          : "mt-0.5 h-4 w-4 shrink-0 rounded-full border border-rim-text-faint"
      }
    >
      {done ? "✓" : null}
    </span>
  );
}

/** One counted step: its state, its title, a muted line and the action that does it. */
function StepRow({
  done,
  title,
  hint,
  action,
}: {
  done: boolean;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <li className={ROW_CLASS} data-done={done ? "true" : "false"}>
      <Check done={done} />
      <div className="min-w-0 flex-1">
        <span className="block text-sm text-rim-text">
          <span className="sr-only">{done ? "Done: " : "To do: "}</span>
          <span title={title} className="block truncate">
            {title}
          </span>
        </span>
        {hint && <span className={HINT_CLASS}>{hint}</span>}
      </div>
      {!done && action}
    </li>
  );
}

/**
 * The agent panel under the steps, which is not counted: "Optional" while a step is left, "Next"
 * once they are done. The desktop app offers to connect an agent, or to finish the setup of one
 * that hasn't reached RIM yet, then to start a session with one RIM can start, or says to ask the
 * agent the person runs; the web app, where no agent can connect, points to the desktop app once
 * the steps are done.
 */
function AgentPanel({
  desktop,
  connected,
  stepsDone,
}: {
  desktop: boolean;
  connected: boolean;
  stepsDone: boolean;
}) {
  const canStart = useAgentProgramsStore((s) => s.profiles.length > 0);
  const unfinished = useConnectedAgentsStore((s) =>
    s.agents.find((agent) => agent.projectId === null && agent.setupPending === true),
  );
  if (!desktop && !stepsDone) return null;
  const label = stepsDone ? "Next" : "Optional";
  let title = "Give your coding agent your team's context";
  let hint: string | null = "Connect Claude Code or another agent, then ask it about a channel";
  let action: ReactNode = (
    <ActionButton onClick={() => void runCommandFromClick(CONNECT_AGENT_COMMAND_ID)}>
      Add an agent
    </ActionButton>
  );
  if (!desktop) {
    hint = "Claude Code, Codex and other agents connect to RIM in the desktop app";
    action = (
      <ExternalLink
        href={DESKTOP_APP_URL}
        className="shrink-0 rounded-lg border border-rim-line-strong bg-rim-void px-2 py-1 text-xs font-medium text-rim-text-muted transition hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rim-accent"
      >
        Get the desktop app
      </ExternalLink>
    );
  } else if (connected && stepsDone && !canStart) {
    title = "Ask your agent about a channel";
    hint = "You run it yourself, so ask it where you use it, such as what a channel decided";
    action = null;
  } else if (connected && stepsDone) {
    title = "Give your agent a first task";
    hint = "Start a session in a folder, or choose Ask an agent in a channel";
    action = (
      <ActionButton onClick={() => void runCommandFromClick(START_SESSION_COMMAND_ID)}>
        Start a session
      </ActionButton>
    );
  } else if (connected) {
    title = "Your agent is connected";
    hint = null;
    action = null;
  } else if (unfinished) {
    title = `Finish connecting ${showInvisibleCharacters(unfinished.name)}`;
    hint = "It hasn't reached RIM yet. Finish its setup, then ask it about a channel";
    action = (
      <ActionButton
        onClick={() => {
          useAgentsSettingsRequestStore
            .getState()
            .open({ kind: "finishSetup", agentId: unfinished.id });
          useShellStore.getState().setMainSurface({ kind: "settings", tab: "agents" });
        }}
      >
        Finish setup
      </ActionButton>
    );
  }
  return (
    <div
      role="group"
      aria-label={label}
      className="rounded-lg border border-dashed border-rim-line px-3 py-2"
    >
      <p className="text-[13px] text-rim-text-muted">{label}</p>
      <div className="mt-1 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <span className="block text-sm text-rim-text">{title}</span>
          {hint && <span className={HINT_CLASS}>{hint}</span>}
        </div>
        {action}
      </div>
    </div>
  );
}

/**
 * Three first steps that tick themselves off, an agent panel outside the count, and a folded list
 * of more things to try. "I'm done with this" takes the box off Home.
 *
 * @param onDone - Removes the box from the layout; without it the footer is left out.
 */
export function GettingStartedBody({ onDone }: { onDone?: () => void }) {
  const workspaceId = useWorkspaceStore((s) => s.workspaceId);
  const canManageBots = useCanManageBots(workspaceId);
  const searchKeystroke = useKeybindLabel(OPEN_SEARCH_COMMAND_ID) ?? DEFAULT_SEARCH_KEYSTROKE;
  const channels = useChannels(workspaceId ?? undefined);
  const firstChannel = channels.data?.items.find((c) => !c.archivedAt);
  const progress = useStartProgress();
  const desktop = agentAvailable();
  const byId = new Map(progress.steps.map((step) => [step.id, step.done]));
  const workspaceDone = byId.get("workspace") === true;

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-rim-text-muted">
        {progress.done} of {progress.total} done
      </p>
      <ul className="space-y-1" aria-label="Getting started">
        <StepRow
          done={workspaceDone}
          title={workspaceDone ? progress.workspaceTitle : "Your workspace"}
          hint={
            workspaceDone
              ? undefined
              : (progress.creationBlocked ?? "Create one for your team, or join with an invite")
          }
          action={
            progress.creationBlocked ? undefined : (
              <ActionButton onClick={() => void runCommandFromClick(ADD_WORKSPACE_COMMAND_ID)}>
                Create a workspace
              </ActionButton>
            )
          }
        />
        {progress.ownedWorkspaceId !== null && (
          <StepRow
            done={byId.get("invite") === true}
            title="Invite your team"
            hint="Send an invite or share a join link"
            action={
              <ActionButton
                onClick={() =>
                  void runCommandFromClick(INVITE_COMMAND_ID, {
                    server_id: progress.ownedWorkspaceId,
                  })
                }
              >
                Invite people
              </ActionButton>
            }
          />
        )}
        <StepRow
          done={byId.get("hello") === true}
          title="Say hello"
          hint="Post a message in any channel."
          action={
            workspaceId && firstChannel ? (
              <ActionButton onClick={() => void openFirstChannel(workspaceId, { force: true })}>
                Open #{firstChannel.title}
              </ActionButton>
            ) : undefined
          }
        />
      </ul>
      <AgentPanel
        desktop={desktop}
        connected={progress.agentConnected}
        stepsDone={!progress.loading && progress.done === progress.total}
      />
      <details className="group">
        <summary className="cursor-pointer text-[13px] text-rim-text-muted transition hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent">
          More to try
        </summary>
        <ul className="mt-1 space-y-1" aria-label="More to try">
          {tryRows(canManageBots, desktop, commandOfferedHere(OPEN_PROJECTS), searchKeystroke).map(
            (row) => (
              <li key={row.id}>
                <button
                  type="button"
                  onClick={() => void runCommandFromClick(row.commandId)}
                  className="flex w-full flex-col rounded-lg px-2 py-1.5 text-left transition hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
                >
                  <span className="text-sm text-rim-text">{row.title}</span>
                  <span className="text-[13px] text-rim-text-muted">
                    {row.hint}
                    {row.keystroke && (
                      <span className="max-[399px]:hidden"> ({keystrokeLabel(row.keystroke)})</span>
                    )}
                  </span>
                </button>
              </li>
            ),
          )}
        </ul>
      </details>
      {onDone && (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            onDone();
            toast.info("Getting started is hidden. Edit Home brings it back.");
            document.querySelector<HTMLElement>(HOME_HEADING_SELECTOR)?.focus();
          }}
        >
          I&apos;m done with this
        </Button>
      )}
    </div>
  );
}

/**
 * Shows `children`, the box's frame, while Getting started has something left to do. An account
 * new on this device keeps the box after its last step, so what comes next is not missed, until
 * the person takes it off Home.
 *
 * @param removable - Whether the person can take the box off Home here; a box that could not be
 *   removed leaves with its last step.
 */
export function GettingStartedGate({
  removable,
  children,
}: {
  removable: boolean;
  children: ReactNode;
}) {
  const userId = useAuthStore((s) => s.session?.userId);
  const progress = useStartProgress();
  if (progress.loading) return null;
  if (progress.done === progress.total && !(removable && isNewHere(userId))) return null;
  return <>{children}</>;
}
