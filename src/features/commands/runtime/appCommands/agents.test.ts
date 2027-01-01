import { waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../../shared/toast", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));
vi.mock("../../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../core/runtime/runtime")>()),
  detectPlatform: vi.fn(() => "desktop"),
}));

import { detectPlatform } from "../../../../core/runtime/runtime";
import { toast } from "../../../../shared/toast";
import { useShellStore } from "../../../../shell/state/useShellStore";
import { AGENT_DESKTOP_ONLY_MESSAGE, commandOfferedHere } from "../../../agent/agentAvailability";
import {
  useConfirmationModalStore,
  type ConfirmationRequest,
} from "../../../agent/state/confirmationModalStore";
import { commandsToBackendTools } from "../../../agent/tools/loader";
import { makeCommand } from "../../../agent/tools/test-helpers";
import { useAgentApprovalWarningStore } from "../../../agents/state/useAgentApprovalWarningStore";
import { useAgentProgramsStore } from "../../../agents/state/useAgentProgramsStore";
import { useAgentRecordStore } from "../../../agents/state/useAgentRecordStore";
import { useAgentSessionsMenuStore } from "../../../agents/state/useAgentSessionsMenuStore";
import { useNotificationsPanelStore } from "../../../notifications/state/useNotificationsPanelStore";
import { useAgentsSettingsRequestStore } from "../../../agents/state/useAgentsSettingsRequestStore";
import { useConnectedAgentsStore } from "../../../agents/state/useConnectedAgentsStore";
import { usePendingPairingStore } from "../../../agents/state/usePendingPairingStore";
import { CommandExecutionTarget } from "../../../../core/graphql/generated/schema-types";
import { useCommandStore } from "../../state/useCommandStore";
import { useSearchOverlayStore } from "../../../messages/state/useSearchOverlayStore";
import { dispatchCommand, hasLocalHandler, runDesktopLocalCommand } from "../commandDispatcher";
import { LOCAL_COMMANDS } from "../localCommands";
import { AGENT_MANAGEMENT_COMMAND_IDS } from "./agentCommandIds";
import { AgentSession } from "../../../agents/acp/agentSession";
import {
  keepSessionPage,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../../../agents/state/useAgentSessionsStore";
import { useSessionPageStore } from "../../../agents/state/useSessionPageStore";
import { offeredInSituation } from "../paletteAvailability";
import { makeProject } from "../../../projects/__fixtures__/projects";
import { DEFAULT_BRIEF_PROMPT, useProjectsStore } from "../../../projects/state/useProjectsStore";
import { useStartAgentSessionStore } from "../../../agents/state/useStartAgentSessionStore";
import { resetAskAgent, useAskAgentStore } from "../../../agents/state/useAskAgentStore";
import { NOT_FOR_DIRECT, NOT_FOR_ENCRYPTED } from "../../../agents/runtime/askContext";
import { ConversationTypeEnum } from "../../../../core/graphql/generated/schema-types";
import { queryKeys } from "../../../../core/query/keys";
import { queryClient } from "../../../../core/query/queryClient";
import { makeConversation } from "../../../conversations/__fixtures__/conversations";
import { useRelayStore } from "../../../relay/state/useRelayStore";
import { OPEN_A_CONVERSATION, SELECT_A_MESSAGE } from "./messageContext";
import { CLOUD_DESKTOP_ONLY } from "../../../agents/cloud/cloudAgentsIpc";
import { closeSendToCloud, useSendToCloudStore } from "../../../agents/cloud/useSendToCloudStore";
import {
  AGENT_COMMANDS,
  CONNECT_DESKTOP_ONLY_MESSAGE,
  keybindAnswersWaitingAgent,
  NO_PROJECT_SESSION_OPEN,
  NO_SESSION_OPEN,
  NO_TEAM_RUNNING,
  NO_TURN_RUNNING,
  NOTHING_IN_BACKGROUND,
  NO_PROJECT_WITH_TEAMS,
  OPEN_A_PROJECT_FIRST,
  PROJECT_READS,
  SEVERAL_TEAMS_RUNNING,
} from "./agents";
import { useConversationActionConfirmStore } from "../../../conversations/state/useConversationActionConfirmStore";
import type { AgentTeam } from "../../../projects/state/projectTeam";
import { WRAP_UP_PROMPT } from "../../../projects/state/handoffNote";
import { OPEN_A_PROJECT } from "../../../projects/runtime/briefMe";

const IDS = [
  "agents.approve_request",
  "agents.refuse_request",
  "agents.approve_pairing",
  "agents.refuse_pairing",
  "agents.disconnect",
  "agents.choose_reads",
  "agents.choose_plugin_commands",
  "agents.open_runs",
  "agents.open_record",
  "agents.clear_record",
  "agents.connect_agent",
  "workspace.open_agent_sessions",
  "workspace.toggle_agent_session",
  "workspace.open_agent_sessions_menu",
  "agents.start_session",
  "agents.stop_session",
  "agents.cancel_turn",
  "agents.toggle_background",
  "agents.stop_background_command",
  "agents.rename_session",
  "agents.wrap_up_project",
  "agents.start_lead_session",
  "agents.stop_team",
  "agents.brief_project",
  "agents.ask_about_message",
  "agents.ask_about_conversation",
  "agents.send_message_to_cloud",
  "agents.send_conversation_to_cloud",
  "agents.new_cloud_task",
];

const executeBackend = vi.fn();

function run(id: string, args?: Record<string, unknown>) {
  const command = LOCAL_COMMANDS.find((c) => c.id === id)!;
  return dispatchCommand(command, executeBackend, { args, commandContext: {} });
}

function agentRequest(overrides: Partial<ConfirmationRequest> = {}): ConfirmationRequest {
  return {
    initiator: "agent",
    commandId: "chat.post_message",
    toolName: "send a message",
    args: {},
    token: "token-1",
    argsHash: "hash-1",
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    outsideAgent: { name: "Claude Code", target: [{ label: "Channel", value: "general" }] },
    ...overrides,
  };
}

const AGENT = {
  id: "agent-1",
  name: "Claude Code",
  tokenHash: "hash",
  pairedAt: "2026-11-06T10:00:00.000Z",
  grants: {},
  pluginApprovals: {},
};

describe("agent commands", () => {
  const approvePairing = vi.fn();
  const refusePairing = vi.fn();

  beforeEach(() => {
    vi.mocked(detectPlatform).mockReturnValue("desktop");
    usePendingPairingStore.setState({
      pending: null,
      approve: approvePairing,
      refuse: refusePairing,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
    useConfirmationModalStore.getState().reset();
    useAgentApprovalWarningStore.setState({ warning: null });
    useAgentsSettingsRequestStore.setState({ request: null });
    useConnectedAgentsStore.setState({ agents: [] });
    useAgentRecordStore.setState({ entries: [] });
    usePendingPairingStore.setState(usePendingPairingStore.getInitialState(), true);
    useCommandStore.getState().closeCommandPalette();
    useShellStore.getState().reset();
  });

  it("defines each command in Agents, run on this device, keybindable, with a handler", () => {
    expect(AGENT_COMMANDS.map((c) => c.id)).toEqual(IDS);
    expect([...AGENT_MANAGEMENT_COMMAND_IDS].sort()).toEqual([...IDS].sort());
    for (const id of IDS) {
      const command = LOCAL_COMMANDS.find((c) => c.id === id);
      expect(command, id).toBeDefined();
      expect(command!.category, id).toBe("Agents");
      expect(command!.executionTarget, id).toBe("DESKTOP_LOCAL");
      expect(command!.keybindCapable, id).toBe(true);
      expect(hasLocalHandler(id), id).toBe(true);
    }
  });

  it("offers them only in the desktop app", () => {
    for (const id of IDS) expect(commandOfferedHere(id), id).toBe(true);
    vi.mocked(detectPlatform).mockReturnValue("web");
    for (const id of IDS) expect(commandOfferedHere(id), id).toBe(false);
  });

  it("says the agent is desktop only when run elsewhere", async () => {
    vi.mocked(detectPlatform).mockReturnValue("web");
    void useConfirmationModalStore.getState().open(agentRequest());
    await run("agents.approve_request");
    expect(toast.info).toHaveBeenCalledWith(AGENT_DESKTOP_ONLY_MESSAGE);
    expect(useAgentApprovalWarningStore.getState().warning).toBeNull();
  });

  describe("connect_agent", () => {
    it("opens connecting an agent in Settings > Agents", async () => {
      await run("agents.connect_agent");
      expect(useAgentsSettingsRequestStore.getState().request).toEqual({ kind: "connect" });
      expect(useShellStore.getState().mainSurface).toEqual({ kind: "settings", tab: "agents" });
    });

    it("refuses outside the desktop app", async () => {
      vi.mocked(detectPlatform).mockReturnValue("web");
      await run("agents.connect_agent");
      expect(toast.info).toHaveBeenCalledWith(CONNECT_DESKTOP_ONLY_MESSAGE);
      expect(CONNECT_DESKTOP_ONLY_MESSAGE).toBe("Connecting agents needs the desktop app");
      expect(useAgentsSettingsRequestStore.getState().request).toBeNull();
    });

    it("is never run for the AI agent or another caller", () => {
      expect(runDesktopLocalCommand("agents.connect_agent")).toBe(false);
      expect(useAgentsSettingsRequestStore.getState().request).toBeNull();
    });
  });

  describe("agent session commands", () => {
    const SESSION_COMMANDS = [
      "workspace.open_agent_sessions",
      "workspace.toggle_agent_session",
      "workspace.open_agent_sessions_menu",
      "agents.start_session",
      "agents.stop_session",
      "agents.cancel_turn",
      "agents.toggle_background",
      "agents.stop_background_command",
      "agents.rename_session",
      "agents.wrap_up_project",
      "agents.start_lead_session",
      "agents.stop_team",
      "agents.brief_project",
      "agents.ask_about_message",
      "agents.ask_about_conversation",
    ];

    /** A session in memory under `key`, reporting `status`. */
    function heldSession(key: string, status: "ready" | "working" | "ended") {
      const session = new AgentSession();
      const stop = vi.spyOn(session, "stop").mockResolvedValue();
      vi.spyOn(session, "status", "get").mockReturnValue(status);
      useRunningAgentSessionsStore.setState({ sessions: { [key]: session } });
      return { session, stop };
    }

    afterEach(() => {
      useRunningAgentSessionsStore.setState({
        sessions: {},
        stopConfirmKey: null,
        focusComposerKey: null,
        fillComposer: {},
        projectIds: {},
        teams: {},
        renameKey: null,
      });
      useAgentSessionsStore.setState({ recent: [] });
      useStartAgentSessionStore.getState().close();
    });

    describe("switching between chat and a session", () => {
      it("goes to the running session, and from it back Home", async () => {
        heldSession("s1", "ready");
        await run("workspace.toggle_agent_session");
        expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key: "s1" });
        expect(useRunningAgentSessionsStore.getState().focusComposerKey).toBe("s1");
        await run("workspace.toggle_agent_session");
        expect(useShellStore.getState().mainSurface).toEqual({ kind: "home" });
      });

      it("opens the start dialog with no session, for the project whose page is open", async () => {
        useProjectsStore.setState({
          projects: [makeProject("a", "Relay", {}, { folder: "/home/a/relay", profileId: "p9" })],
        });
        useShellStore.getState().setMainSurface({ kind: "project", id: "a" });
        await run("workspace.toggle_agent_session");
        expect(useStartAgentSessionStore.getState().start).toEqual({
          projectId: "a",
          profileId: "p9",
          folder: "/home/a/relay",
        });
        useProjectsStore.setState({ projects: [] });
      });
    });

    describe("the sessions menu", () => {
      beforeEach(() => {
        useAgentProgramsStore.setState({ profiles: [{ id: "p1" }] as never });
      });

      afterEach(() => {
        useAgentProgramsStore.setState({ profiles: [] });
        useAgentSessionsMenuStore.getState().setOpen(false);
        useNotificationsPanelStore.getState().setOpen(false);
      });

      it("opens and closes, closing the notifications", async () => {
        useNotificationsPanelStore.getState().setOpen(true);
        await run("workspace.open_agent_sessions_menu");
        expect(useAgentSessionsMenuStore.getState().open).toBe(true);
        expect(useNotificationsPanelStore.getState().open).toBe(false);
        await run("workspace.open_agent_sessions_menu");
        expect(useAgentSessionsMenuStore.getState().open).toBe(false);
      });

      it("closes the palette and the search, as the switch does", async () => {
        for (const id of ["workspace.open_agent_sessions_menu", "workspace.toggle_agent_session"]) {
          useCommandStore.getState().openCommandPalette();
          useSearchOverlayStore.getState().openWithScope({ kind: "all" });
          await run(id);
          expect(useCommandStore.getState().isCommandPaletteOpen, id).toBe(false);
          expect(useSearchOverlayStore.getState().isOpen, id).toBe(false);
        }
        useStartAgentSessionStore.getState().close();
      });

      it("closes when the notifications are toggled", () => {
        useAgentSessionsMenuStore.getState().setOpen(true);
        runDesktopLocalCommand("workspace.toggle_notifications");
        expect(useAgentSessionsMenuStore.getState().open).toBe(false);
      });

      it("opens the list page in zen mode", async () => {
        useShellStore.getState().toggleZenMode();
        await run("workspace.open_agent_sessions_menu");
        expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-sessions" });
        expect(useAgentSessionsMenuStore.getState().open).toBe(false);
      });

      it("opens the list page with no agent program", async () => {
        useAgentProgramsStore.setState({ profiles: [] });
        await run("workspace.open_agent_sessions_menu");
        expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-sessions" });
        expect(useAgentSessionsMenuStore.getState().open).toBe(false);
      });
    });

    it("opens the agent sessions page", async () => {
      await run("workspace.open_agent_sessions");
      expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-sessions" });
    });

    it("opens the start dialog", async () => {
      await run("agents.start_session");
      expect(useStartAgentSessionStore.getState().open).toBe(true);
      expect(useStartAgentSessionStore.getState().start).toBeNull();
    });

    describe("on a project's page", () => {
      afterEach(() => useProjectsStore.setState({ projects: [] }));

      it("opens the start dialog for the project with its program and folder", async () => {
        useProjectsStore.setState({
          projects: [makeProject("a", "Relay", {}, { folder: "/home/a/relay", profileId: "p9" })],
        });
        useShellStore.getState().setMainSurface({ kind: "project", id: "a" });
        await run("agents.start_session");
        expect(useStartAgentSessionStore.getState().open).toBe(true);
        expect(useStartAgentSessionStore.getState().start).toEqual({
          projectId: "a",
          profileId: "p9",
          folder: "/home/a/relay",
        });
      });

      it("opens the plain dialog when the project is gone", async () => {
        useShellStore.getState().setMainSurface({ kind: "project", id: "gone" });
        await run("agents.start_session");
        expect(useStartAgentSessionStore.getState().open).toBe(true);
        expect(useStartAgentSessionStore.getState().start).toBeNull();
      });
    });

    it("stops the session that is open when no turn is running", async () => {
      const { stop } = heldSession("s1", "ready");
      useShellStore.getState().setMainSurface({ kind: "agent-session", key: "s1" });
      await run("agents.stop_session");
      expect(stop).toHaveBeenCalledTimes(1);
      expect(useRunningAgentSessionsStore.getState().stopConfirmKey).toBeNull();
    });

    it("asks before stopping a session in the middle of a turn", async () => {
      const { stop } = heldSession("s1", "working");
      useShellStore.getState().setMainSurface({ kind: "agent-session", key: "s1" });
      await run("agents.stop_session");
      expect(stop).not.toHaveBeenCalled();
      expect(useRunningAgentSessionsStore.getState().stopConfirmKey).toBe("s1");
    });

    it("refuses to stop when no running session is open", async () => {
      const { stop } = heldSession("s1", "ended");
      await run("agents.stop_session");
      expect(toast.info).toHaveBeenLastCalledWith(NO_SESSION_OPEN);
      expect(NO_SESSION_OPEN).toBe("No agent session is open");
      useShellStore.getState().setMainSurface({ kind: "agent-session", key: "s1" });
      await run("agents.stop_session");
      expect(toast.info).toHaveBeenCalledTimes(2);
      useShellStore.getState().setMainSurface({ kind: "agent-session", key: "gone" });
      await run("agents.stop_session");
      expect(toast.info).toHaveBeenCalledTimes(3);
      expect(stop).not.toHaveBeenCalled();
    });

    describe("cancel_turn", () => {
      const onPage = () =>
        useShellStore.getState().setMainSurface({ kind: "agent-session", key: "s1" });

      it("cancels the running turn of the session that is open", async () => {
        const { session, stop } = heldSession("s1", "working");
        const cancel = vi.spyOn(session, "cancel").mockResolvedValue();
        onPage();
        await run("agents.cancel_turn");
        expect(cancel).toHaveBeenCalledTimes(1);
        expect(stop).not.toHaveBeenCalled();
      });

      it("says so when the agent isn't working", async () => {
        const { session } = heldSession("s1", "ready");
        const cancel = vi.spyOn(session, "cancel").mockResolvedValue();
        onPage();
        await run("agents.cancel_turn");
        expect(toast.info).toHaveBeenLastCalledWith(NO_TURN_RUNNING);
        expect(cancel).not.toHaveBeenCalled();
      });

      it.each(["ended", "working"] as const)(
        "refuses without a live session on the page (%s)",
        async (status) => {
          const { session } = heldSession("s1", status);
          const cancel = vi.spyOn(session, "cancel").mockResolvedValue();
          if (status === "ended") onPage();
          await run("agents.cancel_turn");
          expect(toast.info).toHaveBeenLastCalledWith(NO_SESSION_OPEN);
          expect(cancel).not.toHaveBeenCalled();
        },
      );

      it("does nothing outside the desktop app", async () => {
        const { session } = heldSession("s1", "working");
        const cancel = vi.spyOn(session, "cancel").mockResolvedValue();
        onPage();
        vi.mocked(detectPlatform).mockReturnValue("web");
        await run("agents.cancel_turn");
        vi.mocked(detectPlatform).mockReturnValue("desktop");
        expect(cancel).not.toHaveBeenCalled();
      });
    });

    describe("background commands", () => {
      const TASK = {
        id: "t1",
        name: "npm test",
        isCommand: true,
        toolCallId: null,
        startedAt: 0,
        canStop: true,
        stopping: false,
      };
      const hidden = () => useSessionPageStore.getState().pages.s1?.backgroundHidden === true;

      /** The session of the page shown, with `background` running in it. */
      function shownSession(background = [TASK]) {
        const { session } = heldSession("s1", "ready");
        const snapshot = { ...session.getSnapshot(), background };
        vi.spyOn(session, "getSnapshot").mockReturnValue(snapshot);
        useShellStore.getState().setMainSurface({ kind: "agent-session", key: "s1" });
        return session;
      }

      it("hides and shows the list", async () => {
        shownSession();
        await run("agents.toggle_background");
        expect(hidden()).toBe(true);
        await run("agents.toggle_background");
        expect(hidden()).toBe(false);
      });

      it("shows the list and goes to its first Stop, and stops nothing itself", async () => {
        const session = shownSession();
        const stopBackground = vi.spyOn(session, "stopBackground").mockResolvedValue();
        keepSessionPage("s1", { backgroundHidden: true });
        document.body.innerHTML =
          '<button data-background-stop disabled></button><button data-background-stop id="b"></button>';
        await run("agents.stop_background_command");
        expect(hidden()).toBe(false);
        await vi.waitFor(() => expect(document.activeElement?.id).toBe("b"));
        expect(stopBackground).not.toHaveBeenCalled();
        document.body.innerHTML = "";
      });

      it.each(["agents.toggle_background", "agents.stop_background_command"])(
        "says so when nothing runs or no session is open (%s)",
        async (id) => {
          shownSession([]);
          await run(id);
          expect(toast.info).toHaveBeenLastCalledWith(NOTHING_IN_BACKGROUND);
          useShellStore.getState().setMainSurface({ kind: "home" });
          await run(id);
          expect(toast.info).toHaveBeenLastCalledWith(NO_SESSION_OPEN);
        },
      );

      it("is offered only while something runs", () => {
        const situation = {
          inDirectSpace: false,
          panelOpen: false,
          hasDirectOrigin: false,
          unreadsOpen: false,
          agentTurnRunning: false,
        };
        const offered = () =>
          ["agents.toggle_background", "agents.stop_background_command"].map((id) =>
            offeredInSituation(id, situation),
          );
        shownSession([]);
        expect(offered()).toEqual([false, false]);
        shownSession();
        expect(offered()).toEqual([true, true]);
      });
    });

    describe("rename_session", () => {
      const ENTRY = {
        key: "s1",
        profileId: "p1",
        agentName: "Agent",
        cwd: "/p",
        acpSessionId: "acp-s1",
        title: "Agent title",
        customTitle: null,
        startedAt: "2026-12-01T10:00:00.000Z",
        lastActivityAt: "2026-12-01T10:00:00.000Z",
        canReopen: true,
        projectId: null,
      };

      it("asks the open session's page for its rename field, running or not", async () => {
        useAgentSessionsStore.setState({ recent: [ENTRY] });
        useShellStore.getState().setMainSurface({ kind: "agent-session", key: "s1" });
        await run("agents.rename_session");
        expect(useRunningAgentSessionsStore.getState().renameKey).toBe("s1");
        expect(toast.info).not.toHaveBeenCalled();
      });

      it("says no session is open when none is, or the open one is not in the list", async () => {
        await run("agents.rename_session");
        expect(toast.info).toHaveBeenCalledTimes(1);
        useShellStore.getState().setMainSurface({ kind: "agent-session", key: "gone" });
        await run("agents.rename_session");
        expect(toast.info).toHaveBeenLastCalledWith(NO_SESSION_OPEN);
        expect(toast.info).toHaveBeenCalledTimes(2);
        expect(useRunningAgentSessionsStore.getState().renameKey).toBeNull();
      });
    });

    describe("brief_project", () => {
      afterEach(() => useProjectsStore.setState({ projects: [] }));

      it("says to open a project off a project's page, and starts nothing", async () => {
        await run("agents.brief_project");
        expect(toast.info).toHaveBeenLastCalledWith(OPEN_A_PROJECT);
        expect(OPEN_A_PROJECT).toBe("Open a project to brief you on it");
        useShellStore.getState().setMainSurface({ kind: "project", id: "gone" });
        await run("agents.brief_project");
        expect(toast.info).toHaveBeenCalledTimes(2);
        expect(useStartAgentSessionStore.getState().open).toBe(false);
      });

      it("opens the start dialog for a project without a program and fills the new composer", async () => {
        useProjectsStore.setState({
          projects: [
            makeProject("a", "Relay", {}, { folder: "/home/a/relay", briefPrompt: "What now?" }),
          ],
        });
        useShellStore.getState().setMainSurface({ kind: "project", id: "a" });
        await run("agents.brief_project");
        const dialog = useStartAgentSessionStore.getState();
        expect(dialog.start).toEqual({ projectId: "a", profileId: null, folder: "/home/a/relay" });
        const { session } = heldSession("k1", "ready");
        const prompt = vi.spyOn(session, "prompt");
        dialog.onStarted?.("k1");
        expect(useRunningAgentSessionsStore.getState()).toMatchObject({
          fillComposer: { k1: "What now?" },
          focusComposerKey: "k1",
        });
        expect(prompt).not.toHaveBeenCalled();
      });

      it("fills in the default prompt when the project has none of its own", async () => {
        useProjectsStore.setState({ projects: [makeProject("a", "Relay", {})] });
        useShellStore.getState().setMainSurface({ kind: "project", id: "a" });
        await run("agents.brief_project");
        useStartAgentSessionStore.getState().onStarted?.("k1");
        expect(useRunningAgentSessionsStore.getState().fillComposer).toEqual({
          k1: DEFAULT_BRIEF_PROMPT,
        });
      });
    });

    describe("wrap_up_project", () => {
      afterEach(() => useProjectsStore.setState({ projects: [] }));

      /** A running session `s1` in the project `a`, open on the main surface. */
      function projectSession(status: "ready" | "working" | "ended" = "ready") {
        const held = heldSession("s1", status);
        useRunningAgentSessionsStore.setState({ projectIds: { s1: "a" } });
        useProjectsStore.setState({ projects: [makeProject("a", "Relay", {})] });
        useShellStore.getState().setMainSurface({ kind: "agent-session", key: "s1" });
        return held;
      }

      it("fills the composer with the request and focuses it, sending nothing", async () => {
        const { session } = projectSession();
        const prompt = vi.spyOn(session, "prompt");
        await run("agents.wrap_up_project");
        expect(useRunningAgentSessionsStore.getState()).toMatchObject({
          fillComposer: { s1: WRAP_UP_PROMPT },
          focusComposerKey: "s1",
        });
        expect(prompt).not.toHaveBeenCalled();
        expect(toast.info).not.toHaveBeenCalled();
      });

      it("refuses outside a running session in a project", async () => {
        projectSession();
        useProjectsStore.setState({ projects: [] });
        await run("agents.wrap_up_project");
        expect(toast.info).toHaveBeenLastCalledWith(NO_PROJECT_SESSION_OPEN);
        expect(NO_PROJECT_SESSION_OPEN).toBe("Open a session in a project to wrap it up");
        useProjectsStore.setState({ projects: [makeProject("a", "Relay", {})] });
        useRunningAgentSessionsStore.setState({ projectIds: {} });
        await run("agents.wrap_up_project");
        useRunningAgentSessionsStore.setState({ projectIds: { s1: "a" } });
        useShellStore.getState().setMainSurface({ kind: "project", id: "a" });
        await run("agents.wrap_up_project");
        expect(toast.info).toHaveBeenCalledTimes(3);
        expect(useRunningAgentSessionsStore.getState().fillComposer).toEqual({});
      });

      it("refuses a session that has ended", async () => {
        projectSession("ended");
        await run("agents.wrap_up_project");
        expect(toast.info).toHaveBeenLastCalledWith(NO_PROJECT_SESSION_OPEN);
        expect(useRunningAgentSessionsStore.getState().fillComposer).toEqual({});
      });
    });

    describe("agent team commands", () => {
      /** A team of the project `a` with nothing allowed. */
      function team(id: string, name: string): AgentTeam {
        return {
          id,
          name,
          programs: {},
          maxWorkers: 3,
          reportChannel: null,
          leadInstructions: "",
          workerInstructions: "",
        };
      }

      /** Makes the project `a` with agent teams `on` and `teams`. */
      function teamProject(on: boolean, teams: AgentTeam[]) {
        useProjectsStore.setState({
          projects: [
            makeProject("a", "Relay", {}, { folder: "/home/a/relay", teams: { on, teams } }),
          ],
        });
      }

      /** A session `key` of the project `a` in the team `teamId`, reporting `status`. */
      function teamSession(
        key: string,
        teamId: string,
        role: "lead" | "worker",
        status: "ready" | "ended" = "ready",
      ) {
        const session = new AgentSession();
        const stop = vi.spyOn(session, "stop").mockResolvedValue();
        vi.spyOn(session, "status", "get").mockReturnValue(status);
        useRunningAgentSessionsStore.setState((state) => ({
          sessions: { ...state.sessions, [key]: session },
          projectIds: { ...state.projectIds, [key]: "a" },
          teams: {
            ...state.teams,
            [key]:
              role === "lead"
                ? { role, teamId, folder: null }
                : { role, teamId, leadKey: "k1", branch: "b", worktree: "/w", leadName: "Lead" },
          },
        }));
        return stop;
      }

      /** Runs Stop an agent team and answers its confirmation with `answer`. */
      async function stopWith(answer: "confirm" | "cancel") {
        const done = run("agents.stop_team");
        await waitFor(() =>
          expect(useConversationActionConfirmStore.getState().request).not.toBeNull(),
        );
        const { request } = useConversationActionConfirmStore.getState();
        useConversationActionConfirmStore.getState()[answer]();
        await done;
        return request;
      }

      afterEach(() => useProjectsStore.setState({ projects: [] }));

      describe("start_lead_session", () => {
        it("opens the start dialog for the first team, also while its lead runs", async () => {
          teamProject(true, [team("t1", "Backend"), team("t2", "Docs")]);
          teamSession("k1", "t1", "lead");
          useShellStore.getState().setMainSurface({ kind: "project", id: "a" });
          await run("agents.start_lead_session");
          expect(useStartAgentSessionStore.getState()).toMatchObject({
            open: true,
            start: { projectId: "a", profileId: null, folder: null, teamId: "t1" },
          });
        });

        it("opens the project's settings when teams are off or there are none", async () => {
          for (const [on, teams] of [
            [false, [team("t1", "Backend")]],
            [true, []],
          ] as const) {
            teamProject(on, [...teams]);
            useShellStore.getState().setMainSurface({ kind: "project", id: "a" });
            await run("agents.start_lead_session");
            expect(useShellStore.getState().mainSurface).toEqual({
              kind: "project",
              id: "a",
              page: "settings",
            });
          }
          expect(useStartAgentSessionStore.getState().open).toBe(false);
        });

        it("opens it anywhere else for the only project with agent teams", async () => {
          teamProject(true, [team("t1", "Backend"), team("t2", "Docs")]);
          teamSession("k1", "t1", "lead");
          useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
          await run("agents.start_lead_session");
          expect(useStartAgentSessionStore.getState()).toMatchObject({
            open: true,
            start: { projectId: "a", folder: "/home/a/relay", teamId: "t1", lead: true },
          });
        });

        it("opens it with the project to pick when several have agent teams", async () => {
          useProjectsStore.setState({
            projects: [
              makeProject("a", "Relay", {}, { teams: { on: true, teams: [team("t1", "A")] } }),
              makeProject("b", "Site", {}, { teams: { on: true, teams: [team("t2", "B")] } }),
              makeProject("c", "Off", {}, { teams: { on: false, teams: [team("t3", "C")] } }),
            ],
          });
          useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
          await run("agents.start_lead_session");
          expect(useStartAgentSessionStore.getState()).toMatchObject({
            open: true,
            start: { projectId: null, teamId: null, lead: true },
          });
        });

        it("opens it for the project of the session that is open", async () => {
          teamProject(true, [team("t1", "Backend")]);
          useRunningAgentSessionsStore.setState({ projectIds: { s1: "a" } });
          useShellStore.getState().setMainSurface({ kind: "agent-session", key: "s1" });
          await run("agents.start_lead_session");
          expect(useStartAgentSessionStore.getState().start).toMatchObject({
            projectId: "a",
            teamId: "t1",
          });
        });

        it("says so when no project has agent teams", async () => {
          teamProject(false, [team("t1", "Backend")]);
          useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
          await run("agents.start_lead_session");
          expect(toast.info).toHaveBeenCalledWith(NO_PROJECT_WITH_TEAMS);
          expect(useStartAgentSessionStore.getState().open).toBe(false);
        });
      });

      describe("stop_team", () => {
        it("stops the team of the open session after a confirmation", async () => {
          teamProject(true, [team("t1", "Backend"), team("t2", "Docs")]);
          const leadStop = teamSession("k1", "t1", "lead");
          const workerStop = teamSession("k2", "t1", "worker");
          const otherStop = teamSession("k3", "t2", "lead");
          useShellStore.getState().setMainSurface({ kind: "agent-session", key: "k2" });
          expect(await stopWith("confirm")).toEqual({
            title: "Stop the Backend team?",
            description: "Its leads and workers stop. Their folders and branches stay.",
            confirmLabel: "Stop team",
          });
          expect(leadStop).toHaveBeenCalled();
          expect(workerStop).toHaveBeenCalled();
          expect(otherStop).not.toHaveBeenCalled();
        });

        it("stops nothing when the confirmation is cancelled", async () => {
          teamProject(true, [team("t1", "Backend")]);
          const leadStop = teamSession("k1", "t1", "lead");
          useShellStore.getState().setMainSurface({ kind: "agent-session", key: "k1" });
          await stopWith("cancel");
          expect(leadStop).not.toHaveBeenCalled();
        });

        it("stops the one team running on a project's page", async () => {
          teamProject(true, [team("t1", "Backend"), team("t2", "Docs")]);
          const leadStop = teamSession("k1", "t2", "lead");
          teamSession("k2", "t1", "lead", "ended");
          useShellStore.getState().setMainSurface({ kind: "project", id: "a" });
          expect((await stopWith("confirm"))?.title).toBe("Stop the Docs team?");
          expect(leadStop).toHaveBeenCalled();
        });

        it("refuses on a project's page where several teams or none run", async () => {
          teamProject(true, [team("t1", "Backend"), team("t2", "Docs")]);
          useShellStore.getState().setMainSurface({ kind: "project", id: "a" });
          await run("agents.stop_team");
          expect(toast.info).toHaveBeenLastCalledWith(NO_TEAM_RUNNING);
          expect(NO_TEAM_RUNNING).toBe("No agent team is running here.");
          teamSession("k1", "t1", "lead");
          teamSession("k2", "t2", "worker");
          await run("agents.stop_team");
          expect(toast.info).toHaveBeenLastCalledWith(SEVERAL_TEAMS_RUNNING);
          expect(SEVERAL_TEAMS_RUNNING).toBe(
            "Several teams are running. Stop one from the project page.",
          );
          expect(useConversationActionConfirmStore.getState().request).toBeNull();
        });

        it("refuses on a team session that has ended, and asks for a project elsewhere", async () => {
          teamProject(true, [team("t1", "Backend")]);
          teamSession("k1", "t1", "lead", "ended");
          useShellStore.getState().setMainSurface({ kind: "agent-session", key: "k1" });
          await run("agents.stop_team");
          expect(toast.info).toHaveBeenLastCalledWith(NO_TEAM_RUNNING);
          useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
          await run("agents.stop_team");
          expect(toast.info).toHaveBeenLastCalledWith(OPEN_A_PROJECT_FIRST);
          expect(useConversationActionConfirmStore.getState().request).toBeNull();
        });
      });
    });

    it("refuses each outside the desktop app", async () => {
      vi.mocked(detectPlatform).mockReturnValue("web");
      heldSession("s1", "ready");
      useShellStore.getState().setMainSurface({ kind: "agent-session", key: "s1" });
      for (const id of SESSION_COMMANDS) {
        vi.mocked(toast.info).mockClear();
        await run(id);
        expect(toast.info, id).toHaveBeenCalledWith("Starting agents needs the desktop app");
      }
      expect(useStartAgentSessionStore.getState().open).toBe(false);
      expect(useAskAgentStore.getState().choosing).toBeNull();
      expect(useAgentSessionsMenuStore.getState().open).toBe(false);
      expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key: "s1" });
    });

    it("never runs one for the AI agent, a plugin or another caller", () => {
      heldSession("s1", "ready");
      useShellStore.getState().setMainSurface({ kind: "agent-session", key: "s1" });
      for (const id of SESSION_COMMANDS) {
        expect(AGENT_MANAGEMENT_COMMAND_IDS.has(id), id).toBe(true);
        expect(runDesktopLocalCommand(id), id).toBe(false);
        expect(LOCAL_COMMANDS.find((c) => c.id === id)?.pluginRunnable, id).toBeUndefined();
      }
      expect(useStartAgentSessionStore.getState().open).toBe(false);
      expect(useAskAgentStore.getState().choosing).toBeNull();
      expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key: "s1" });
    });
  });

  describe("ask_about_message and ask_about_conversation", () => {
    const CHANNEL = { workspaceId: "ws-1", conversationId: "conv-1" };

    function runIn(id: string, commandContext: Record<string, unknown>) {
      const command = LOCAL_COMMANDS.find((c) => c.id === id)!;
      return dispatchCommand(command, executeBackend, { commandContext });
    }

    function cache(overrides: Parameters<typeof makeConversation>[0] = {}) {
      queryClient.setQueryData(queryKeys.conversations("ws-1"), {
        items: [makeConversation(overrides)],
      });
      queryClient.setQueryData(queryKeys.myServers(), [{ id: "ws-1", name: "Acme" }]);
    }

    afterEach(() => {
      queryClient.clear();
      resetAskAgent();
      useRelayStore.setState({ info: null });
    });

    it("opens the session chooser for the open channel", async () => {
      cache();
      await runIn("agents.ask_about_conversation", CHANNEL);
      expect(useAskAgentStore.getState().choosing).toEqual({
        ...CHANNEL,
        messageId: null,
        channelName: "general",
        workspaceName: "Acme",
      });
    });

    it("opens the session chooser for the selected message", async () => {
      cache();
      await runIn("agents.ask_about_message", { ...CHANNEL, selectedMessageId: "msg-7" });
      expect(useAskAgentStore.getState().choosing).toMatchObject({ messageId: "msg-7" });
    });

    it("asks for a message, and for a conversation, first", async () => {
      cache();
      await runIn("agents.ask_about_message", CHANNEL);
      expect(toast.info).toHaveBeenLastCalledWith(SELECT_A_MESSAGE);
      await runIn("agents.ask_about_conversation", { workspaceId: "ws-1" });
      expect(toast.info).toHaveBeenLastCalledWith(OPEN_A_CONVERSATION);
      expect(useAskAgentStore.getState().choosing).toBeNull();
    });

    it.each([
      ["a direct message", { conversationType: ConversationTypeEnum.DIRECT }, NOT_FOR_DIRECT],
      ["a group", { conversationType: ConversationTypeEnum.GROUP }, NOT_FOR_DIRECT],
      ["an encrypted channel", { encryptedAt: "2026-10-01T09:00:00Z" }, NOT_FOR_ENCRYPTED],
    ])("refuses %s", async (_what, overrides, sentence) => {
      cache(overrides);
      for (const id of ["agents.ask_about_conversation", "agents.ask_about_message"]) {
        vi.mocked(toast.info).mockClear();
        await runIn(id, { ...CHANNEL, selectedMessageId: "msg-7" });
        expect(toast.info, id).toHaveBeenCalledWith(sentence);
      }
      expect(useAskAgentStore.getState().choosing).toBeNull();
      expect(NOT_FOR_DIRECT).toBe("Agents can't be given direct messages or groups yet.");
    });

    it("refuses a channel in the direct space", async () => {
      cache();
      useRelayStore.setState({ info: { serverId: "relay", roles: [], directSpaceId: "ws-1" } });
      await runIn("agents.ask_about_conversation", CHANNEL);
      expect(toast.info).toHaveBeenCalledWith(NOT_FOR_DIRECT);
      expect(useAskAgentStore.getState().choosing).toBeNull();
    });
  });

  describe("send_message_to_cloud, send_conversation_to_cloud and new_cloud_task", () => {
    const CHANNEL = { workspaceId: "ws-1", conversationId: "conv-1" };
    const CLOUD_COMMANDS = [
      "agents.send_message_to_cloud",
      "agents.send_conversation_to_cloud",
      "agents.new_cloud_task",
    ];

    function runIn(id: string, commandContext: Record<string, unknown>) {
      const command = LOCAL_COMMANDS.find((c) => c.id === id)!;
      return dispatchCommand(command, executeBackend, { commandContext });
    }

    function cache(overrides: Parameters<typeof makeConversation>[0] = {}) {
      queryClient.setQueryData(queryKeys.conversations("ws-1"), {
        items: [makeConversation(overrides)],
      });
      queryClient.setQueryData(queryKeys.myServers(), [{ id: "ws-1", name: "Acme" }]);
    }

    afterEach(() => {
      queryClient.clear();
      closeSendToCloud();
      useRelayStore.setState({ info: null });
    });

    it("opens the dialog for the open channel", async () => {
      cache();
      await runIn("agents.send_conversation_to_cloud", CHANNEL);
      expect(useSendToCloudStore.getState()).toMatchObject({
        open: true,
        subject: { ...CHANNEL, messageId: null, channelName: "general", workspaceName: "Acme" },
      });
    });

    it("opens the dialog for the selected message", async () => {
      cache();
      await runIn("agents.send_message_to_cloud", { ...CHANNEL, selectedMessageId: "msg-7" });
      expect(useSendToCloudStore.getState().subject).toMatchObject({ messageId: "msg-7" });
    });

    it("opens a new task with no channel", async () => {
      await runIn("agents.new_cloud_task", {});
      expect(useSendToCloudStore.getState()).toMatchObject({ open: true, subject: null });
    });

    it("asks for a message, and for a conversation, first", async () => {
      cache();
      await runIn("agents.send_message_to_cloud", CHANNEL);
      expect(toast.info).toHaveBeenLastCalledWith(SELECT_A_MESSAGE);
      await runIn("agents.send_conversation_to_cloud", { workspaceId: "ws-1" });
      expect(toast.info).toHaveBeenLastCalledWith(OPEN_A_CONVERSATION);
      expect(useSendToCloudStore.getState().open).toBe(false);
    });

    it.each([
      ["a direct message", { conversationType: ConversationTypeEnum.DIRECT }, NOT_FOR_DIRECT],
      ["a group", { conversationType: ConversationTypeEnum.GROUP }, NOT_FOR_DIRECT],
      ["an encrypted channel", { encryptedAt: "2026-10-01T09:00:00Z" }, NOT_FOR_ENCRYPTED],
    ])("refuses %s", async (_what, overrides, sentence) => {
      cache(overrides);
      for (const id of ["agents.send_conversation_to_cloud", "agents.send_message_to_cloud"]) {
        vi.mocked(toast.info).mockClear();
        await runIn(id, { ...CHANNEL, selectedMessageId: "msg-7" });
        expect(toast.info, id).toHaveBeenCalledWith(sentence);
      }
      expect(useSendToCloudStore.getState().open).toBe(false);
    });

    it("refuses each outside the desktop app", async () => {
      vi.mocked(detectPlatform).mockReturnValue("web");
      cache();
      for (const id of CLOUD_COMMANDS) {
        vi.mocked(toast.info).mockClear();
        await runIn(id, { ...CHANNEL, selectedMessageId: "msg-7" });
        expect(toast.info, id).toHaveBeenCalledWith(CLOUD_DESKTOP_ONLY);
      }
      expect(useSendToCloudStore.getState().open).toBe(false);
    });

    it("never runs one for the AI agent, a plugin or another caller", () => {
      cache();
      for (const id of CLOUD_COMMANDS) {
        expect(AGENT_MANAGEMENT_COMMAND_IDS.has(id), id).toBe(true);
        expect(runDesktopLocalCommand(id), id).toBe(false);
        expect(LOCAL_COMMANDS.find((c) => c.id === id)?.pluginRunnable, id).toBeUndefined();
      }
      expect(useSendToCloudStore.getState().open).toBe(false);
    });
  });

  describe("approve_request", () => {
    it("says so when no agent is waiting", async () => {
      await run("agents.approve_request");
      expect(toast.info).toHaveBeenCalledWith("No agent is waiting for an answer");
      expect(useAgentApprovalWarningStore.getState().warning).toBeNull();
    });

    it("leaves the person's own command confirmation alone", async () => {
      void useConfirmationModalStore.getState().open(agentRequest({ initiator: "user" }));
      await run("agents.approve_request");
      expect(toast.info).toHaveBeenCalledWith("No agent is waiting for an answer");
      expect(useAgentApprovalWarningStore.getState().warning).toBeNull();
    });

    it("opens the warning and approves nothing itself", async () => {
      const decision = vi.fn();
      void useConfirmationModalStore.getState().open(agentRequest()).then(decision);
      await run("agents.approve_request");
      expect(useAgentApprovalWarningStore.getState().warning).toEqual({
        kind: "request",
        token: "token-1",
      });
      await Promise.resolve();
      expect(decision).not.toHaveBeenCalled();
      expect(useConfirmationModalStore.getState().request?.token).toBe("token-1");
    });
  });

  describe("refuse_request", () => {
    it("refuses the open request at once", async () => {
      const decision = useConfirmationModalStore.getState().open(agentRequest());
      await run("agents.refuse_request");
      await expect(decision).resolves.toEqual({ approved: false });
      expect(useConfirmationModalStore.getState().request).toBeNull();
    });

    it("says so when no agent is waiting", async () => {
      await run("agents.refuse_request");
      expect(toast.info).toHaveBeenCalledWith("No agent is waiting for an answer");
    });
  });

  describe("pairing", () => {
    const PENDING = {
      requestId: "pair-1",
      name: "Claude Code",
      code: "123456",
      expiresAt: Date.now() + 60_000,
    };

    it("opens the warning to connect and connects nothing itself", async () => {
      usePendingPairingStore.setState({ pending: PENDING });
      await run("agents.approve_pairing");
      expect(useAgentApprovalWarningStore.getState().warning).toEqual({
        kind: "pairing",
        requestId: "pair-1",
      });
      expect(approvePairing).not.toHaveBeenCalled();
    });

    it("refuses at once", async () => {
      usePendingPairingStore.setState({ pending: PENDING });
      await run("agents.refuse_pairing");
      expect(refusePairing).toHaveBeenCalledWith("pair-1");
    });

    it("says so when no agent is waiting to connect", async () => {
      await run("agents.approve_pairing");
      await run("agents.refuse_pairing");
      expect(toast.info).toHaveBeenNthCalledWith(1, "No agent is waiting to connect");
      expect(toast.info).toHaveBeenNthCalledWith(2, "No agent is waiting to connect");
      expect(useAgentApprovalWarningStore.getState().warning).toBeNull();
      expect(refusePairing).not.toHaveBeenCalled();
    });
  });

  describe("keybinds while a dialog is open", () => {
    it("let only the answering commands through while an agent waits", () => {
      expect(keybindAnswersWaitingAgent("agents.approve_request")).toBe(false);
      void useConfirmationModalStore.getState().open(agentRequest());
      for (const id of IDS.slice(0, 4)) expect(keybindAnswersWaitingAgent(id), id).toBe(true);
      expect(keybindAnswersWaitingAgent("agents.disconnect")).toBe(false);
      expect(keybindAnswersWaitingAgent("workspace.open_search")).toBe(false);
    });

    it("let nothing through once the warning is open", () => {
      void useConfirmationModalStore.getState().open(agentRequest());
      useAgentApprovalWarningStore.getState().show({ kind: "request", token: "token-1" });
      expect(keybindAnswersWaitingAgent("agents.approve_request")).toBe(false);
      expect(keybindAnswersWaitingAgent("agents.refuse_request")).toBe(false);
    });
  });

  describe("managing agents", () => {
    it("asks which agent first, in the palette", async () => {
      await run("agents.disconnect");
      expect(useCommandStore.getState().targetPicker).toEqual({
        commandId: "agents.disconnect",
        kind: "agent",
      });
      expect(useAgentsSettingsRequestStore.getState().request).toBeNull();
    });

    it("opens the disconnect confirmation of the agent picked", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      await run("agents.disconnect", { agentId: "agent-1" });
      expect(useAgentsSettingsRequestStore.getState().request).toEqual({
        kind: "disconnect",
        agentId: "agent-1",
      });
      expect(useShellStore.getState().mainSurface).toEqual({ kind: "settings", tab: "agents" });
      expect(useConnectedAgentsStore.getState().agents).toEqual([AGENT]);
    });

    it("opens what an agent can read and its plugin commands", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      await run("agents.choose_reads", { agentId: "agent-1" });
      expect(useAgentsSettingsRequestStore.getState().request).toEqual({
        kind: "chooseReads",
        agentId: "agent-1",
      });
      await run("agents.choose_plugin_commands", { agentId: "agent-1" });
      expect(useAgentsSettingsRequestStore.getState().request).toEqual({
        kind: "choosePlugins",
        agentId: "agent-1",
      });
    });

    it("sends choosing reads of a project's identity to the project", async () => {
      useConnectedAgentsStore.setState({ agents: [{ ...AGENT, projectId: "project-1" }] });
      await run("agents.choose_reads", { agentId: "agent-1" });
      expect(toast.info).toHaveBeenCalledWith(PROJECT_READS);
      expect(useAgentsSettingsRequestStore.getState().request).toBeNull();
    });

    it("says so when the agent picked is gone", async () => {
      await run("agents.choose_reads", { agentId: "gone" });
      expect(toast.info).toHaveBeenCalledWith("That agent is no longer connected");
      expect(useAgentsSettingsRequestStore.getState().request).toBeNull();
    });

    it("opens every run and the record", async () => {
      await run("agents.open_runs");
      expect(useAgentsSettingsRequestStore.getState().request).toEqual({ kind: "allRuns" });
      await run("agents.open_record");
      expect(useAgentsSettingsRequestStore.getState().request).toEqual({ kind: "record" });
    });

    it("opens one connected agent's runs and record when its agent_id is given", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      await run("agents.open_runs", { agent_id: "agent-1" });
      expect(useAgentsSettingsRequestStore.getState().request).toEqual({
        kind: "runs",
        agentId: "agent-1",
      });
      await run("agents.open_record", { agent_id: "agent-1" });
      expect(useAgentsSettingsRequestStore.getState().request).toEqual({
        kind: "record",
        agentId: "agent-1",
      });
    });

    it("opens no runs or record of an agent that is gone", async () => {
      await run("agents.open_runs", { agent_id: "gone" });
      await run("agents.open_record", { agent_id: "gone" });
      expect(toast.info).toHaveBeenCalledWith("That agent is no longer connected");
      expect(useAgentsSettingsRequestStore.getState().request).toBeNull();
    });

    it("opens the clear confirmation, never clearing itself", async () => {
      const entry = {
        at: "2026-11-06T10:00:00.000Z",
        agentId: "agent-1",
        agentName: "Claude Code",
        tool: "rim_read_messages",
        workspaceId: "w1",
        channelId: "c1",
        query: false,
        messageIds: ["m1"],
        refused: false,
      };
      useAgentRecordStore.setState({ entries: [entry] });
      await run("agents.clear_record");
      expect(useAgentsSettingsRequestStore.getState().request).toEqual({ kind: "clearRecord" });
      expect(useAgentRecordStore.getState().entries).toEqual([entry]);
    });

    it("says so when the record is already empty", async () => {
      await run("agents.clear_record");
      expect(toast.info).toHaveBeenCalledWith("The agents record is already empty");
      expect(useAgentsSettingsRequestStore.getState().request).toBeNull();
    });
  });

  describe("never an agent's", () => {
    it("are not run for the in-app agent", () => {
      void useConfirmationModalStore.getState().open(agentRequest());
      for (const id of IDS) expect(runDesktopLocalCommand(id), id).toBe(false);
      expect(useAgentApprovalWarningStore.getState().warning).toBeNull();
      expect(useConfirmationModalStore.getState().request?.token).toBe("token-1");
    });

    it("are left out of the in-app agent's tools even when the server lists them", () => {
      const listed = IDS.map((id) =>
        makeCommand({ id, executionTarget: CommandExecutionTarget.DESKTOP_LOCAL }),
      );
      const tools = commandsToBackendTools([...listed, makeCommand({ id: "chat.send_message" })]);
      expect(tools.map((tool) => tool.definition.name)).toEqual(["chat.send_message"]);
    });
  });

  it("names adding an agent and the cloud hand-offs in sentence case", () => {
    const title = (id: string) => LOCAL_COMMANDS.find((c) => c.id === id)?.title;
    expect(title("agents.connect_agent")).toBe("Add an agent…");
    expect(title("agents.send_message_to_cloud")).toBe("Send message to a cloud agent…");
    expect(title("agents.send_conversation_to_cloud")).toBe("Send channel to a cloud agent…");
  });
});
