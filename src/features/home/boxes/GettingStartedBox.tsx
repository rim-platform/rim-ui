import type { ReactNode } from "react";

import { agentAvailable, commandOfferedHere } from "../../agent/agentAvailability";
import { useConnectedAgentsStore } from "../../agents/state/useConnectedAgentsStore";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { useCanManageBots } from "../../bots/availability";
import { useKeybindLabel } from "../../commands/hooks/useKeybindLabel";
import { OPEN_PROJECTS } from "../../commands/runtime/appCommands/projectCommandIds";
import { runCommandFromClick } from "../../commands/runtime/runFromClick";
import { useWorkspaceInvites } from "../../settings/api/useWorkspaceInvites";
import { settingsTabCommandId } from "../../settings/settingsTabs";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import { usePublicJoinLink } from "../../workspaces/api/publicJoinLink";
import { useMyServers } from "../../workspaces/api/useMyServers";
import { useServerMembers } from "../../workspaces/api/useServerMembers";
import { useWorkspaceCreationLimit } from "../../workspaces/hooks/useWorkspaceCreationLimit";
import { isDirectSpace, useRelayStore } from "../../relay/state/useRelayStore";
import { EDIT_HOME_COMMAND_ID } from "../editHome";
import { hasSaidHello } from "../saidHello";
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
  const invites = useWorkspaceInvites(ownedWorkspaceId, owner);
  const link = usePublicJoinLink(ownedWorkspaceId, owner);
  const members = useServerMembers(ownedWorkspaceId ?? undefined);
  const { blocked } = useWorkspaceCreationLimit();
  const agentConnected = useConnectedAgentsStore((s) =>
    s.agents.some((agent) => agent.lastSeenAt !== undefined),
  );

  const invited =
    (invites.data?.pages ?? []).some((page) => page.items.length > 0) ||
    link.data?.enabled === true ||
    (members.data?.length ?? 0) > 1;
  const steps: StartStep[] = [{ id: "workspace", done: workspaces.length > 0 }];
  if (owner) steps.push({ id: "invite", done: invited });
  steps.push({ id: "hello", done: hasSaidHello(userId) });
  const loading = servers.isPending || (owner && (invites.isPending || members.isPending));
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
      commandId: settingsTabCommandId("plugins"),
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
const ACTION_CLASS =
  "shrink-0 rounded border border-rim-line px-2 py-0.5 text-xs text-rim-text transition hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent";

/** The tick or empty circle in front of a step. */
function Check({ done }: { done: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={
        done
          ? "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-rim-accent text-[10px] text-white"
          : "mt-0.5 h-4 w-4 shrink-0 rounded-full border border-rim-line"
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
        <span className="block text-sm text-rim-text">{title}</span>
        {hint && <span className="block text-xs text-rim-text-muted">{hint}</span>}
      </div>
      {!done && action}
    </li>
  );
}

/**
 * Three first steps that tick themselves off, an optional agent panel outside the count, and a
 * folded list of more things to try. "I'm done with this" takes the box off Home.
 *
 * @param onDone - Removes the box from the layout; without it the footer is left out.
 */
export function GettingStartedBody({ onDone }: { onDone?: () => void }) {
  const workspaceId = useWorkspaceStore((s) => s.workspaceId);
  const canManageBots = useCanManageBots(workspaceId);
  const searchKeystroke = useKeybindLabel(OPEN_SEARCH_COMMAND_ID) ?? DEFAULT_SEARCH_KEYSTROKE;
  const progress = useStartProgress();
  const desktop = agentAvailable();
  const byId = new Map(progress.steps.map((step) => [step.id, step.done]));
  const workspaceDone = byId.get("workspace") === true;

  return (
    <div className="space-y-3">
      <p className="text-xs text-rim-text-muted">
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
              <button
                type="button"
                className={ACTION_CLASS}
                onClick={() => void runCommandFromClick(ADD_WORKSPACE_COMMAND_ID)}
              >
                Create a workspace
              </button>
            )
          }
        />
        {progress.ownedWorkspaceId !== null && (
          <StepRow
            done={byId.get("invite") === true}
            title="Invite your team"
            hint="Send an invite or share a join link"
            action={
              <button
                type="button"
                className={ACTION_CLASS}
                onClick={() =>
                  void runCommandFromClick(INVITE_COMMAND_ID, {
                    server_id: progress.ownedWorkspaceId,
                  })
                }
              >
                Invite people
              </button>
            }
          />
        )}
        <StepRow
          done={byId.get("hello") === true}
          title="Say hello"
          hint="Post a message in any channel."
        />
      </ul>
      {desktop && (
        <div
          role="group"
          aria-label="Optional"
          className="rounded-lg border border-dashed border-rim-line px-3 py-2"
        >
          <p className="text-xs text-rim-text-muted">Optional</p>
          <div className="mt-1 flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <span className="block text-sm text-rim-text">
                {progress.agentConnected
                  ? "Your agent is connected"
                  : "Give your coding agent your team's context"}
              </span>
              {!progress.agentConnected && (
                <span className="block text-xs text-rim-text-muted">
                  Connect Claude Code or another agent, then ask it about a channel
                </span>
              )}
            </div>
            {!progress.agentConnected && (
              <button
                type="button"
                className={ACTION_CLASS}
                onClick={() => void runCommandFromClick(CONNECT_AGENT_COMMAND_ID)}
              >
                Set up an agent
              </button>
            )}
          </div>
        </div>
      )}
      <details className="group">
        <summary className="cursor-pointer text-xs text-rim-text-muted transition hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent">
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
                  <span className="text-xs text-rim-text-muted">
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
        <button
          type="button"
          onClick={onDone}
          title="Hidden. Edit Home brings it back."
          className="rounded border border-rim-line px-2 py-0.5 text-xs text-rim-text-muted transition hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
        >
          I&apos;m done with this
        </button>
      )}
    </div>
  );
}

/**
 * Shows `children`, the box's frame, only while Getting started has something left to do: once
 * every counted step is done the box is not on Home at all.
 */
export function GettingStartedGate({ children }: { children: ReactNode }) {
  const progress = useStartProgress();
  if (progress.loading || progress.done === progress.total) return null;
  return <>{children}</>;
}
