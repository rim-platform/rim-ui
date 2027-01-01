import { queryKeys } from "../../../../core/query/keys";
import { queryClient } from "../../../../core/query/queryClient";
import { detectPlatform } from "../../../../core/runtime/runtime";
import { useShellStore } from "../../../../shell/state/useShellStore";
import { toast } from "../../../../shared/toast";
import { activeAppWindow, activeWindowId, appWindows } from "../../../../shared/utils/appWindows";
import { AGENT_DESKTOP_ONLY_MESSAGE } from "../../../agent/agentAvailability";
import {
  useConfirmationModalStore,
  type ConfirmationRequest,
} from "../../../agent/state/confirmationModalStore";
import { useAgentApprovalWarningStore } from "../../../agents/state/useAgentApprovalWarningStore";
import { useAgentProgramsStore } from "../../../agents/state/useAgentProgramsStore";
import { useAgentRecordStore } from "../../../agents/state/useAgentRecordStore";
import { useAgentSessionsMenuStore } from "../../../agents/state/useAgentSessionsMenuStore";
import { currentSwitchTarget, goToSwitchTarget } from "../../../agents/runtime/sessionSwitch";
import { useNotificationsPanelStore } from "../../../notifications/state/useNotificationsPanelStore";
import { useSearchOverlayStore } from "../../../messages/state/useSearchOverlayStore";
import { focusPageSoon } from "../../../../shell/navigation/focusPage";
import { activeSessionKey } from "../../../agents/runtime/activeSession";
import { focusSessionWindow, sessionWindowOf } from "../../../agents/runtime/sessionWindow";
import { shownHasBackground, shownRunningTurn } from "../../../agents/runtime/sessionTurn";
import {
  useAgentsSettingsRequestStore,
  type AgentsSettingsRequest,
} from "../../../agents/state/useAgentsSettingsRequestStore";
import { DESKTOP_ONLY_MESSAGE } from "../../../agents/acp/agentRunner";
import {
  agentSessionOf,
  isLiveStatus,
  keepSessionPage,
  projectOfSession,
  requestRenameAgentSession,
  requestStopAgentSession,
  teamOfSession,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../../../agents/state/useAgentSessionsStore";
import { askAgent } from "../../../agents/state/useAskAgentStore";
import { useSessionPageStore } from "../../../agents/state/useSessionPageStore";
import { CLOUD_DESKTOP_ONLY } from "../../../agents/cloud/cloudAgentsIpc";
import { openSendToCloud } from "../../../agents/cloud/useSendToCloudStore";
import { useConnectedAgentsStore } from "../../../agents/state/useConnectedAgentsStore";
import { cannotAskAbout, type AskSubject } from "../../../agents/runtime/askContext";
import { knownConversation } from "../../../conversations/api/useConversation";
import { isDirectSpace } from "../../../relay/state/useRelayStore";
import type { Server } from "../../../workspaces/api/useMyServers";
import { useStartAgentSessionStore } from "../../../agents/state/useStartAgentSessionStore";
import { usePendingPairingStore } from "../../../agents/state/usePendingPairingStore";
import { useCommandStore, type TargetPickerKind } from "../../state/useCommandStore";
import type { CommandDefinition } from "../../types";
import type { LocalHandler } from "../commandDispatcher";
import { currentCommandContext } from "../commandContext";
import {
  AGENT_ANSWER_COMMAND_IDS,
  ASK_AGENT_ABOUT_CONVERSATION,
  ASK_AGENT_ABOUT_MESSAGE,
  APPROVE_AGENT_PAIRING,
  APPROVE_AGENT_REQUEST,
  BRIEF_PROJECT,
  CANCEL_AGENT_TURN,
  CONNECT_AGENT,
  NEW_CLOUD_TASK,
  OPEN_AGENT_SESSIONS,
  OPEN_AGENT_SESSIONS_MENU,
  REFUSE_AGENT_PAIRING,
  REFUSE_AGENT_REQUEST,
  SEND_CONVERSATION_TO_CLOUD,
  SEND_MESSAGE_TO_CLOUD,
  START_AGENT_SESSION,
  START_LEAD_SESSION,
  RENAME_AGENT_SESSION,
  STOP_AGENT_SESSION,
  STOP_BACKGROUND_COMMAND,
  STOP_TEAM,
  TOGGLE_AGENT_SESSION,
  TOGGLE_BACKGROUND,
  WRAP_UP_PROJECT,
} from "./agentCommandIds";
import { useConversationActionConfirmStore } from "../../../conversations/state/useConversationActionConfirmStore";
import { runningTeamIds, stopTeam } from "../../../projects/runtime/agentTeam";
import { fillBriefPrompt } from "../../../projects/runtime/briefMe";
import { WRAP_UP_PROMPT } from "../../../projects/state/handoffNote";
import type { AgentTeam } from "../../../projects/state/projectTeam";
import { useProjectsStore, type Project } from "../../../projects/state/useProjectsStore";
import { localCommand } from "./localCommand";
import { OPEN_A_CONVERSATION, SELECT_A_MESSAGE, selectedMessageOf } from "./messageContext";

const NO_REQUEST = "No agent is waiting for an answer";
const NO_PAIRING = "No agent is waiting to connect";
/** What connecting an agent says in an app without agents. */
export const CONNECT_DESKTOP_ONLY_MESSAGE = "Connecting agents needs the desktop app";

/** What stopping a session says when none is open. */
export const NO_SESSION_OPEN = "No agent session is open";

/** What cancelling a turn says when the open session has none running. */
export const NO_TURN_RUNNING = "The agent isn't working on anything.";

/** What the commands about background work say when the open session has none. */
export const NOTHING_IN_BACKGROUND = "Nothing runs in the background.";

/** What Wrap up says off a running session in a project. */
export const NO_PROJECT_SESSION_OPEN = "Open a session in a project to wrap it up";

/** What the agent team commands say off a project's page or one of its team sessions. */
export const OPEN_A_PROJECT_FIRST = "Open a project first.";

/** What stopping a team says on a project's page where several teams run. */
export const SEVERAL_TEAMS_RUNNING = "Several teams are running. Stop one from the project page.";

/** What stopping a team says where none runs. */
export const NO_TEAM_RUNNING = "No agent team is running here.";

/** The project with `id`, when it is still there. */
function projectWithId(id: string | null): Project | undefined {
  return id === null
    ? undefined
    : useProjectsStore.getState().projects.find((project) => project.id === id);
}

/** The project whose page is open in the window used last, if one is. */
function openProject(): Project | undefined {
  if (activeWindowId() !== null) return undefined;
  const surface = useShellStore.getState().mainSurface;
  return surface.kind === "project" ? projectWithId(surface.id) : undefined;
}

/**
 * Brings the window of the session with `key` forward when a command that shows something there
 * ran in another one.
 */
function showWhereAsked(key: string): void {
  if (sessionWindowOf(key) !== activeWindowId()) focusSessionWindow(key);
}

/**
 * The key of the session that is open, when its agent runs anything in the background; otherwise
 * `null`, after saying why.
 */
function sessionWithBackground(): string | null {
  if (!canStartAgents()) return null;
  const key = activeSessionKey();
  const session = key === null ? undefined : agentSessionOf(key);
  if (key === null || !session || !isLiveStatus(session.status)) {
    toast.info(NO_SESSION_OPEN);
    return null;
  }
  if (shownHasBackground()) return key;
  toast.info(NOTHING_IN_BACKGROUND);
  return null;
}

/** Gives focus to the page in the window used last, to its session's prompt field if it has one. */
function focusActivePage(): void {
  const { id, win } = activeAppWindow();
  if (id === null) focusPageSoon();
  else win.document.querySelector<HTMLElement>("[data-session-composer]:enabled")?.focus();
}

/** What Start a team lead says when no project has agent teams. */
export const NO_PROJECT_WITH_TEAMS =
  "No project has agent teams yet. Add a team in a project's settings.";

/** The agent teams of `project`, none when its teams are off. */
function teamsOf(project: Project): readonly AgentTeam[] {
  return project.local.teams.on ? project.local.teams.teams : [];
}

/** The id of the first team of `project`, or `null` when it has none. */
function firstTeam(project: Project): string | null {
  return teamsOf(project)[0]?.id ?? null;
}

/**
 * Asks the person to stop the team `teamId` of `project`, and stops its leads and workers when
 * they confirm.
 */
async function confirmStopTeam(project: Project, teamId: string): Promise<void> {
  const name = project.local.teams.teams.find((team) => team.id === teamId)?.name;
  const confirmed = await useConversationActionConfirmStore.getState().ask({
    title: name !== undefined ? `Stop the ${name} team?` : "Stop this agent team?",
    description: "Its leads and workers stop. Their folders and branches stay.",
    confirmLabel: "Stop team",
  });
  if (confirmed) await stopTeam(project.id, teamId);
}

/**
 * Opens the start dialog; on a project's page it opens for that project, with its program and
 * folder.
 */
function showStartDialog(): void {
  const project = openProject();
  if (project) {
    useStartAgentSessionStore.getState().showFor({
      projectId: project.id,
      profileId: project.local.profileId,
      folder: project.local.folder,
    });
  } else {
    useStartAgentSessionStore.getState().show();
  }
}

/** Closes the command palette and the search, which would cover what the command shows. */
function closeSearchBoxes(): void {
  useCommandStore.getState().closeCommandPalette();
  useSearchOverlayStore.getState().close();
}

/** Whether this app can start agents; when it can't, says so. */
function canStartAgents(): boolean {
  if (detectPlatform() === "desktop") return true;
  toast.info(DESKTOP_ONLY_MESSAGE);
  return false;
}

/** The agent request open in the confirmation dialog, if one is: never the person's own command. */
function openAgentRequest(): ConfirmationRequest | null {
  const { request } = useConfirmationModalStore.getState();
  return request && request.initiator !== "user" ? request : null;
}

/** Whether this app has agents; when it does not, says so. */
function onDesktop(): boolean {
  if (detectPlatform() === "desktop") return true;
  toast.info(AGENT_DESKTOP_ONLY_MESSAGE);
  return false;
}

/**
 * Whether a keybind to `commandId` runs while a host dialog is open: one of the commands that
 * answer an agent, while an agent's request or connection is waiting and no approval warning is
 * open yet. Every other keybind waits for the dialog to close.
 */
export function keybindAnswersWaitingAgent(commandId: string): boolean {
  if (!AGENT_ANSWER_COMMAND_IDS.includes(commandId)) return false;
  if (useAgentApprovalWarningStore.getState().warning !== null) return false;
  return openAgentRequest() !== null || usePendingPairingStore.getState().pending !== null;
}

/** Opens Settings > Agents on what `request` asks for. */
function openInAgentsSettings(request: AgentsSettingsRequest): void {
  useAgentsSettingsRequestStore.getState().open(request);
  useShellStore.getState().setMainSurface({ kind: "settings", tab: "agents" });
}

/** The `agent_id` (or `agentId`) argument, when one is given. */
function agentIdArg(args: Record<string, unknown> | undefined): string | undefined {
  const picked = args?.agentId ?? args?.agent_id;
  return typeof picked === "string" && picked !== "" ? picked : undefined;
}

/** Whether `agentId` names a connected agent; when it does not, says so. */
function stillConnected(agentId: string | undefined): agentId is string {
  const known = useConnectedAgentsStore.getState().agents.some((agent) => agent.id === agentId);
  if (!agentId || !known) toast.info("That agent is no longer connected");
  return Boolean(agentId) && known;
}

/** A command that opens one connected agent's dialog in Settings > Agents, picked in the palette. */
function forPickedAgent(kind: "disconnect" | "chooseReads" | "choosePlugins"): LocalHandler {
  return (args) => {
    if (!onDesktop()) return;
    const agentId = agentIdArg(args);
    if (!stillConnected(agentId)) return;
    if (kind === "chooseReads" && readsForProject(agentId)) {
      toast.info(PROJECT_READS);
      return;
    }
    openInAgentsSettings({ kind, agentId });
  };
}

/** What choosing reads says for an agent that reads what its project allows. */
export const PROJECT_READS =
  "This agent reads what its project allows. Change that in the project's settings";

/** Whether the connected agent `agentId` is a project's identity. */
function readsForProject(agentId: string | undefined): boolean {
  const agent = useConnectedAgentsStore.getState().agents.find((item) => item.id === agentId);
  return typeof agent?.projectId === "string";
}

/**
 * A command that opens what every agent did in Settings > Agents, or only what the connected
 * agent its `agent_id` argument names did.
 */
function forEveryOrOneAgent(every: AgentsSettingsRequest, one: "runs" | "record"): LocalHandler {
  return (args) => {
    if (!onDesktop()) return;
    const agentId = agentIdArg(args);
    if (agentId === undefined) openInAgentsSettings(every);
    else if (stillConnected(agentId)) openInAgentsSettings({ kind: one, agentId });
  };
}

/**
 * What an "Ask agent…" command asks about: the conversation of its context, with the selected
 * message when `withMessage`. `null`, after saying why, when there is none or it is not a channel
 * a grant could cover.
 */
function askSubjectOf(
  commandContext: Record<string, unknown> | undefined,
  withMessage: boolean,
): AskSubject | null {
  const ctx = commandContext ?? currentCommandContext();
  const workspaceId = typeof ctx.workspaceId === "string" ? ctx.workspaceId : undefined;
  const conversationId = typeof ctx.conversationId === "string" ? ctx.conversationId : undefined;
  const messageId = withMessage ? (selectedMessageOf(ctx) ?? null) : null;
  const conversation = knownConversation(queryClient, workspaceId, conversationId);
  if (!workspaceId || !conversationId || !conversation) {
    toast.info(OPEN_A_CONVERSATION);
    return null;
  }
  if (withMessage && messageId === null) {
    toast.info(SELECT_A_MESSAGE);
    return null;
  }
  const refusal = cannotAskAbout(conversation, isDirectSpace(workspaceId));
  if (refusal !== null) {
    toast.info(refusal);
    return null;
  }
  const workspaceName = queryClient
    .getQueryData<Server[]>(queryKeys.myServers())
    ?.find((server) => server.id === workspaceId)?.name;
  return {
    workspaceId,
    conversationId,
    messageId,
    channelName: conversation.title ?? "channel",
    workspaceName: workspaceName ?? "this workspace",
  };
}

/** A command that asks a chosen agent session about a channel, or a message in it. */
function askAbout(withMessage: boolean): LocalHandler {
  return (_args, commandContext) => {
    if (!canStartAgents()) return;
    const subject = askSubjectOf(commandContext, withMessage);
    if (subject) askAgent(subject);
  };
}

/**
 * A command that opens "Send to a cloud agent" for the open channel, or a message in it, in the
 * desktop app; the same channels as "Ask agent…", with the same reasons for any other.
 */
function sendToCloud(withMessage: boolean): LocalHandler {
  return (_args, commandContext) => {
    if (detectPlatform() !== "desktop") {
      toast.info(CLOUD_DESKTOP_ONLY);
      return;
    }
    const subject = askSubjectOf(commandContext, withMessage);
    if (subject) openSendToCloud(subject);
  };
}

export const AGENT_COMMANDS: CommandDefinition[] = [
  localCommand(
    APPROVE_AGENT_REQUEST,
    "Agents",
    "Approve the agent's request…",
    "Approve what the waiting agent asked for, after a warning",
  ),
  localCommand(
    REFUSE_AGENT_REQUEST,
    "Agents",
    "Refuse the agent's request",
    "Turn down what the waiting agent asked for",
  ),
  localCommand(
    APPROVE_AGENT_PAIRING,
    "Agents",
    "Connect the waiting agent…",
    "Connect the program asking to, after a warning",
  ),
  localCommand(
    REFUSE_AGENT_PAIRING,
    "Agents",
    "Don't connect the waiting agent",
    "Turn down the program asking to connect",
  ),
  localCommand(
    "agents.disconnect",
    "Agents",
    "Disconnect agent…",
    "Choose a connected agent and disconnect it",
  ),
  localCommand(
    "agents.choose_reads",
    "Agents",
    "Choose what an agent can read…",
    "Choose the workspaces and channels a connected agent can read",
  ),
  localCommand(
    "agents.choose_plugin_commands",
    "Agents",
    "Choose an agent's commands…",
    "Choose the RIM and plugin commands a connected agent can ask to run",
  ),
  localCommand("agents.open_runs", "Agents", "Open agent runs", "See every run of your agents"),
  localCommand(
    "agents.open_record",
    "Agents",
    "What agents were given",
    "See what RIM handed to agents and what they asked to do",
  ),
  localCommand(
    "agents.clear_record",
    "Agents",
    "Clear the agents record…",
    "Clear the record of what agents were given, after a confirmation",
  ),
  localCommand(
    CONNECT_AGENT,
    "Agents",
    "Add an agent…",
    "Connect a program on this computer and get its token and setup, shown once",
  ),
  localCommand(
    OPEN_AGENT_SESSIONS,
    "Agents",
    "Open agent sessions",
    "See the agent sessions running on this computer and the recent ones",
  ),
  localCommand(
    TOGGLE_AGENT_SESSION,
    "Agents",
    "Switch between chat and agent session",
    "Go to the last agent session, or back to where you were",
  ),
  localCommand(
    OPEN_AGENT_SESSIONS_MENU,
    "Agents",
    "Open the agent sessions menu",
    "List your agent sessions under the top bar",
  ),
  localCommand(
    START_AGENT_SESSION,
    "Agents",
    "Start agent session…",
    "Pick an agent program and a folder, and start a session",
  ),
  localCommand(
    STOP_AGENT_SESSION,
    "Agents",
    "Stop agent session",
    "End the agent program of the session that is open",
  ),
  localCommand(
    CANCEL_AGENT_TURN,
    "Agents",
    "Cancel the agent's turn",
    "Stop what the open session's agent is doing and keep the session",
  ),
  localCommand(
    TOGGLE_BACKGROUND,
    "Agents",
    "Show or hide background commands",
    "The list of what the open session's agent runs in the background",
  ),
  localCommand(
    STOP_BACKGROUND_COMMAND,
    "Agents",
    "Stop background command…",
    "Go to the open session's background commands to stop one",
  ),
  localCommand(
    RENAME_AGENT_SESSION,
    "Agents",
    "Rename agent session…",
    "Give the session that is open a name of your own",
  ),
  localCommand(
    WRAP_UP_PROJECT,
    "Agents",
    "Wrap up this session…",
    "Fill in the request for a handoff note in this project session",
  ),
  localCommand(
    START_LEAD_SESSION,
    "Agents",
    "Start a team lead…",
    "Open the start dialog to start a lead of one of a project's agent teams",
  ),
  localCommand(
    STOP_TEAM,
    "Agents",
    "Stop an agent team…",
    "Stop the leads and workers of the agent team running here, after a confirmation",
  ),
  localCommand(
    BRIEF_PROJECT,
    "Agents",
    "Brief me on this project…",
    "Fill in the brief prompt in a new project session",
  ),
  localCommand(
    ASK_AGENT_ABOUT_MESSAGE,
    "Agents",
    "Ask agent about message…",
    "Choose an agent session and write a question about the selected message",
  ),
  localCommand(
    ASK_AGENT_ABOUT_CONVERSATION,
    "Agents",
    "Ask agent about conversation…",
    "Choose an agent session and write a question about the open channel",
  ),
  localCommand(
    SEND_MESSAGE_TO_CLOUD,
    "Agents",
    "Send message to a cloud agent…",
    "Hand the selected message to GitHub Copilot or a Claude Code routine",
  ),
  localCommand(
    SEND_CONVERSATION_TO_CLOUD,
    "Agents",
    "Send channel to a cloud agent…",
    "Hand the latest messages of this channel to a cloud agent",
  ),
  localCommand(NEW_CLOUD_TASK, "Agents", "New cloud agent task…", "Hand a task to a cloud agent"),
];

export const AGENT_HANDLERS: Record<string, LocalHandler> = {
  // Only opens the warning: approving is its Approve button, never this command.
  [APPROVE_AGENT_REQUEST]: () => {
    if (!onDesktop()) return;
    if (useAgentApprovalWarningStore.getState().warning !== null) return;
    const request = openAgentRequest();
    if (!request) {
      toast.info(NO_REQUEST);
      return;
    }
    useAgentApprovalWarningStore.getState().show({ kind: "request", token: request.token });
  },
  [REFUSE_AGENT_REQUEST]: () => {
    if (!onDesktop()) return;
    if (!openAgentRequest()) {
      toast.info(NO_REQUEST);
      return;
    }
    useAgentApprovalWarningStore.getState().close();
    useConfirmationModalStore.getState().reject();
  },
  // Only opens the warning: connecting is its Connect button, never this command.
  [APPROVE_AGENT_PAIRING]: () => {
    if (!onDesktop()) return;
    if (useAgentApprovalWarningStore.getState().warning !== null) return;
    const { pending } = usePendingPairingStore.getState();
    if (!pending) {
      toast.info(NO_PAIRING);
      return;
    }
    useAgentApprovalWarningStore.getState().show({ kind: "pairing", requestId: pending.requestId });
  },
  [REFUSE_AGENT_PAIRING]: () => {
    if (!onDesktop()) return;
    const { pending, refuse } = usePendingPairingStore.getState();
    if (!pending) {
      toast.info(NO_PAIRING);
      return;
    }
    useAgentApprovalWarningStore.getState().close();
    refuse(pending.requestId);
  },
  "agents.disconnect": forPickedAgent("disconnect"),
  "agents.choose_reads": forPickedAgent("chooseReads"),
  "agents.choose_plugin_commands": forPickedAgent("choosePlugins"),
  "agents.open_runs": forEveryOrOneAgent({ kind: "allRuns" }, "runs"),
  "agents.open_record": forEveryOrOneAgent({ kind: "record" }, "record"),
  "agents.clear_record": () => {
    if (!onDesktop()) return;
    if (useAgentRecordStore.getState().entries.length === 0) {
      toast.info("The agents record is already empty");
      return;
    }
    openInAgentsSettings({ kind: "clearRecord" });
  },
  [CONNECT_AGENT]: () => {
    if (detectPlatform() !== "desktop") {
      toast.info(CONNECT_DESKTOP_ONLY_MESSAGE);
      return;
    }
    openInAgentsSettings({ kind: "connect" });
  },
  [OPEN_AGENT_SESSIONS]: () => {
    if (!canStartAgents()) return;
    useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
  },
  [TOGGLE_AGENT_SESSION]: () => {
    if (!canStartAgents()) return;
    closeSearchBoxes();
    const target = currentSwitchTarget();
    if (target.kind === "start") showStartDialog();
    else goToSwitchTarget(target);
  },
  // Without the top bar's button, in zen mode or with no agent program, the list page opens.
  [OPEN_AGENT_SESSIONS_MENU]: () => {
    if (!canStartAgents()) return;
    closeSearchBoxes();
    const shell = useShellStore.getState();
    if (shell.zenMode || useAgentProgramsStore.getState().profiles.length === 0) {
      shell.setMainSurface({ kind: "agent-sessions" });
      focusPageSoon();
      return;
    }
    useNotificationsPanelStore.getState().setOpen(false);
    useAgentSessionsMenuStore.getState().toggle();
  },
  [START_AGENT_SESSION]: () => {
    if (!canStartAgents()) return;
    showStartDialog();
  },
  // Asks first while a turn is running, as the session's own Stop button does.
  [STOP_AGENT_SESSION]: () => {
    if (!canStartAgents()) return;
    const key = activeSessionKey();
    const session = key === null ? undefined : agentSessionOf(key);
    if (key === null || !session || !isLiveStatus(session.status)) {
      toast.info(NO_SESSION_OPEN);
      return;
    }
    requestStopAgentSession(key);
    showWhereAsked(key);
  },
  [CANCEL_AGENT_TURN]: () => {
    if (!canStartAgents()) return;
    const key = activeSessionKey();
    const session = key === null ? undefined : agentSessionOf(key);
    if (!session || !isLiveStatus(session.status)) {
      toast.info(NO_SESSION_OPEN);
      return;
    }
    if (shownRunningTurn() === null) {
      toast.info(NO_TURN_RUNNING);
      return;
    }
    const { win } = activeAppWindow();
    const doc = win.document;
    const held = doc.activeElement;
    void session.cancel();
    // Focus that went away with an approval card goes to the prompt field.
    win.requestAnimationFrame(() => {
      const now = doc.activeElement;
      const lost = now === null || now === doc.body;
      if (lost && held !== null && held !== doc.body && !held.isConnected) focusActivePage();
    });
  },
  [TOGGLE_BACKGROUND]: () => {
    const key = sessionWithBackground();
    if (key === null) return;
    const hidden = useSessionPageStore.getState().pages[key]?.backgroundHidden === true;
    keepSessionPage(key, { backgroundHidden: !hidden });
    showWhereAsked(key);
  },
  // Only goes to the list: which command stops is the person's own act.
  [STOP_BACKGROUND_COMMAND]: () => {
    const key = sessionWithBackground();
    if (key === null) return;
    keepSessionPage(key, { backgroundHidden: false });
    showWhereAsked(key);
    const id = sessionWindowOf(key);
    const win = appWindows().find((item) => item.id === id)?.win ?? window;
    // The list is in the page once it was drawn.
    win.requestAnimationFrame(() => {
      win.document.querySelector<HTMLElement>("[data-background-stop]:enabled")?.focus();
    });
  },
  [RENAME_AGENT_SESSION]: () => {
    if (!canStartAgents()) return;
    const key = activeSessionKey();
    const known = useAgentSessionsStore.getState().recent.some((item) => item.key === key);
    if (key === null || !known) {
      toast.info(NO_SESSION_OPEN);
      return;
    }
    requestRenameAgentSession(key);
    showWhereAsked(key);
  },
  // Only fills the composer: sending the request stays the person's own act.
  [WRAP_UP_PROJECT]: () => {
    if (!canStartAgents()) return;
    const key = activeSessionKey();
    const session = key === null ? undefined : agentSessionOf(key);
    const projectId = key === null ? null : projectOfSession(key);
    const inProject =
      projectId !== null &&
      useProjectsStore.getState().projects.some((project) => project.id === projectId);
    if (key === null || !session || !isLiveStatus(session.status) || !inProject) {
      toast.info(NO_PROJECT_SESSION_OPEN);
      return;
    }
    useRunningAgentSessionsStore.setState((state) => ({
      fillComposer: { ...state.fillComposer, [key]: WRAP_UP_PROMPT },
      focusComposerKey: key,
    }));
    showWhereAsked(key);
  },
  // Only opens the dialog: starting the lead stays the person's own act.
  [START_LEAD_SESSION]: () => {
    if (!canStartAgents()) return;
    const key = activeSessionKey();
    const project =
      openProject() ?? (key === null ? undefined : projectWithId(projectOfSession(key)));
    if (!project) {
      // Anywhere else the dialog opens to lead a team, with the project picked in it; the only
      // project with agent teams is picked already.
      const withTeams = useProjectsStore
        .getState()
        .projects.filter((item) => teamsOf(item).length > 0);
      if (withTeams.length === 0) {
        toast.info(NO_PROJECT_WITH_TEAMS);
        return;
      }
      const only = withTeams.length === 1 ? withTeams[0] : null;
      useStartAgentSessionStore.getState().showFor({
        projectId: only?.id ?? null,
        profileId: null,
        folder: only?.local.folder ?? null,
        teamId: only ? firstTeam(only) : null,
        lead: true,
      });
      return;
    }
    if (teamsOf(project).length === 0) {
      useShellStore
        .getState()
        .setMainSurface({ kind: "project", id: project.id, page: "settings" });
      return;
    }
    useStartAgentSessionStore.getState().showFor({
      projectId: project.id,
      profileId: null,
      folder: null,
      teamId: firstTeam(project),
      lead: true,
    });
  },
  [STOP_TEAM]: async () => {
    if (!canStartAgents()) return;
    const key = activeSessionKey();
    if (key !== null) {
      const team = teamOfSession(key);
      const project = projectWithId(projectOfSession(key));
      if (team && project) {
        if (!runningTeamIds(project.id).has(team.teamId)) {
          toast.info(NO_TEAM_RUNNING);
          return;
        }
        await confirmStopTeam(project, team.teamId);
        return;
      }
    }
    const project = openProject();
    if (!project) {
      toast.info(OPEN_A_PROJECT_FIRST);
      return;
    }
    const running = [...runningTeamIds(project.id)];
    if (running.length === 0) {
      toast.info(NO_TEAM_RUNNING);
      return;
    }
    if (running.length > 1) {
      toast.info(SEVERAL_TEAMS_RUNNING);
      return;
    }
    await confirmStopTeam(project, running[0]);
  },
  // Only fills the composer: the project's Brief me button is what attaches its messages.
  [BRIEF_PROJECT]: () => {
    if (!canStartAgents()) return;
    fillBriefPrompt();
  },
  [ASK_AGENT_ABOUT_MESSAGE]: askAbout(true),
  [ASK_AGENT_ABOUT_CONVERSATION]: askAbout(false),
  [SEND_MESSAGE_TO_CLOUD]: sendToCloud(true),
  [SEND_CONVERSATION_TO_CLOUD]: sendToCloud(false),
  [NEW_CLOUD_TASK]: () => {
    if (detectPlatform() !== "desktop") {
      toast.info(CLOUD_DESKTOP_ONLY);
      return;
    }
    openSendToCloud(null);
  },
};

/** The agent commands that ask for a connected agent in the palette before they run. */
export const AGENT_ARGUMENT_PROMPTS: Record<
  string,
  { argument: string; alias: string; picker: TargetPickerKind }
> = {
  "agents.disconnect": { argument: "agent_id", alias: "agentId", picker: "agent" },
  "agents.choose_reads": { argument: "agent_id", alias: "agentId", picker: "agent" },
  "agents.choose_plugin_commands": { argument: "agent_id", alias: "agentId", picker: "agent" },
};
