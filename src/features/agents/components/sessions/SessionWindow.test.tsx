import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "@tauri-apps/api/window",
  async () => (await import("../../../../test/fakeDesktopWindows")).fakeWindowModule,
);
vi.mock(
  "@tauri-apps/api/event",
  async () => (await import("../../../../test/fakeDesktopWindows")).fakeEventModule,
);
vi.mock("../../acp/agentRunner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../acp/agentRunner")>()),
  ...(await import("../../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
}));
// No command list loads, so a keybind runs through its stand-in command, and nothing is sent.
vi.mock("../../../../core/graphql/client", () => ({
  graphqlClient: { request: () => new Promise(() => {}) },
}));
const platform = vi.hoisted(() => ({ current: "desktop" }));
vi.mock("../../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../core/runtime/runtime")>()),
  detectPlatform: () => platform.current,
}));
vi.mock("../../../notifications/runtime/desktopNotification", () => ({
  showDesktopNotification: vi.fn(() => Promise.resolve()),
}));
const shell = vi.hoisted(() => ({ show: vi.fn(() => Promise.resolve(null)) }));
vi.mock("../../../desktop-shell/api/desktopShell", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../desktop-shell/api/desktopShell")>()),
  desktopShowWindow: shell.show,
}));

import { useShellStore } from "../../../../shell/state/useShellStore";
import { ToastContainer, toast } from "../../../../shared/toast";
import { useToastStore } from "../../../../shared/toast/useToastStore";
import { activeWindowId } from "../../../../shared/utils/appWindows";
import { fakeAcpAgent as agent, helloAnswer } from "../../../../test/fakeAcpAgent";
import { backgroundHello, commandCall, taskSpawned } from "../../../../test/fakeBackground";
import { asked, requestClose } from "../../../../test/fakeDesktopWindows";
import {
  allowSmallWindows,
  goToWindow,
  onlySmallWindow,
  openedSmallWindow,
  resetSmallWindows,
} from "../../../../test/fakeSmallWindows";
import { renderWithProviders } from "../../../../test/utils";
import { KeybindProvider } from "../../../commands/runtime/KeybindProvider";
import { useDeviceKeybindStore } from "../../../commands/state/useDeviceKeybindStore";
import { ConversationActionConfirmHost } from "../../../conversations/components/ConversationActionConfirmHost";
import { useConversationActionConfirmStore } from "../../../conversations/state/useConversationActionConfirmStore";
import { makeProject } from "../../../projects/__fixtures__/projects";
import { useProjectsStore } from "../../../projects/state/useProjectsStore";
import { useWrapUpStore } from "../../../projects/state/useWrapUpStore";
import { useSmallWindowsStore } from "../../../windows/state/useSmallWindowsStore";
import { SmallWindowsHost } from "../../../windows/components/SmallWindowsHost";
import { useWorkspaceStore } from "../../../workspaces/state/useWorkspaceStore";
import { useAgentProgramsStore, type AgentProgramProfile } from "../../state/useAgentProgramsStore";
import {
  renameAgentSession,
  setAgentSessionDepsForTests,
  startAgentSession,
  stopAgentSession,
  stopAllAgentSessions,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../../state/useAgentSessionsStore";
import { useSessionPageStore } from "../../state/useSessionPageStore";
import { openSessionWindow } from "../../runtime/openSessionWindow";
import { AgentSessionPage } from "./AgentSessionPage";
import { AgentSessionsPage } from "./AgentSessionsPage";
import { openAgentSession } from "./sessionText";

const PROFILE: AgentProgramProfile = {
  id: "p1",
  name: "Fake Agent",
  program: "fake-agent",
  resolvedProgram: "/usr/bin/fake-agent",
  args: [],
  defaultFolder: "/home/a/project",
  presetId: null,
  agentId: "a1",
  token: "rimagent_windows-token-0123456789abcdefghijklmnopqr",
  addedAt: "2026-11-10T10:00:00.000Z",
};

const NOTE = "This session is in its own window";
const BOX = { name: "Prompt for Fake Agent" };

/** The signed-in app as far as sessions and their windows go. */
function App() {
  const surface = useShellStore((s) => s.mainSurface);
  return (
    <KeybindProvider>
      {surface.kind === "agent-sessions" && <AgentSessionsPage />}
      {surface.kind === "agent-session" && (
        <AgentSessionPage key={surface.key} sessionKey={surface.key} />
      )}
      <ConversationActionConfirmHost />
      <ToastContainer />
      <SmallWindowsHost />
    </KeybindProvider>
  );
}

/** Starts a session and shows its page in the main window. */
async function startSession(projectId: string | null = null): Promise<string> {
  const key = startAgentSession(PROFILE, "/home/a/project", projectId);
  act(() => openAgentSession(key));
  const view = renderWithProviders(<App />);
  unmount = view.unmount;
  await waitFor(() => expect(screen.getByRole("textbox", BOX)).toBeEnabled());
  return key;
}

let unmount: () => void = () => {};

const small = () => within(onlySmallWindow().win.document.body);

/** Starts a session and moves it to a window of its own. */
async function startInWindow(projectId: string | null = null): Promise<string> {
  const key = await startSession(projectId);
  fireEvent.click(screen.getByRole("button", { name: "Open in new window" }));
  goToWindow(onlySmallWindow().win);
  return key;
}

/** Sends a prompt from the small window whose turn stays open, and returns the request's id. */
async function openTurn(): Promise<number> {
  let held = -1;
  agent.on("session/prompt", (_params, id) => {
    held = id;
    return undefined;
  });
  const box = small().getByRole("textbox", BOX);
  fireEvent.change(box, { target: { value: "Go" } });
  fireEvent.keyDown(box, { key: "Enter" });
  await waitFor(() => small().getByRole("button", { name: "Cancel turn" }));
  return held;
}

const cancels = () => agent.requests("session/cancel").length;

describe("an agent session in a window of its own", () => {
  beforeEach(() => {
    platform.current = "desktop";
    Object.defineProperty(window, "__TAURI_INTERNALS__", { value: {}, configurable: true });
    agent.reset();
    agent
      .on("initialize", () => helloAnswer())
      .on("session/new", () => ({ sessionId: "sess_1" }))
      .on("session/cancel", () => undefined);
    setAgentSessionDepsForTests({
      bridgeStatus: () =>
        Promise.resolve({ enabled: true, listening: true, error: null, port: 47821 }),
    });
    useAgentProgramsStore.setState({ profiles: [PROFILE] });
    useWorkspaceStore.setState({ workspaceId: "ws-1" });
    allowSmallWindows();
  });

  afterEach(async () => {
    unmount();
    resetSmallWindows();
    useWorkspaceStore.setState({ workspaceId: null });
    await act(() => stopAllAgentSessions());
    useAgentSessionsStore.setState({ recent: [] });
    useAgentProgramsStore.setState({ profiles: [] });
    useProjectsStore.setState({ projects: [] });
    useDeviceKeybindStore.setState({ keybinds: [] });
    useToastStore.setState({ toasts: [] });
    useShellStore.getState().reset();
    setAgentSessionDepsForTests({});
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    vi.restoreAllMocks();
    shell.show.mockClear();
  });

  it("moves from the page's button, leaving a note that shows it or brings it back", async () => {
    await startSession();
    fireEvent.change(screen.getByRole("textbox", BOX), { target: { value: "Half a thou" } });
    fireEvent.click(screen.getByRole("button", { name: "Open in new window" }));

    const { id, win } = onlySmallWindow();
    expect(screen.getByRole("heading", { name: NOTE })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", BOX)).toBeNull();
    const box = small().getByRole("textbox", BOX);
    expect(box).toHaveValue("Half a thou");
    expect(win.document.activeElement).toBe(box);
    expect(small().queryByRole("button", { name: "Open in new window" })).toBeNull();
    expect(small().queryByRole("button", { name: /^Back to/u })).toBeNull();
    fireEvent.change(box, { target: { value: "Half a thought" } });

    await openedSmallWindow();
    fireEvent.click(screen.getByRole("button", { name: "Show window" }));
    await waitFor(() => expect(asked).toContain(`${id} setFocus`));

    fireEvent.click(screen.getByRole("button", { name: "Bring it back here" }));
    expect(screen.getByRole("textbox", BOX)).toHaveValue("Half a thought");
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(useSmallWindowsStore.getState().windows).toEqual([]);
    await waitFor(() => expect(asked).toContain(`${id} destroy`));
    expect(useRunningAgentSessionsStore.getState().sessions).not.toEqual({});
  });

  it("keeps the transcript's place", async () => {
    const key = await startSession();
    const scroller = document.querySelector<HTMLElement>(".overflow-y-auto")!;
    Object.defineProperty(scroller, "scrollHeight", { value: 2000 });
    Object.defineProperty(scroller, "clientHeight", { value: 400 });
    scroller.scrollTop = 300;
    fireEvent.scroll(scroller);
    fireEvent.click(screen.getByRole("button", { name: "Open in new window" }));
    expect(
      onlySmallWindow().win.document.querySelector<HTMLElement>(".overflow-y-auto")?.scrollTop,
    ).toBe(300);
    expect(useSessionPageStore.getState().pages[key].scroll?.top).toBe(300);
  });

  it("lists the background commands there, and goes to a command's card", async () => {
    agent.on("initialize", () => backgroundHello());
    useAgentProgramsStore.setState({ profiles: [{ ...PROFILE, presetId: "claude-code" }] });
    const key = startAgentSession({ ...PROFILE, presetId: "claude-code" }, "/home/a/project");
    act(() => openAgentSession(key));
    unmount = renderWithProviders(<App />).unmount;
    await waitFor(() => expect(screen.getByRole("textbox", BOX)).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Open in new window" }));
    const { win } = onlySmallWindow();
    goToWindow(win);
    act(() => {
      agent.update("sess_1", commandCall("c1", "make"));
      agent.update("sess_1", taskSpawned("t1", "c1"));
    });
    const list = small().getByRole("region", { name: "Running in the background" });
    expect(small().getByRole("button", { name: "1 command" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Running in the background" })).toBeNull();
    fireEvent.click(within(list).getByRole("button", { name: "make" }));
    expect(win.document.activeElement).toBe(
      small().getByRole("button", { name: /make.*In the background/u }),
    );
  });

  it("names the session, its agent and its state in the title bar and the window's title", async () => {
    const key = await startInWindow();
    const { win } = onlySmallWindow();
    expect(small().getByText("Fake Agent · Ready")).toBeInstanceOf(
      (win as unknown as typeof globalThis).HTMLElement,
    );
    expect(win.document.title).toBe("Fake Agent · RIM");
    act(() => renameAgentSession(key, "Fix the build"));
    await openTurn();
    expect(small().getByRole("heading", { name: "Fix the build" })).toHaveTextContent("Fix");
    expect(win.document.title).toBe("Fix the build · RIM");
    act(() =>
      agent.ask(9, "session/request_permission", {
        sessionId: "sess_1",
        toolCall: { toolCallId: "c2", title: "Run npm test", kind: "execute" },
        options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
      }),
    );
    await waitFor(() => expect(win.document.title).toBe("Needs you: Fix the build · RIM"));
    expect(small().getByText("Fake Agent is waiting for you")).toHaveClass("text-rim-warm");
    expect(useToastStore.getState().toasts).toEqual([]);
    const card = small().getByRole("group", { name: "Fake Agent wants to: Run npm test" });
    await waitFor(() => expect(win.document.activeElement).toBe(card));
    fireEvent.click(within(card).getByRole("button", { name: "Allow once" }));
    await waitFor(() => expect(win.document.title).toBe("Fix the build · RIM"));
  });

  it("closes without stopping the session, and goes with the app shell", async () => {
    const key = await startInWindow();
    act(() => requestClose(onlySmallWindow().id));
    expect(screen.getByRole("textbox", BOX)).toBeEnabled();
    act(() => openSessionWindow(key));
    const { id } = onlySmallWindow();
    act(() => unmount());
    expect(useSmallWindowsStore.getState().windows).toEqual([]);
    await waitFor(() => expect(asked).toContain(`${id} destroy`));
    expect(useRunningAgentSessionsStore.getState().sessions[key]?.status).toBe("ready");
  });

  it("closes with Close once the session ended", async () => {
    const key = await startInWindow();
    await act(() => stopAgentSession(key));
    const bar = small().getByText("Ended").parentElement!;
    fireEvent.click(within(bar).getByRole("button", { name: "Close" }));
    expect(useSmallWindowsStore.getState().windows).toEqual([]);
    expect(useRunningAgentSessionsStore.getState().sessions[key]).toBeUndefined();
    expect(useShellStore.getState().mainSurface.kind).toBe("agent-session");
  });

  it("comes forward when its page is opened, with the note behind it", async () => {
    const key = await startInWindow();
    const { id } = await openedSmallWindow();
    act(() => useShellStore.getState().setMainSurface({ kind: "home" }));
    shell.show.mockClear();
    goToWindow(onlySmallWindow().win);
    act(() => openAgentSession(key));
    expect(screen.getByRole("heading", { name: NOTE })).toBeInTheDocument();
    await waitFor(() => expect(asked).toContain(`${id} setFocus`));
    expect(shell.show).not.toHaveBeenCalled();
  });

  it("opens its project's page in the main window", async () => {
    useProjectsStore.setState({ projects: [makeProject("pr1", "Checkout", {})] });
    await startInWindow("pr1");
    fireEvent.click(small().getByRole("button", { name: "Checkout" }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "project", id: "pr1" });
    expect(shell.show).toHaveBeenCalledTimes(1);
    expect(activeWindowId()).toBeNull();
  });

  it("shows toasts in the window used last", async () => {
    await startInWindow();
    act(() => void toast.info("Hello", { persistent: true }));
    expect(small().getByText("Hello")).toHaveTextContent("Hello");
    expect(screen.queryByText("Hello")).toBeNull();
    goToWindow(window);
    expect(small().queryByText("Hello")).toBeNull();
    expect(screen.getByText("Hello")).toBeInTheDocument();
  });

  describe("its keys", () => {
    const key = (init: KeyboardEventInit, target?: Element) =>
      fireEvent.keyDown(target ?? onlySmallWindow().win.document.body, init);

    it("cancels the running turn with Escape, and nothing else", async () => {
      await startInWindow();
      const before = useShellStore.getState().mainSurface;
      expect(key({ key: "Escape" })).toBe(true);
      const held = await openTurn();
      key({ key: "Escape", isComposing: true });
      key({ key: "Escape", repeat: true });
      expect(cancels()).toBe(0);
      key({ key: "Escape" });
      await waitFor(() => expect(cancels()).toBe(1));
      key({ key: "Escape" });
      act(() => agent.respond(held, { stopReason: "cancelled" }));
      await waitFor(() => small().getByText("Stopped."));
      key({ key: "Escape" });
      expect(cancels()).toBe(1);
      expect(useShellStore.getState().mainSurface).toBe(before);
      expect(onlySmallWindow().content.kind).toBe("agent-session");
    });

    it("leaves the note with Escape and lets the turn run", async () => {
      await startInWindow();
      await openTurn();
      goToWindow(window);
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(useShellStore.getState().mainSurface).toEqual({ kind: "conversation" });
      expect(cancels()).toBe(0);
    });

    it("runs a session command on its session, whatever the main window shows", async () => {
      useDeviceKeybindStore
        .getState()
        .add({ keystroke: "Ctrl+Alt+S", commandId: "agents.stop_session", context: "GLOBAL" });
      await startInWindow();
      act(() => useShellStore.getState().setMainSurface({ kind: "home" }));
      shell.show.mockClear();
      await openTurn();
      key({ key: "s", ctrlKey: true, altKey: true });
      const dialog = await waitFor(() => small().getByRole("dialog", { name: "Stop Fake Agent?" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      fireEvent.keyDown(dialog, { key: "Escape" });
      await waitFor(() => expect(small().queryByRole("dialog")).toBeNull());
      expect(cancels()).toBe(0);
      expect(shell.show).not.toHaveBeenCalled();
    });

    it("minimizes the window it is pressed in", async () => {
      useDeviceKeybindStore
        .getState()
        .add({ keystroke: "Ctrl+Alt+M", commandId: "app.minimize_window", context: "GLOBAL" });
      await startInWindow();
      const { id } = onlySmallWindow();
      await waitFor(() => expect(asked).toContain(`${id} setFocus`));
      asked.length = 0;
      shell.show.mockClear();
      key({ key: "m", ctrlKey: true, altKey: true });
      await waitFor(() => expect(asked).toEqual([`${id} minimize`]));
      expect(shell.show).not.toHaveBeenCalled();
    });

    it("runs any other command in the main window, which comes forward first", async () => {
      useDeviceKeybindStore.getState().add({
        keystroke: "Ctrl+Alt+L",
        commandId: "workspace.open_agent_sessions",
        context: "GLOBAL",
      });
      await startInWindow();
      const order: string[] = [];
      shell.show.mockImplementation(() => {
        order.push(`show on ${useShellStore.getState().mainSurface.kind}`);
        return Promise.resolve(null);
      });
      key({ key: "l", ctrlKey: true, altKey: true });
      await waitFor(() =>
        expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-sessions" }),
      );
      expect(order).toEqual(["show on agent-session"]);
      expect(activeWindowId()).toBeNull();
    });

    it("answers them with no workspace open in the main window, whose own keys do nothing", async () => {
      useDeviceKeybindStore.getState().add({
        keystroke: "Ctrl+Alt+L",
        commandId: "workspace.open_agent_sessions",
        context: "GLOBAL",
      });
      await startInWindow();
      act(() => useWorkspaceStore.setState({ workspaceId: null }));
      await openTurn();
      key({ key: "Escape" });
      await waitFor(() => expect(cancels()).toBe(1));
      expect(shell.show).not.toHaveBeenCalled();

      const before = useShellStore.getState().mainSurface;
      expect(key({ key: "l", ctrlKey: true, altKey: true })).toBe(false);
      expect(shell.show).toHaveBeenCalledTimes(1);
      expect(fireEvent.keyDown(document.body, { key: "l", ctrlKey: true, altKey: true })).toBe(
        true,
      );
      await act(() => Promise.resolve());
      expect(useShellStore.getState().mainSurface).toBe(before);
    });

    it("closes the handoff note with Escape before it cancels a turn", async () => {
      useProjectsStore.setState({ projects: [makeProject("pr1", "Checkout", {})] });
      const sessionKey = await startInWindow("pr1");
      await openTurn();
      const draft = { done: "", open: "", next: "" };
      act(() =>
        useWrapUpStore.setState({
          wrapUps: {
            [sessionKey]: { projectId: "pr1", start: 0, state: "unanswered", draft, shown: true },
          },
        }),
      );
      expect(small().getByRole("region", { name: "Handoff note" })).toHaveTextContent("Save note");
      goToWindow(window);
      fireEvent.keyDown(document.body, { key: "Escape" });
      goToWindow(onlySmallWindow().win);
      expect(small().getByRole("region", { name: "Handoff note" })).toHaveTextContent("Save note");
      key({ key: "Escape" });
      expect(small().queryByRole("region", { name: "Handoff note" })).toBeNull();
      expect(cancels()).toBe(0);
      act(() => useWrapUpStore.setState({ wrapUps: {} }));
    });

    it("leaves text editing keys to the field", async () => {
      await startInWindow();
      const box = small().getByRole("textbox", BOX);
      expect(key({ key: "a", ctrlKey: true }, box)).toBe(true);
      expect(key({ key: "x" }, box)).toBe(true);
      expect(shell.show).not.toHaveBeenCalled();
    });
  });

  it("asks in the small window what a command there asks", async () => {
    await startInWindow();
    act(
      () =>
        void useConversationActionConfirmStore
          .getState()
          .ask({ title: "Stop the team?", description: "It stops.", confirmLabel: "Stop team" }),
    );
    expect(small().getByRole("dialog", { name: "Stop the team?" })).toHaveTextContent("It stops.");
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => requestClose(onlySmallWindow().id));
    expect(screen.getByRole("dialog", { name: "Stop the team?" })).toBeInTheDocument();
    act(() => useConversationActionConfirmStore.getState().cancel());
  });

  describe("on the Agent sessions page", () => {
    it("opens from a row's right-click menu, and the row says so", async () => {
      const user = userEvent.setup();
      const sessionKey = await startSession();
      act(() => useShellStore.getState().setMainSurface({ kind: "agent-sessions" }));
      const row = () => screen.getByRole("button", { name: /^Open Fake Agent/u }).closest("li")!;
      expect(within(row()).queryByRole("img", { name: "In its own window" })).toBeNull();
      fireEvent.contextMenu(row());
      await user.click(screen.getByRole("menuitem", { name: "Open in new window" }));
      expect(onlySmallWindow().content.key).toBe(sessionKey);
      expect(useShellStore.getState().mainSurface.kind).toBe("agent-sessions");
      expect(within(row()).getByRole("img", { name: "In its own window" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^Open Fake Agent/u })).toHaveAccessibleName(
        /, in its own window$/u,
      );
      const { id } = await openedSmallWindow();
      fireEvent.contextMenu(row());
      await user.click(screen.getByRole("menuitem", { name: "Show window" }));
      await waitFor(() => expect(asked).toContain(`${id} setFocus`));
    });

    it("has no menu off the desktop app", async () => {
      await startSession();
      act(() => useShellStore.getState().setMainSurface({ kind: "agent-sessions" }));
      const row = screen.getByRole("button", { name: /^Open Fake Agent/u });
      platform.current = "web";
      expect(fireEvent.contextMenu(row)).toBe(true);
      expect(screen.queryByRole("menu")).toBeNull();
    });
  });
});
