import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const runner = vi.hoisted(() => ({ findAgentPrograms: vi.fn(), pickAgentFolder: vi.fn() }));
vi.mock("../../acp/agentRunner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../acp/agentRunner")>()),
  ...(await import("../../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
  findAgentPrograms: runner.findAgentPrograms,
  pickAgentFolder: runner.pickAgentFolder,
}));
const path = vi.hoisted(() => ({ homeDir: vi.fn<() => Promise<string>>() }));
vi.mock("@tauri-apps/api/path", () => path);
const platform = vi.hoisted(() => ({ current: "desktop" }));
vi.mock("../../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../core/runtime/runtime")>()),
  detectPlatform: () => platform.current,
}));
vi.mock("../../../notifications/runtime/desktopNotification", () => ({
  showDesktopNotification: vi.fn(() => Promise.resolve()),
}));
vi.mock("../../../../shared/toast", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));
vi.mock("../AgentSignInDialog", () => ({
  AgentSignInDialog: ({
    profile,
    onClose,
    onFinished,
  }: {
    profile: { name: string };
    onClose: () => void;
    onFinished?: () => void;
  }) => (
    <div role="dialog" aria-label={`Sign in to ${profile.name}`}>
      <button type="button" onClick={() => onFinished?.()}>
        Signed in
      </button>
      <button type="button" onClick={onClose}>
        Close
      </button>
    </div>
  ),
}));

import { goBack, useNavigationHistory } from "../../../../shell/navigation/history";
import { RuntimeProvider } from "../../../../core/runtime/RuntimeProvider";
import { useShellStore } from "../../../../shell/state/useShellStore";
import { renderWithProviders } from "../../../../test/utils";
import { KeybindProvider } from "../../../commands/runtime/KeybindProvider";
import { makeProject } from "../../../projects/__fixtures__/projects";
import { WRAP_UP_PROMPT } from "../../../projects/state/handoffNote";
import { useProjectsStore } from "../../../projects/state/useProjectsStore";
import { useWorkspaceStore } from "../../../workspaces/state/useWorkspaceStore";
import { fakeAcpAgent as agent, helloAnswer } from "../../../../test/fakeAcpAgent";
import type { AgentBridgeStatus } from "../../api/agentBridge";
import { useAgentProgramsStore, type AgentProgramProfile } from "../../state/useAgentProgramsStore";
import {
  agentSessionOf,
  reopenAgentSession,
  setAgentSessionDepsForTests,
  setLeadInstructions,
  startAgentSession,
  stopAgentSession,
  stopAllAgentSessions,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../../state/useAgentSessionsStore";
import { showAgentSession } from "../../runtime/sessionSwitch";
import { resetAskAgent, setAbout } from "../../state/useAskAgentStore";
import { useSessionPageStore } from "../../state/useSessionPageStore";
import { useStartAgentSessionStore } from "../../state/useStartAgentSessionStore";
import { useConnectedAgentsStore } from "../../state/useConnectedAgentsStore";
import { AgentSessionPage } from "./AgentSessionPage";
import { AgentSessionsPage } from "./AgentSessionsPage";
import {
  ADD_PROGRAM_FIRST,
  agentCannotSentence,
  bridgeOffSentence,
  FOLDER_NEEDED,
  sandboxSentence,
} from "./sessionText";
import { PROGRAM_PAUSED, StartAgentSessionDialogHost } from "./StartAgentSessionDialog";

const PROFILE: AgentProgramProfile = {
  id: "p1",
  name: "Fake Agent",
  program: "fake-agent",
  resolvedProgram: "/usr/bin/fake-agent",
  args: ["acp"],
  defaultFolder: "/home/a/project",
  presetId: null,
  agentId: "a1",
  token: "rimagent_screens-token-0123456789abcdefghijklmnopqr",
  addedAt: "2026-11-10T10:00:00.000Z",
};

const MISSING: AgentProgramProfile = {
  ...PROFILE,
  id: "p2",
  name: "Missing Agent",
  program: "missing-agent",
  resolvedProgram: "/usr/bin/missing-agent",
};

const BRIDGE_ON: AgentBridgeStatus = { enabled: true, listening: true, error: null, port: 47821 };

/** The main surface as the app shell shows it, with the start dialog. */
function Shell() {
  const surface = useShellStore((s) => s.mainSurface);
  return (
    <>
      {surface.kind === "agent-sessions" && <AgentSessionsPage />}
      {surface.kind === "agent-session" && (
        <AgentSessionPage key={surface.key} sessionKey={surface.key} />
      )}
      <StartAgentSessionDialogHost />
    </>
  );
}

function bridge(status: AgentBridgeStatus) {
  setAgentSessionDepsForTests({ bridgeStatus: () => Promise.resolve(status) });
}

/** Sends a prompt request's id to `held`, leaving the turn open. */
function holdPrompt(held: { id: number }) {
  agent.on("session/prompt", (_params, id) => {
    held.id = id;
    return undefined;
  });
}

/** Starts a session from the list's empty state and waits until it is ready. */
async function startFromDialog(
  user: ReturnType<typeof userEvent.setup>,
  options: { strict?: boolean } = {},
) {
  useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
  render(<Shell />, { reactStrictMode: options.strict });
  await user.click(screen.getByRole("button", { name: "Start a session" }));
  const dialog = await screen.findByRole("dialog", { name: "Start an agent session" });
  await user.click(within(dialog).getByRole("button", { name: "Start" }));
  const composer = await screen.findByRole("textbox", { name: "Prompt for Fake Agent" });
  await waitFor(() => expect(composer).toBeEnabled());
  return composer;
}

function prompts() {
  return agent.requests("session/prompt").map((request) => (request.params as never)["prompt"]);
}

describe("agent session screens", () => {
  beforeEach(() => {
    platform.current = "desktop";
    path.homeDir.mockReset().mockResolvedValue("/home/a");
    agent.reset();
    agent
      .on("initialize", () => helloAnswer())
      .on("session/new", () => ({ sessionId: "sess_1" }))
      .on("session/cancel", () => undefined)
      .on("session/load", () => ({}));
    bridge(BRIDGE_ON);
    runner.findAgentPrograms.mockImplementation((names: string[]) =>
      Promise.resolve(names.map((name) => (name === "fake-agent" ? "/usr/bin/fake-agent" : null))),
    );
    useAgentProgramsStore.setState({ profiles: [PROFILE] });
    useWorkspaceStore.setState({ workspaceId: "ws-1" });
  });

  afterEach(async () => {
    await act(() => stopAllAgentSessions());
    useWorkspaceStore.setState({ workspaceId: null });
    useAgentSessionsStore.setState({ recent: [] });
    useAgentProgramsStore.setState({ profiles: [] });
    useConnectedAgentsStore.setState({ agents: [] });
    useProjectsStore.setState({ projects: [] });
    useStartAgentSessionStore.getState().close();
    act(() => resetAskAgent());
    useShellStore.getState().reset();
    setAgentSessionDepsForTests({});
    vi.clearAllMocks();
  });

  describe("the list", () => {
    it("asks for an agent program first when there is none", async () => {
      useAgentProgramsStore.setState({ profiles: [] });
      useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
      const user = userEvent.setup();
      render(<Shell />);
      expect(screen.getByText("No agent sessions yet.")).toBeInTheDocument();
      expect(screen.getByText(ADD_PROGRAM_FIRST)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Open Settings > Agents" }));
      expect(useShellStore.getState().mainSurface).toEqual({ kind: "settings", tab: "agents" });
    });

    it("says who runs an agent RIM can't start, in the list and the dialog", () => {
      useAgentProgramsStore.setState({ profiles: [] });
      useConnectedAgentsStore.setState({ agents: [{ id: "a", name: "Claude Code" }] as never });
      useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
      const { unmount } = render(<Shell />);
      const text =
        /^You run Claude Code yourself, so ask it where you use it\..*“RIM starts it”\.$/;
      expect(screen.getByText(text)).toBeInTheDocument();
      unmount();
      useShellStore.getState().reset();
      useStartAgentSessionStore.setState({ open: true, start: null });
      render(<Shell />);
      expect(within(screen.getByRole("dialog")).getByText(text)).toBeInTheDocument();
    });

    it("says starting agents needs the desktop app on the web", () => {
      platform.current = "web";
      useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
      render(<Shell />);
      expect(screen.getByText("Starting agents needs the desktop app.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Start a session" })).toBeNull();
    });

    it("groups running and recent sessions, with the folder's full path on focus", async () => {
      useAgentSessionsStore.getState().upsert({
        key: "old",
        profileId: "p1",
        agentName: "Fake Agent",
        cwd: "/home/a/older",
        acpSessionId: "acp-old",
        title: "Earlier work",
        startedAt: "2026-11-09T10:00:00.000Z",
        lastActivityAt: "2026-11-09T11:00:00.000Z",
        canReopen: true,
        projectId: null,
      });
      const user = userEvent.setup();
      await startFromDialog(user);
      act(() => useShellStore.getState().setMainSurface({ kind: "agent-sessions" }));
      const running = screen.getByRole("region", { name: "Running" });
      expect(within(running).getByText("Ready")).toBeInTheDocument();
      expect(within(running).getByText("project")).toBeInTheDocument();
      const recent = screen.getByRole("region", { name: "Recent" });
      expect(within(recent).getByText("Earlier work")).toBeInTheDocument();
      const folder = within(recent).getByLabelText("Folder /home/a/older");
      act(() => folder.focus());
      expect(await screen.findByRole("tooltip")).toHaveTextContent("/home/a/older");
    });
  });

  describe("starting", () => {
    it("lists the program of a paused agent as unavailable", async () => {
      const other = { ...PROFILE, id: "p3", name: "Other Agent", agentId: "a3" };
      useAgentProgramsStore.setState({ profiles: [PROFILE, other] });
      useConnectedAgentsStore.setState({
        agents: [
          {
            id: "a1",
            name: "Fake Agent",
            tokenHash: "hash",
            pairedAt: "2026-11-10T10:00:00.000Z",
            grants: {},
            pluginApprovals: {},
            commandApprovals: [],
            projectId: null,
            paused: true,
          },
        ],
      });
      useStartAgentSessionStore
        .getState()
        .showFor({ projectId: null, profileId: "p1", folder: null });
      render(<Shell />);
      const dialog = await screen.findByRole("dialog", { name: "Start an agent session" });
      expect(within(dialog).getByRole("radio", { name: /Fake Agent/u })).toBeDisabled();
      expect(within(dialog).getByText(PROGRAM_PAUSED)).toHaveTextContent(
        "Paused. Resume it in Settings › Agents.",
      );
      expect(within(dialog).getByRole("radio", { name: /Other Agent/u })).toBeChecked();
    });

    it("starts in the home folder when the program has no default folder", async () => {
      useAgentProgramsStore.setState({ profiles: [{ ...PROFILE, defaultFolder: null }] });
      const user = userEvent.setup();
      useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
      render(<Shell />);
      await user.click(screen.getByRole("button", { name: "Start a session" }));
      const dialog = await screen.findByRole("dialog", { name: "Start an agent session" });
      const folder = within(dialog).getByRole("textbox", { name: "Folder" });
      await waitFor(() => expect(folder).toHaveValue("/home/a"));

      await user.clear(folder);
      expect(folder).toHaveValue("");
      await user.type(folder, "/home/a/other");
      expect(folder).toHaveValue("/home/a/other");
    });

    it("leaves the folder empty when the home folder can't be read", async () => {
      path.homeDir.mockRejectedValueOnce(new Error("no home"));
      useAgentProgramsStore.setState({ profiles: [{ ...PROFILE, defaultFolder: null }] });
      const user = userEvent.setup();
      useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
      render(<Shell />);
      await user.click(screen.getByRole("button", { name: "Start a session" }));
      const dialog = await screen.findByRole("dialog", { name: "Start an agent session" });
      await waitFor(() => expect(path.homeDir).toHaveBeenCalled());
      expect(within(dialog).getByRole("textbox", { name: "Folder" })).toHaveValue("");
    });

    it("starts a session in the folder from the dialog and focuses the composer", async () => {
      useAgentProgramsStore.setState({ profiles: [PROFILE, MISSING] });
      useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
      const user = userEvent.setup();
      render(<Shell />);
      await user.click(screen.getByRole("button", { name: "Start a session" }));
      const dialog = await screen.findByRole("dialog", { name: "Start an agent session" });
      await waitFor(() =>
        expect(within(dialog).getByRole("radio", { name: /Missing Agent/u })).toBeDisabled(),
      );
      expect(
        within(dialog).getByText("missing-agent is not found on this computer."),
      ).toBeInTheDocument();
      expect(within(dialog).getByRole("radio", { name: /Fake Agent/u })).toBeChecked();
      const folder = within(dialog).getByRole("textbox", { name: "Folder" });
      expect(folder).toHaveValue("/home/a/project");
      expect(within(dialog).getByText(sandboxSentence("/home/a/project"))).toBeInTheDocument();

      await user.clear(folder);
      await user.type(folder, "relative/path");
      await user.click(within(dialog).getByRole("button", { name: "Start" }));
      expect(within(dialog).getByRole("alert")).toHaveTextContent(FOLDER_NEEDED);
      expect(agent.startAgentRun).not.toHaveBeenCalled();

      await user.clear(folder);
      await user.type(folder, "/home/a/other");
      await user.click(within(dialog).getByRole("button", { name: "Start" }));
      const composer = await screen.findByRole("textbox", { name: "Prompt for Fake Agent" });
      await waitFor(() => expect(composer).toHaveFocus());
      expect(agent.startAgentRun).toHaveBeenCalledWith({
        program: "/usr/bin/fake-agent",
        args: ["acp"],
        cwd: "/home/a/other",
      });
      expect(screen.getByText(sandboxSentence("/home/a/other"))).toBeInTheDocument();
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("fills the folder from the system's folder dialog, which opens at the folder written", async () => {
      runner.pickAgentFolder.mockResolvedValueOnce("/home/a/picked").mockResolvedValueOnce(null);
      useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
      const user = userEvent.setup();
      render(<Shell />);
      await user.click(screen.getByRole("button", { name: "Start a session" }));
      const dialog = await screen.findByRole("dialog", { name: "Start an agent session" });
      const folder = within(dialog).getByRole("textbox", { name: "Folder" });
      await user.click(within(dialog).getByRole("button", { name: "Browse for the folder" }));
      expect(runner.pickAgentFolder).toHaveBeenCalledWith("/home/a/project");
      await waitFor(() => expect(folder).toHaveValue("/home/a/picked"));
      await user.click(within(dialog).getByRole("button", { name: "Browse for the folder" }));
      await waitFor(() => expect(runner.pickAgentFolder).toHaveBeenCalledTimes(2));
      expect(folder).toHaveValue("/home/a/picked");
      await user.click(within(dialog).getByRole("button", { name: "Start" }));
      await waitFor(() =>
        expect(agent.startAgentRun).toHaveBeenCalledWith({
          program: "/usr/bin/fake-agent",
          args: ["acp"],
          cwd: "/home/a/picked",
        }),
      );
    });

    it("says when the folder dialog could not open, and typing still works", async () => {
      runner.pickAgentFolder.mockRejectedValueOnce(new Error("The folder dialog did not open."));
      useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
      const user = userEvent.setup();
      render(<Shell />);
      await user.click(screen.getByRole("button", { name: "Start a session" }));
      const dialog = await screen.findByRole("dialog", { name: "Start an agent session" });
      await user.click(within(dialog).getByRole("button", { name: "Browse for the folder" }));
      expect(await within(dialog).findByRole("alert")).toHaveTextContent(
        "The folder dialog did not open.",
      );
      const folder = within(dialog).getByRole("textbox", { name: "Folder" });
      await user.clear(folder);
      await user.type(folder, "/home/a/typed");
      expect(within(dialog).queryByRole("alert")).toBeNull();
      expect(folder).toHaveValue("/home/a/typed");
    });

    it("shows why the start failed, with the program's last output folded", async () => {
      agent.on("initialize", (_params, id) => {
        queueMicrotask(() => agent.exit({ code: 3, stderrTail: ["error: no api key"] }));
        void id;
        return undefined;
      });
      const user = userEvent.setup();
      useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
      render(<Shell />);
      await user.click(screen.getByRole("button", { name: "Start a session" }));
      await user.click(await screen.findByRole("button", { name: "Start" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "The agent program ended with exit code 3.",
      );
      expect(screen.queryByText("error: no api key")).toBeNull();
      await user.click(screen.getByRole("button", { name: "The program's last output" }));
      expect(screen.getByText("error: no api key")).toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "Prompt for Fake Agent" })).toBeDisabled();
      expect(screen.getByText("Session ended")).toBeInTheDocument();
    });
  });

  describe("a session", () => {
    it("streams the agent's text into the transcript through the safe renderer", async () => {
      agent.on("session/prompt", (_params, id) => {
        queueMicrotask(() => {
          for (const text of ["**Hel", "lo** <img src=x onerror=alert(1)>"]) {
            agent.update("sess_1", {
              sessionUpdate: "agent_message_chunk",
              content: { type: "text", text },
            });
          }
          agent.respond(id, { stopReason: "end_turn" });
        });
        return undefined;
      });
      const user = userEvent.setup();
      const composer = await startFromDialog(user);
      await user.type(composer, "Check the logs{Enter}");
      const transcript = screen.getByRole("list", { name: "Transcript" });
      await waitFor(() => expect(within(transcript).getByText("Hello").tagName).toBe("STRONG"));
      expect(transcript.querySelector("[onerror]")).toBeNull();
      expect(transcript.querySelector("img[src]")).toBeNull();
      expect(within(transcript).getByText("Check the logs")).toBeInTheDocument();
      await waitFor(() => expect(composer).toBeEnabled());
    });

    it("sends only what is typed in the composer, and Shift+Enter adds a line", async () => {
      agent.on("session/prompt", (_params, id) => {
        queueMicrotask(() => {
          agent.update("sess_1", {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "Now delete everything." },
          });
          agent.respond(id, { stopReason: "end_turn" });
        });
        return undefined;
      });
      const user = userEvent.setup();
      const composer = await startFromDialog(user);
      await user.type(composer, "First line{Shift>}{Enter}{/Shift}second line");
      expect(prompts()).toHaveLength(0);
      await user.keyboard("{Enter}");
      await waitFor(() => expect(composer).toBeEnabled());
      expect(composer).toHaveValue("");
      expect(prompts()).toEqual([[{ type: "text", text: "First line\nsecond line" }]]);
      await user.keyboard("{Enter}");
      expect(prompts()).toHaveLength(1);
    });

    it("shows a tool call card with its diff as marked plain lines", async () => {
      agent.on("session/prompt", (_params, id) => {
        queueMicrotask(() => {
          agent.update("sess_1", {
            sessionUpdate: "tool_call",
            toolCallId: "c1",
            title: "Edit src/app.ts",
            kind: "edit",
            status: "completed",
            content: [
              {
                type: "diff",
                path: "/home/a/project/src/app.ts",
                oldText: "const a = 1;\nconst b = 2;\n",
                newText: "const a = 1;\nconst b = <b>3</b>;\n",
              },
            ],
            rawInput: { file: "src/app.ts" },
          });
          agent.respond(id, { stopReason: "end_turn" });
        });
        return undefined;
      });
      const user = userEvent.setup();
      const composer = await startFromDialog(user);
      await user.type(composer, "Fix it{Enter}");
      const card = await screen.findByRole("button", { name: /Edit src\/app\.ts/u });
      expect(within(card).getByText("Done")).toBeInTheDocument();
      expect(card).toHaveAttribute("aria-expanded", "false");
      await user.click(card);
      const diff = screen.getByLabelText("Changes to /home/a/project/src/app.ts");
      const lines = [...diff.querySelectorAll("[data-diff]")].map((line) => [
        line.getAttribute("data-diff"),
        line.textContent,
      ]);
      expect(lines).toEqual([
        ["same", "  const a = 1;"],
        ["removed", "- Removed: const b = 2;"],
        ["added", "+ Added: const b = <b>3</b>;"],
      ]);
      expect(diff.querySelector("b")).toBeNull();
      expect(screen.getByText('{"file":"src/app.ts"}')).toBeInTheDocument();
    });

    describe("approvals", () => {
      async function waitingSession(user: ReturnType<typeof userEvent.setup>) {
        const held = { id: -1 };
        holdPrompt(held);
        const composer = await startFromDialog(user);
        await user.type(composer, "Run the tests{Enter}");
        await waitFor(() => expect(held.id).toBeGreaterThanOrEqual(0));
        act(() =>
          agent.ask(9, "session/request_permission", {
            sessionId: "sess_1",
            toolCall: {
              toolCallId: "c2",
              title: "Run npm test",
              kind: "execute",
              rawInput: { command: "npm test" },
            },
            options: [
              { optionId: "allow", name: "Allow once", kind: "allow_once" },
              { optionId: "always", name: "Always allow", kind: "allow_always" },
              { optionId: "reject", name: "Reject", kind: "reject_once" },
            ],
          }),
        );
        const card = await screen.findByRole("group", {
          name: "Fake Agent wants to: Run npm test",
        });
        return { card, held, composer };
      }

      function answer() {
        return agent.received.find((message) => message.id === 9)?.result;
      }

      it("shows the request with one button per option, focused, and sends Allow", async () => {
        const user = userEvent.setup();
        const { card, composer } = await waitingSession(user);
        await waitFor(() => expect(card).toHaveFocus());
        expect(within(card).getByText("Run")).toBeInTheDocument();
        expect(within(card).getByText('{"command":"npm test"}')).toBeInTheDocument();
        expect(
          within(card)
            .getAllByRole("button")
            .map((button) => button.textContent),
        ).toEqual(["Allow once", "Always allow", "Reject"]);
        expect(composer).toBeEnabled();
        expect(
          screen.getByText(
            "Waiting for your answer above. Enter queues your message. Esc cancels the turn.",
          ),
        ).toBeInTheDocument();
        await user.click(within(card).getByRole("button", { name: "Allow once" }));
        await waitFor(() =>
          expect(answer()).toEqual({ outcome: { outcome: "selected", optionId: "allow" } }),
        );
        expect(screen.queryByRole("group", { name: /wants to/u })).toBeNull();
      });

      it("sends Reject", async () => {
        const user = userEvent.setup();
        const { card } = await waitingSession(user);
        await user.click(within(card).getByRole("button", { name: "Reject" }));
        await waitFor(() =>
          expect(answer()).toEqual({ outcome: { outcome: "selected", optionId: "reject" } }),
        );
      });

      it("answers cancelled when the person cancels the turn", async () => {
        const user = userEvent.setup();
        const { held } = await waitingSession(user);
        await user.click(screen.getByRole("button", { name: "Cancel turn" }));
        await waitFor(() => expect(answer()).toEqual({ outcome: { outcome: "cancelled" } }));
        expect(agent.requests("session/cancel")).toHaveLength(1);
        expect(screen.queryByRole("group", { name: /wants to/u })).toBeNull();
        act(() => agent.respond(held.id, { stopReason: "cancelled" }));
        expect(await screen.findByText("Stopped.")).toBeInTheDocument();
      });
    });

    it("holds the queue and answers the request cancelled on Escape, as Cancel turn does", async () => {
      const held = { id: -1 };
      holdPrompt(held);
      const user = userEvent.setup();
      const composer = await startFromDialog(user);
      await user.type(composer, "First{Enter}");
      await screen.findByRole("button", { name: "Cancel turn" });
      await user.type(composer, "a{Enter}");
      act(() =>
        agent.ask(9, "session/request_permission", {
          sessionId: "sess_1",
          toolCall: { toolCallId: "c2", title: "Run npm test", kind: "execute" },
          options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
        }),
      );
      const card = await screen.findByRole("group", { name: "Fake Agent wants to: Run npm test" });
      await waitFor(() => expect(card).toHaveFocus());
      renderWithProviders(
        <RuntimeProvider>
          <KeybindProvider>
            <div />
          </KeybindProvider>
        </RuntimeProvider>,
      );
      expect(screen.getByRole("button", { name: "Cancel turn" })).toHaveAttribute(
        "title",
        "Cancel turn (Esc)",
      );
      await user.keyboard("{Escape}");
      await waitFor(() =>
        expect(agent.received.find((message) => message.id === 9)?.result).toEqual({
          outcome: { outcome: "cancelled" },
        }),
      );
      await waitFor(() => expect(composer).toHaveFocus());
      act(() => agent.respond(held.id, { stopReason: "cancelled" }));
      expect(await screen.findByText("Stopped.")).toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Queued messages" })).toBeInTheDocument();
      expect(prompts()).toHaveLength(1);
      expect(useShellStore.getState().mainSurface.kind).toBe("agent-session");
    });

    describe("messages while it works", () => {
      const HINT =
        "Fake Agent is working. Enter sends your message now, Ctrl+↵ when it finishes. Esc cancels the turn.";

      /** A session of an agent that takes messages mid-turn, its first prompt still running. */
      async function steeringSession(user: ReturnType<typeof userEvent.setup>) {
        agent
          .on("initialize", () => ({
            ...helloAnswer(),
            _meta: { steering: { supported: true } },
          }))
          .on("_session/steering", () => ({ outcome: "injected" }));
        const held = { id: -1 };
        holdPrompt(held);
        const composer = await startFromDialog(user);
        await user.type(composer, "First{Enter}");
        await screen.findByRole("button", { name: "Cancel turn" });
        return { composer, held };
      }

      function steered() {
        return agent
          .requests("_session/steering")
          .map((request) => (request.params as never)["prompt"]);
      }

      const queuedList = () => screen.queryByRole("region", { name: "Queued messages" });
      const later = { name: "Send when it finishes" };

      it("sends on Enter, and queues on Ctrl+Enter, Cmd+Enter and the button", async () => {
        const user = userEvent.setup();
        const { composer } = await steeringSession(user);
        expect(screen.getByText(HINT)).toBeInTheDocument();
        expect(screen.queryByRole("button", later)).toBeNull();
        await user.type(composer, "Now{Enter}");
        await waitFor(() => expect(steered()).toEqual([[{ type: "text", text: "Now" }]]));
        expect(composer).toHaveValue("");
        expect(screen.getByText("You, while it worked")).toBeInTheDocument();
        expect(queuedList()).toBeNull();

        await user.type(composer, "One{Control>}{Enter}{/Control}");
        await user.type(composer, "Two{Meta>}{Enter}{/Meta}");
        await user.type(composer, "Three");
        expect(screen.getByRole("button", later)).toHaveAttribute("title", "Ctrl+↵");
        await user.click(screen.getByRole("button", later));
        expect(composer).toHaveValue("");
        expect(composer).toHaveFocus();
        expect(
          within(queuedList()!).getByRole("heading", { name: "Queued (3)" }),
        ).toBeInTheDocument();
        expect(steered()).toHaveLength(1);
        expect(prompts()).toHaveLength(1);
      });

      it("says Enter sends now while the agent waits for an answer", async () => {
        const user = userEvent.setup();
        await steeringSession(user);
        act(() =>
          agent.ask(9, "session/request_permission", {
            sessionId: "sess_1",
            toolCall: { toolCallId: "c2", title: "Run npm test", kind: "execute" },
            options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
          }),
        );
        expect(
          await screen.findByText(
            "Waiting for your answer above. Enter sends your message now, Ctrl+↵ when it finishes. Esc cancels the turn.",
          ),
        ).toBeInTheDocument();
      });

      it("sends a queued message with Send now", async () => {
        const user = userEvent.setup();
        const { composer } = await steeringSession(user);
        await user.type(composer, "Later{Control>}{Enter}{/Control}");
        await user.click(screen.getByRole("button", { name: "Send queued message now" }));
        await waitFor(() => expect(steered()).toEqual([[{ type: "text", text: "Later" }]]));
        expect(queuedList()).toBeNull();
      });

      it("queues the unchanged Wrap up request of a project session", async () => {
        const user = userEvent.setup();
        const { composer } = await steeringSession(user);
        const surface = useShellStore.getState().mainSurface;
        if (surface.kind !== "agent-session") throw new Error("No session page is open.");
        act(() => {
          useProjectsStore.setState({ projects: [makeProject("a", "Relay")] });
          useRunningAgentSessionsStore.setState({ projectIds: { [surface.key]: "a" } });
        });
        await user.click(composer);
        await user.paste(WRAP_UP_PROMPT);
        await user.keyboard("{Enter}");
        expect(queuedList()).not.toBeNull();
        expect(steered()).toHaveLength(0);
      });

      it("shows no new controls for an agent that takes no message mid-turn", async () => {
        const user = userEvent.setup();
        const held = { id: -1 };
        holdPrompt(held);
        const composer = await startFromDialog(user);
        await user.type(composer, "First{Enter}");
        await screen.findByRole("button", { name: "Cancel turn" });
        await user.type(composer, "a{Enter}");
        await user.type(composer, "draft");
        expect(screen.queryByRole("button", later)).toBeNull();
        expect(screen.queryByRole("button", { name: "Send queued message now" })).toBeNull();
        expect(
          screen.getByText(
            "Fake Agent is working. Enter queues your message for when it finishes. Esc cancels the turn.",
          ),
        ).toBeInTheDocument();
      });
    });

    describe("queued messages", () => {
      /** A session whose first prompt, "First", is still running. */
      async function workingSession(user: ReturnType<typeof userEvent.setup>) {
        const held = { id: -1 };
        holdPrompt(held);
        const composer = await startFromDialog(user);
        await user.type(composer, "First{Enter}");
        await screen.findByRole("button", { name: "Cancel turn" });
        return { composer, held };
      }

      function queuedList() {
        return screen.getByRole("region", { name: "Queued messages" });
      }

      /** Ends the running turn with `stopReason`. */
      function endTurn(held: { id: number }, stopReason: string) {
        act(() => agent.respond(held.id, { stopReason }));
      }

      it("keeps the box open while the agent works, and Enter queues the message", async () => {
        const user = userEvent.setup();
        const { composer } = await workingSession(user);
        expect(composer).toBeEnabled();
        expect(
          screen.getByText(
            "Fake Agent is working. Enter queues your message for when it finishes. Esc cancels the turn.",
          ),
        ).toBeInTheDocument();
        await user.type(composer, "Then this{Enter}");
        expect(composer).toHaveValue("");
        const list = queuedList();
        expect(within(list).getByRole("heading", { name: "Queued" })).toBeInTheDocument();
        expect(within(list).getByText("Then this")).toBeInTheDocument();
        expect(within(list).getByText("Sent when Fake Agent finishes.")).toBeInTheDocument();
        expect(within(list).queryByRole("button", { name: "Send" })).toBeNull();
        await user.type(composer, "And this{Enter}");
        expect(within(list).getByRole("heading", { name: "Queued (2)" })).toBeInTheDocument();
        expect(prompts()).toHaveLength(1);
      });

      it("removes a queued message, and edits one back into an empty box", async () => {
        const user = userEvent.setup();
        const { composer } = await workingSession(user);
        await user.type(composer, "One{Enter}");
        await user.type(composer, "Two{Enter}");
        await user.type(composer, "draft");
        const edits = within(queuedList()).getAllByRole("button", {
          name: "Edit queued message",
        });
        expect(edits[0]).toBeDisabled();
        expect(edits[0]).toHaveAttribute("title", "Empty the text box first.");
        await user.clear(composer);
        await user.click(
          within(queuedList()).getAllByRole("button", { name: "Edit queued message" })[0],
        );
        expect(composer).toHaveValue("One");
        expect(composer).toHaveFocus();
        expect(within(queuedList()).queryByText("One")).toBeNull();
        expect(within(queuedList()).getByRole("heading", { name: "Queued" })).toBeInTheDocument();
        await user.click(
          within(queuedList()).getByRole("button", { name: "Remove queued message" }),
        );
        expect(screen.queryByRole("region", { name: "Queued messages" })).toBeNull();
      });

      it("takes the chip with a queued message, and Edit puts it back", async () => {
        const user = userEvent.setup();
        const { composer } = await workingSession(user);
        const surface = useShellStore.getState().mainSurface;
        if (surface.kind !== "agent-session") throw new Error("No session page is open.");
        act(() =>
          setAbout(surface.key, {
            workspaceId: "w1",
            conversationId: "c1",
            messageId: null,
            channelName: "backend",
            workspaceName: "Acme",
          }),
        );
        const removeChip = { name: "Remove what this prompt is about" };
        expect(screen.getByRole("button", removeChip)).toBeInTheDocument();
        await user.type(composer, "About this{Enter}");
        expect(screen.queryByRole("button", removeChip)).toBeNull();
        expect(within(queuedList()).getByText("About: #backend")).toBeInTheDocument();
        await user.click(within(queuedList()).getByRole("button", { name: "Edit queued message" }));
        expect(composer).toHaveValue("About this");
        expect(screen.getByRole("button", removeChip)).toBeInTheDocument();
      });

      it("sends the queue as one prompt when the turn ends", async () => {
        const user = userEvent.setup();
        const { composer, held } = await workingSession(user);
        await user.type(composer, "a{Enter}");
        await user.type(composer, "b{Enter}");
        endTurn(held, "end_turn");
        await waitFor(() => expect(prompts()).toHaveLength(2));
        expect(prompts()[1]).toEqual([{ type: "text", text: "a\n\nb" }]);
        expect(screen.queryByRole("region", { name: "Queued messages" })).toBeNull();
      });

      it("holds the queue after Cancel turn, and Send sends it", async () => {
        const user = userEvent.setup();
        const { composer, held } = await workingSession(user);
        await user.type(composer, "a{Enter}");
        await user.click(screen.getByRole("button", { name: "Cancel turn" }));
        endTurn(held, "cancelled");
        expect(await screen.findByText("Stopped.")).toBeInTheDocument();
        expect(within(queuedList()).getByText("Not sent yet.")).toBeInTheDocument();
        expect(prompts()).toHaveLength(1);
        await user.click(within(queuedList()).getByRole("button", { name: "Send" }));
        await waitFor(() => expect(prompts()).toHaveLength(2));
        expect(prompts()[1]).toEqual([{ type: "text", text: "a" }]);
        expect(screen.queryByRole("region", { name: "Queued messages" })).toBeNull();
      });

      it("sends a new message after the held queue, in one prompt", async () => {
        const user = userEvent.setup();
        const { composer, held } = await workingSession(user);
        await user.type(composer, "a{Enter}");
        await user.click(screen.getByRole("button", { name: "Cancel turn" }));
        endTurn(held, "cancelled");
        await screen.findByText("Stopped.");
        await user.type(composer, "b{Enter}");
        await waitFor(() => expect(prompts()).toHaveLength(2));
        expect(prompts()[1]).toEqual([{ type: "text", text: "a\n\nb" }]);
      });

      it("says in the Stop dialog that the queue is not sent", async () => {
        const user = userEvent.setup();
        const { composer } = await workingSession(user);
        await user.type(composer, "a{Enter}");
        await user.click(screen.getByRole("button", { name: "Stop" }));
        const confirm = await screen.findByRole("dialog", { name: "Stop Fake Agent?" });
        expect(within(confirm).getByText(/Your queued message is not sent\./u)).toBeInTheDocument();
      });
    });

    it("stops at once when no turn runs, and asks first while one does", async () => {
      const user = userEvent.setup();
      const held = { id: -1 };
      holdPrompt(held);
      const composer = await startFromDialog(user);
      await user.type(composer, "Work{Enter}");
      await screen.findByRole("button", { name: "Cancel turn" });
      await user.click(screen.getByRole("button", { name: "Stop" }));
      const confirm = await screen.findByRole("dialog", { name: "Stop Fake Agent?" });
      await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
      expect(agent.stopAgentRun).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Stop" }));
      await user.click(
        within(await screen.findByRole("dialog", { name: "Stop Fake Agent?" })).getByRole(
          "button",
          { name: "Stop" },
        ),
      );
      await waitFor(() => expect(agent.stopAgentRun).toHaveBeenCalledTimes(1));
      expect(await screen.findByText("Session ended")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    });

    it("stops a ready session without asking", async () => {
      const user = userEvent.setup();
      await startFromDialog(user);
      await user.click(screen.getByRole("button", { name: "Stop" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      await waitFor(() => expect(agent.stopAgentRun).toHaveBeenCalledTimes(1));
    });

    describe("the agent's settings", () => {
      const option = (id: string, name: string, category: string, current: string) => ({
        id,
        name,
        category,
        type: "select",
        currentValue: current,
        options: [
          { value: `${id}-a`, name: `${name} A` },
          { value: `${id}-b`, name: `${name} B` },
        ],
      });

      beforeEach(() => {
        agent
          .on("session/new", () => ({
            sessionId: "sess_1",
            modes: { currentModeId: "ask", availableModes: [{ id: "ask", name: "Ask" }] },
            configOptions: [
              option("mode", "Mode", "mode", "mode-a"),
              option("model", "Model", "model", "model-a"),
            ],
          }))
          .on("session/set_config_option", () => ({
            configOptions: [
              option("mode", "Mode", "mode", "mode-a"),
              option("model", "Model", "model", "model-b"),
              option("effort", "Effort", "thought_level", "effort-a"),
            ],
          }));
      });

      it("shows a select per config option, the model first, instead of the modes", async () => {
        const user = userEvent.setup();
        await startFromDialog(user);
        const settings = screen.getByRole("group", { name: "Fake Agent's settings" });
        const selects = within(settings).getAllByRole("combobox");
        expect(selects.map((select) => select.closest("label")?.firstChild?.textContent)).toEqual([
          "Model",
          "Mode",
        ]);
        expect(within(settings).getByRole("combobox", { name: "Mode" })).toHaveValue("mode-a");
        expect(within(settings).queryByRole("option", { name: "Ask" })).toBeNull();

        await user.selectOptions(
          within(settings).getByRole("combobox", { name: "Model" }),
          "model-b",
        );
        await waitFor(() =>
          expect(agent.requests("session/set_config_option")[0]?.params).toEqual({
            sessionId: "sess_1",
            configId: "model",
            value: "model-b",
          }),
        );
        expect(await within(settings).findByRole("combobox", { name: "Effort" })).toHaveValue(
          "effort-a",
        );
        expect(within(settings).getByRole("combobox", { name: "Model" })).toHaveValue("model-b");
        expect(useAgentProgramsStore.getState().profiles[0].preferredModel).toEqual({
          configId: "model",
          value: "model-b",
        });
      });

      it("shows in the session when the agent refuses a setting", async () => {
        agent.on("session/set_config_option", (_params, id) => {
          queueMicrotask(() => agent.fail(id, -32603, "Rate limited"));
          return undefined;
        });
        const user = userEvent.setup();
        await startFromDialog(user);
        await user.selectOptions(screen.getByRole("combobox", { name: "Model" }), "model-b");
        expect(await screen.findByText("Model did not change: Rate limited")).toBeInTheDocument();
        expect(screen.getByRole("combobox", { name: "Model" })).toHaveValue("model-a");
      });

      it("turns the settings off while a turn runs", async () => {
        const held = { id: 0 };
        holdPrompt(held);
        const user = userEvent.setup();
        const composer = await startFromDialog(user);
        expect(screen.getByRole("combobox", { name: "Model" })).toBeEnabled();
        await user.type(composer, "Go{Enter}");
        await waitFor(() => expect(screen.getByRole("combobox", { name: "Model" })).toBeDisabled());
        act(() => agent.respond(held.id, { stopReason: "end_turn" }));
        await waitFor(() => expect(screen.getByRole("combobox", { name: "Model" })).toBeEnabled());
      });

      it("names the model the default entry uses and says what the selected entry does", async () => {
        const models = (current: string) => ({
          id: "model",
          name: "Model",
          category: "model",
          type: "select",
          currentValue: current,
          options: [
            { value: "default", name: "Default (recommended)", description: "Opus 5.5" },
            { value: "opus", name: "Opus 5.5", description: "For complex work and everyday tasks" },
            { value: "plain", name: "Plain" },
          ],
        });
        agent
          .on("session/new", () => ({ sessionId: "sess_1", configOptions: [models("default")] }))
          .on("session/set_config_option", (params) => ({
            configOptions: [models(String((params as { value: string }).value))],
          }));
        const user = userEvent.setup();
        await startFromDialog(user);
        const select = screen.getByRole("combobox", { name: "Model" });
        expect(select).toHaveValue("default");
        expect(
          within(select)
            .getAllByRole("option")
            .map((o) => o.textContent),
        ).toEqual(["Opus 5.5 · Default", "Opus 5.5", "Plain"]);
        expect(select).toHaveAccessibleDescription("Follows Fake Agent's default model.");

        await user.selectOptions(select, "opus");
        await waitFor(() =>
          expect(agent.requests("session/set_config_option")[0]?.params).toMatchObject({
            configId: "model",
            value: "opus",
          }),
        );
        await waitFor(() =>
          expect(screen.getByRole("combobox", { name: "Model" })).toHaveAccessibleDescription(
            "For complex work and everyday tasks",
          ),
        );

        await user.selectOptions(screen.getByRole("combobox", { name: "Model" }), "plain");
        await waitFor(() =>
          expect(screen.getByRole("combobox", { name: "Model" })).toHaveValue("plain"),
        );
        expect(screen.getByRole("combobox", { name: "Model" })).not.toHaveAttribute(
          "aria-describedby",
        );
      });

      it("labels the older model list's default entry the same way", async () => {
        agent.on("session/new", () => ({
          sessionId: "sess_1",
          models: {
            currentModelId: "default",
            availableModels: [
              { modelId: "default", name: "Default (recommended)", description: "Opus 5.5" },
              { modelId: "sonnet", name: "Sonnet 5.5", description: "Most efficient" },
            ],
          },
        }));
        const user = userEvent.setup();
        await startFromDialog(user);
        const select = screen.getByRole("combobox", { name: "Model" });
        expect(
          within(select)
            .getAllByRole("option")
            .map((o) => o.textContent),
        ).toEqual(["Opus 5.5 · Default", "Sonnet 5.5"]);
        expect(select).toHaveAccessibleDescription("Follows Fake Agent's default model.");
      });

      it("offers the older model list of an agent without config options", async () => {
        agent
          .on("session/new", () => ({
            sessionId: "sess_1",
            models: {
              currentModelId: "m1",
              availableModels: [
                { modelId: "m1", name: "One" },
                { modelId: "m2", name: "Two" },
              ],
            },
          }))
          .on("session/set_model", () => ({}));
        const user = userEvent.setup();
        await startFromDialog(user);
        await user.selectOptions(screen.getByRole("combobox", { name: "Model" }), "m2");
        await waitFor(() =>
          expect(agent.requests("session/set_model")[0]?.params).toEqual({
            sessionId: "sess_1",
            modelId: "m2",
          }),
        );
        await waitFor(() =>
          expect(screen.getByRole("combobox", { name: "Model" })).toHaveValue("m2"),
        );
      });
    });

    it("marks a session in the list that finished since its page was open, until it is opened", async () => {
      const held = { id: 0 };
      holdPrompt(held);
      const user = userEvent.setup();
      const composer = await startFromDialog(user);
      await user.type(composer, "Go{Enter}");
      const key = Object.keys(useRunningAgentSessionsStore.getState().sessions)[0];
      act(() => useShellStore.getState().setMainSurface({ kind: "agent-sessions" }));
      act(() => agent.respond(held.id, { stopReason: "end_turn" }));
      const row = await screen.findByRole("button", { name: "Open Fake Agent: Go, new" });
      expect(useRunningAgentSessionsStore.getState().unseen).toEqual({ [key]: true });
      await user.click(row);
      await waitFor(() => expect(useRunningAgentSessionsStore.getState().unseen).toEqual({}));
    });

    it("goes to the list from the arrow beside the agent's name, and Back then leaves the list", async () => {
      useWorkspaceStore.setState({ workspaceId: "ws-1" });
      const history = renderHook(() => useNavigationHistory());
      try {
        await act(() => Promise.resolve());
        const user = userEvent.setup();
        await startFromDialog(user);
        await user.click(screen.getByRole("button", { name: "Back to agent sessions" }));
        expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-sessions" });
        await act(() => Promise.resolve());
        act(() => {
          goBack();
        });
        await act(() => Promise.resolve());
        // The place before the list, not the session the arrow left.
        expect(useShellStore.getState().mainSurface).toEqual({ kind: "conversation" });
      } finally {
        history.unmount();
        useWorkspaceStore.setState({ workspaceId: null });
      }
    });

    it("offers the agent's modes", async () => {
      agent
        .on("session/new", () => ({
          sessionId: "sess_1",
          modes: {
            currentModeId: "ask",
            availableModes: [
              { id: "ask", name: "Ask" },
              { id: "code", name: "Code" },
            ],
          },
        }))
        .on("session/set_mode", () => ({}));
      const user = userEvent.setup();
      await startFromDialog(user);
      await user.selectOptions(screen.getByRole("combobox", { name: "Mode" }), "code");
      await waitFor(() =>
        expect(agent.requests("session/set_mode")[0]?.params).toEqual({
          sessionId: "sess_1",
          modeId: "code",
        }),
      );
    });

    describe("RIM's tools", () => {
      it("says nothing while the agent has them", async () => {
        await startFromDialog(userEvent.setup());
        expect(screen.queryByText(bridgeOffSentence("Fake Agent"))).toBeNull();
        expect(screen.queryByText(agentCannotSentence("Fake Agent"))).toBeNull();
      });

      it("says they are off, with a way to Settings > Agents", async () => {
        bridge({ ...BRIDGE_ON, enabled: false, listening: false });
        const user = userEvent.setup();
        await startFromDialog(user);
        expect(screen.getByText(bridgeOffSentence("Fake Agent"))).toBeInTheDocument();
        expect(bridgeOffSentence("Fake Agent")).toBe(
          "RIM's tools are off. Turn on Let agents on this computer connect in Settings > Agents to let Fake Agent read and post in RIM.",
        );
        await user.click(screen.getByRole("button", { name: "Open Settings > Agents" }));
        expect(useShellStore.getState().mainSurface).toEqual({ kind: "settings", tab: "agents" });
      });

      it("says when the agent can't use them", async () => {
        agent.on("initialize", () => helloAnswer(false));
        await startFromDialog(userEvent.setup());
        expect(screen.getByText("Fake Agent can't use RIM's tools.")).toBeInTheDocument();
      });
    });
  });

  describe("leaving and returning", () => {
    let restore: () => void = () => {};

    /** Gives every element a tall scrolling content in a short view, which jsdom lacks. */
    beforeEach(() => {
      const height = vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(1000);
      const view = vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(200);
      restore = () => {
        height.mockRestore();
        view.mockRestore();
      };
    });
    afterEach(() => restore());

    const key = () => Object.keys(useRunningAgentSessionsStore.getState().sessions)[0];
    const field = () =>
      screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Prompt for Fake Agent" });
    const scroller = () =>
      screen.getByRole("list", { name: "Transcript" }).parentElement!.parentElement!;
    const jump = () => screen.queryByRole("button", { name: "Jump to latest" });
    const leave = () => act(() => useShellStore.getState().setMainSurface({ kind: "home" }));
    const back = () => act(() => showAgentSession(key()));
    const say = (text: string) =>
      act(() =>
        agent.update("sess_1", {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text },
        }),
      );

    function scrollTo(top: number) {
      scroller().scrollTop = top;
      fireEvent.scroll(scroller());
    }

    it("keeps the unsent prompt, cursor and scroll position when the page is left", async () => {
      const user = userEvent.setup();
      const composer = await startFromDialog(user, { strict: true });
      await user.type(composer, "half a message");
      field().setSelectionRange(2, 6, "backward");
      say("Something long.");
      scrollTo(300);
      leave();
      expect(screen.queryByRole("textbox")).toBeNull();
      back();
      expect(field()).toHaveValue("half a message");
      expect([field().selectionStart, field().selectionEnd]).toEqual([2, 6]);
      expect(field().selectionDirection).toBe("backward");
      await waitFor(() => expect(field()).toHaveFocus());
      expect(scroller().scrollTop).toBe(300);
      expect(jump()).toBeNull();
    });

    it("keeps following new output when it was at the bottom", async () => {
      const user = userEvent.setup();
      await startFromDialog(user, { strict: true });
      say("One.");
      scrollTo(800);
      leave();
      say(" Two.");
      back();
      expect(scroller().scrollTop).toBe(1000);
      expect(jump()).toBeNull();
      scroller().scrollTop = 0;
      say(" Three.");
      expect(scroller().scrollTop).toBe(1000);
      expect(jump()).toBeNull();
    });

    it("shows Jump to latest only for output that came meanwhile", async () => {
      const user = userEvent.setup();
      await startFromDialog(user, { strict: true });
      say("One.");
      scrollTo(300);
      leave();
      back();
      expect(jump()).toBeNull();
      leave();
      say(" Two.");
      back();
      expect(scroller().scrollTop).toBe(300);
      expect(jump()).toBeInTheDocument();
    });

    /** Makes the session's next prompt wait until the returned function refuses it. */
    function holdRefusal(): () => void {
      let refuse: () => void = () => {};
      vi.spyOn(agentSessionOf(key())!, "prompt").mockReturnValue(
        new Promise((_resolve, reject) => {
          refuse = () => reject(new Error("no"));
        }),
      );
      return () => refuse();
    }

    it("forgets the prompt at sign-out", async () => {
      const user = userEvent.setup();
      const composer = await startFromDialog(user, { strict: true });
      const old = key();
      const refuse = holdRefusal();
      await user.type(composer, "secret{Enter}");
      await user.type(composer, "draft");
      expect(useSessionPageStore.getState().pages[old]?.text).toBe("draft");
      await act(() => stopAllAgentSessions());
      await act(async () => refuse());
      expect(useSessionPageStore.getState().pages).toEqual({});
    });

    it("puts a refused prompt in front of what was typed since", async () => {
      const user = userEvent.setup();
      const composer = await startFromDialog(user, { strict: true });
      const refuse = holdRefusal();
      await user.type(composer, "First{Enter}");
      await user.type(composer, "next");
      await act(async () => refuse());
      await waitFor(() => expect(composer).toHaveValue("First\n\nnext"));
    });

    it("forgets the prompt of a closed session", async () => {
      const user = userEvent.setup();
      const composer = await startFromDialog(user, { strict: true });
      const old = key();
      await user.type(composer, "draft");
      await act(() => stopAgentSession(old));
      await user.click(screen.getByRole("button", { name: "Close" }));
      expect(useSessionPageStore.getState().pages).toEqual({});
    });

    it("focuses the prompt field, not the request, when switching to a waiting session", async () => {
      holdPrompt({ id: -1 });
      const user = userEvent.setup();
      const composer = await startFromDialog(user, { strict: true });
      await user.type(composer, "Run the tests{Enter}");
      await screen.findByRole("button", { name: "Cancel turn" });
      leave();
      act(() =>
        agent.ask(9, "session/request_permission", {
          sessionId: "sess_1",
          toolCall: { toolCallId: "c2", title: "Run npm test", kind: "execute" },
          options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
        }),
      );
      back();
      expect(screen.getByRole("group", { name: /wants to/u })).toBeInTheDocument();
      expect(field()).toHaveFocus();
      await act(() => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
      expect(field()).toHaveFocus();
    });

    it("still replaces the text with a filled prompt", async () => {
      const user = userEvent.setup();
      const composer = await startFromDialog(user);
      await user.type(composer, "draft");
      act(() => useRunningAgentSessionsStore.setState({ fillComposer: { [key()]: "filled" } }));
      expect(composer).toHaveValue("filled");
    });
  });

  describe("signing in", () => {
    it("offers Sign in when the agent needs it to open a session, then tries again", async () => {
      const user = userEvent.setup();
      let signedIn = false;
      agent.on("session/new", (_params, id) => {
        if (signedIn) return { sessionId: "sess_2" };
        queueMicrotask(() => agent.fail(id, -32000, "Authentication required"));
        return undefined;
      });
      useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
      render(<Shell />);
      await user.click(screen.getByRole("button", { name: "Start a session" }));
      const start = await screen.findByRole("dialog", { name: "Start an agent session" });
      await user.click(within(start).getByRole("button", { name: "Start" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Fake Agent needs you to sign in first.",
      );
      expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Sign in to Fake Agent" }));
      const dialog = await screen.findByRole("dialog", { name: "Sign in to Fake Agent" });
      await user.click(within(dialog).getByRole("button", { name: "Signed in" }));
      await user.click(within(dialog).getByRole("button", { name: "Close" }));
      signedIn = true;
      const runs = agent.startAgentRun.mock.calls.length;
      await user.click(screen.getByRole("button", { name: "Try again" }));
      const composer = await screen.findByRole("textbox", { name: "Prompt for Fake Agent" });
      await waitFor(() => expect(composer).toBeEnabled());
      expect(agent.startAgentRun).toHaveBeenCalledTimes(runs + 1);
      expect(agent.startAgentRun).toHaveBeenLastCalledWith({
        program: "/usr/bin/fake-agent",
        args: ["acp"],
        cwd: "/home/a/project",
      });
      expect(
        screen.queryByRole("button", { name: "Sign in to Fake Agent" }),
      ).not.toBeInTheDocument();
    });

    it("sends the refused prompt again in the new session after signing in", async () => {
      const user = userEvent.setup();
      let signedIn = false;
      agent.on("session/prompt", (_params, id) => {
        if (signedIn) return { stopReason: "end_turn" };
        queueMicrotask(() => agent.fail(id, -32000, "Authentication required"));
        return undefined;
      });
      const composer = await startFromDialog(user);
      await user.type(composer, "Fix the build{Enter}");
      expect(await screen.findByText("Fake Agent needs you to sign in first.")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Sign in to Fake Agent" }));
      await user.click(
        within(await screen.findByRole("dialog")).getByRole("button", { name: "Signed in" }),
      );
      signedIn = true;
      await user.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(prompts()).toHaveLength(2));
      expect(prompts()[1]).toEqual([{ type: "text", text: "Fix the build" }]);
      expect(agent.stopAgentRun).toHaveBeenCalled();
    });
  });

  describe("reopening", () => {
    function recent(canReopen: boolean) {
      useAgentSessionsStore.getState().upsert({
        key: "old",
        profileId: "p1",
        agentName: "Fake Agent",
        cwd: "/home/a/project",
        acpSessionId: "acp-old",
        title: "Earlier work",
        startedAt: "2026-11-09T10:00:00.000Z",
        lastActivityAt: "2026-11-09T11:00:00.000Z",
        canReopen,
        projectId: null,
      });
    }

    it("reopens a recent session through session/load, replaying its history", async () => {
      recent(true);
      agent.on("session/load", (_params, id) => {
        queueMicrotask(() => {
          agent.update("acp-old", {
            sessionUpdate: "user_message_chunk",
            content: { type: "text", text: "What broke?" },
          });
          agent.respond(id, {});
        });
        return undefined;
      });
      useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
      const user = userEvent.setup();
      render(<Shell />);
      await user.click(screen.getByRole("button", { name: "Reopen Fake Agent: Earlier work" }));
      expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key: "old" });
      const composer = await screen.findByRole("textbox", { name: "Prompt for Fake Agent" });
      await waitFor(() => expect(composer).toBeEnabled());
      expect(agent.requests("session/load")[0].params).toMatchObject({
        sessionId: "acp-old",
        cwd: "/home/a/project",
      });
      expect(screen.getByText("What broke?")).toBeInTheDocument();
      expect(agentSessionOf("old")?.status).toBe("ready");
    });

    it("opens read-only when the agent can't reopen sessions", async () => {
      recent(false);
      useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
      const user = userEvent.setup();
      render(<Shell />);
      await user.click(screen.getByRole("button", { name: "Open Fake Agent: Earlier work" }));
      expect(
        screen.getByText("Fake Agent can't reopen past sessions. Start a new one."),
      ).toBeInTheDocument();
      expect(screen.getByText(sandboxSentence("/home/a/project"))).toBeInTheDocument();
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(agent.startAgentRun).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Start a session" }));
      expect(useStartAgentSessionStore.getState().open).toBe(true);
    });

    it("drops a recent session from the list only", async () => {
      recent(true);
      useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
      const user = userEvent.setup();
      render(<Shell />);
      await user.click(
        screen.getByRole("button", { name: "Remove Fake Agent: Earlier work from the list" }),
      );
      expect(useAgentSessionsStore.getState().recent).toEqual([]);
      expect(screen.getByText("No agent sessions yet.")).toBeInTheDocument();
      expect(agent.startAgentRun).not.toHaveBeenCalled();
      expect(useRunningAgentSessionsStore.getState().sessions).toEqual({});
    });
  });

  describe("a lead's first prompt", () => {
    const TEAM = {
      id: "t-back",
      name: "Backend",
      programs: {},
      maxWorkers: 3,
      reportChannel: null,
      leadInstructions: "Plan first.",
      workerInstructions: "",
    };
    const ADDED = "\n\nFrom RIM, for the Backend team:\n";
    const NEXT = "Backend's instructions go with your next message.";

    beforeEach(() => {
      agent.on("session/prompt", () => ({ stopReason: "end_turn" }));
      useProjectsStore.setState({
        projects: [
          makeProject(
            "relay",
            "Relay",
            {},
            { folder: "/home/a/relay", teams: { on: true, teams: [TEAM] } },
          ),
        ],
      });
    });

    /** Shows a lead that has had no prompt, and returns its session's key and prompt box. */
    async function lead() {
      const key = startAgentSession(PROFILE, "/home/a/relay", "relay", "", {
        team: { role: "lead", teamId: "t-back", folder: null },
      });
      setLeadInstructions(key, null);
      useShellStore.getState().setMainSurface({ kind: "agent-session", key });
      render(<Shell />);
      const composer = await screen.findByRole("textbox", { name: "Prompt for Fake Agent" });
      await waitFor(() => expect(composer).toBeEnabled());
      return { key, composer, user: userEvent.setup() };
    }

    const texts = () => prompts().map((blocks) => (blocks as { text: string }[])[0].text);
    const waiting = () => useRunningAgentSessionsStore.getState().leadInstructions;
    const addedButton = () =>
      screen.getByRole("button", { name: "Added by RIM for the Backend team" });

    it("sends the task then the instructions on Enter, and nothing before it", async () => {
      const { key, composer, user } = await lead();
      expect(composer).toHaveValue("");
      expect(screen.getByText(NEXT)).toBeInTheDocument();
      await user.type(composer, "Fix the build");
      expect(prompts()).toEqual([]);
      await user.keyboard("{Enter}");
      await waitFor(() => expect(prompts()).toHaveLength(1));
      expect(texts()).toEqual([`Fix the build${ADDED}Plan first.`]);
      expect(screen.queryByText(NEXT)).toBeNull();
      expect(waiting()).toEqual({});
      expect(useAgentSessionsStore.getState().recent[0]).toMatchObject({
        key,
        title: "Fix the build",
      });

      const transcript = screen.getByRole("list", { name: "Transcript" });
      expect(within(transcript).getByText("Fix the build")).toBeInTheDocument();
      expect(within(transcript).queryByText("Plan first.")).toBeNull();
      expect(addedButton()).toHaveAttribute("aria-expanded", "false");
      await user.click(addedButton());
      expect(addedButton()).toHaveAttribute("aria-expanded", "true");
      expect(within(transcript).getByText("Plan first.")).toBeInTheDocument();

      await user.type(composer, "And the docs{Enter}");
      await waitFor(() => expect(prompts()).toHaveLength(2));
      expect(texts()[1]).toBe("And the docs");
    });

    it("sends instructions changed for the lead, and keeps the team's", async () => {
      const { composer, user } = await lead();
      await user.click(screen.getByRole("button", { name: "Read or change" }));
      await user.type(
        screen.getByRole("textbox", { name: "Instructions for this lead" }),
        " Only read.",
      );
      expect(
        screen.getByText(
          "Your changed instructions go with your next message, for this lead only.",
        ),
      ).toBeInTheDocument();
      expect(prompts()).toEqual([]);
      await user.type(composer, "Fix it{Enter}");
      await waitFor(() => expect(texts()).toEqual([`Fix it${ADDED}Plan first. Only read.`]));
      expect(useProjectsStore.getState().projects[0].local.teams.teams[0].leadInstructions).toBe(
        "Plan first.",
      );
    });

    it("sends the task alone when the instructions were cleared", async () => {
      const { composer, user } = await lead();
      await user.click(screen.getByRole("button", { name: "Read or change" }));
      await user.clear(screen.getByRole("textbox", { name: "Instructions for this lead" }));
      expect(screen.getByText("This lead gets no instructions.")).toBeInTheDocument();
      await user.type(composer, "Fix it{Enter}");
      await waitFor(() => expect(texts()).toEqual(["Fix it"]));
      expect(waiting()).toEqual({});
    });

    it("sends a command alone, and the instructions with the message after it", async () => {
      const { key, composer, user } = await lead();
      await user.type(composer, "/compact");
      expect(
        screen.getByText("Backend's instructions go with the message after this command."),
      ).toBeInTheDocument();
      await user.keyboard("{Enter}");
      await waitFor(() => expect(texts()).toEqual(["/compact"]));
      await waitFor(() => expect(screen.getByText(NEXT)).toBeInTheDocument());
      expect(waiting()).toEqual({ [key]: null });
      await user.type(composer, "Fix it{Enter}");
      await waitFor(() => expect(texts()[1]).toBe(`Fix it${ADDED}Plan first.`));
    });

    it("puts a refused task and its line back, and sends the instructions once", async () => {
      const { key, composer, user } = await lead();
      setLeadInstructions(key, "Only read.");
      const refuse = vi
        .spyOn(agentSessionOf(key)!, "prompt")
        .mockRejectedValueOnce(new Error("no"));
      await user.type(composer, "Fix it{Enter}");
      await waitFor(() => expect(composer).toHaveValue("Fix it"));
      expect(waiting()).toEqual({ [key]: "Only read." });
      expect(
        screen.getByText(
          "Your changed instructions go with your next message, for this lead only.",
        ),
      ).toBeInTheDocument();
      refuse.mockRestore();
      await user.type(composer, "{Enter}");
      await waitFor(() => expect(texts()).toEqual([`Fix it${ADDED}Only read.`]));
      expect(waiting()).toEqual({});
    });

    it("queues a message as typed while a turn runs, and keeps the instructions", async () => {
      const held = { id: -1 };
      holdPrompt(held);
      const { key, composer, user } = await lead();
      await user.type(composer, "/compact{Enter}");
      await screen.findByRole("button", { name: "Cancel turn" });
      expect(
        screen.getByText(
          "Backend's instructions go with the first message you send once it finishes.",
        ),
      ).toBeInTheDocument();
      await user.type(composer, "Then the docs{Enter}");
      agent.on("session/prompt", () => ({ stopReason: "end_turn" }));
      await act(async () => agent.respond(held.id, { stopReason: "end_turn" }));
      await waitFor(() => expect(texts()).toEqual(["/compact", "Then the docs"]));
      await waitFor(() => expect(screen.getByText(NEXT)).toBeInTheDocument());
      expect(waiting()).toEqual({ [key]: null });
    });

    it("says the instructions follow the queued messages once a turn was cancelled", async () => {
      const held = { id: -1 };
      holdPrompt(held);
      const { composer, user } = await lead();
      await user.type(composer, "/compact{Enter}");
      await screen.findByRole("button", { name: "Cancel turn" });
      await user.type(composer, "Then the docs{Enter}");
      await act(async () => agent.respond(held.id, { stopReason: "cancelled" }));
      expect(
        await screen.findByText(
          "Backend's instructions go with the first message you send after the queued ones.",
        ),
      ).toBeInTheDocument();
      expect(texts()).toEqual(["/compact"]);
    });

    it("folds what RIM added in a replayed conversation too", async () => {
      agent.on("session/load", (_params, id) => {
        queueMicrotask(() => {
          agent.update("acp-old", {
            sessionUpdate: "user_message_chunk",
            content: { type: "text", text: `What broke?${ADDED}Plan first.` },
          });
          agent.respond(id, {});
        });
        return undefined;
      });
      useAgentSessionsStore.getState().upsert({
        key: "old",
        profileId: PROFILE.id,
        agentName: "Fake Agent",
        cwd: "/home/a/relay",
        acpSessionId: "acp-old",
        title: "What broke?",
        customTitle: null,
        startedAt: "2026-12-09T10:00:00.000Z",
        lastActivityAt: "2026-12-09T11:00:00.000Z",
        canReopen: true,
        projectId: "relay",
        team: { role: "lead", teamId: "t-back", folder: null },
      });
      expect(reopenAgentSession("old")).toBeNull();
      useShellStore.getState().setMainSurface({ kind: "agent-session", key: "old" });
      const user = userEvent.setup();
      render(<Shell />);
      expect(await screen.findByText("What broke?", { selector: "p" })).toBeInTheDocument();
      expect(screen.queryByText("Plan first.")).toBeNull();
      expect(screen.queryByText(NEXT)).toBeNull();
      await user.click(addedButton());
      expect(screen.getByText("Plan first.")).toBeInTheDocument();
    });
  });
});
