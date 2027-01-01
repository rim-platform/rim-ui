import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render as renderPlain, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";

const available = vi.hoisted(() => ({ agent: true }));
vi.mock("../../../agent/agentAvailability", () => ({
  agentAvailable: () => available.agent,
  commandOfferedHere: () => available.agent,
}));
const keybinds = vi.hoisted(() => ({ data: [] as unknown[] }));
vi.mock("../../../commands/api/useKeybinds", () => ({
  useResolvedKeybinds: () => ({ data: keybinds.data }),
}));

import { useShellStore } from "../../../../shell/state/useShellStore";
import { useDeviceKeybindStore } from "../../../commands/state/useDeviceKeybindStore";
import type { AgentSession, AgentSessionStatus } from "../../acp/agentSession";
import { useAgentProgramsStore, type AgentProgramProfile } from "../../state/useAgentProgramsStore";
import {
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
  type RecentAgentSession,
} from "../../state/useAgentSessionsStore";
import { useAgentSessionsMenuStore } from "../../state/useAgentSessionsMenuStore";
import { useStartAgentSessionStore } from "../../state/useStartAgentSessionStore";
import { AgentSessionsButton } from "./AgentSessionsButton";

const PROFILE: AgentProgramProfile = {
  id: "p1",
  name: "Claude",
  program: "claude-agent-acp",
  resolvedProgram: "/usr/bin/claude-agent-acp",
  args: [],
  defaultFolder: null,
  presetId: null,
  agentId: "a1",
  token: "rimagent_button-token-0123456789abcdefghijklmnopq",
  addedAt: "2026-11-10T10:00:00.000Z",
  preferredModel: null,
};

/** A running session as the button reads it: its status and the agent's name. */
function running(name: string, status: AgentSessionStatus): AgentSession {
  return {
    status,
    getSnapshot: () => ({ name }),
    subscribe: () => () => {},
  } as unknown as AgentSession;
}

function recent(key: string, minutesAgo: number): RecentAgentSession {
  const at = new Date(Date.UTC(2026, 10, 10, 12, 0) - minutesAgo * 60_000).toISOString();
  return {
    key,
    profileId: "p1",
    agentName: "Claude",
    cwd: "/home/a/project",
    acpSessionId: `acp-${key}`,
    title: `Session ${key}`,
    startedAt: at,
    lastActivityAt: at,
    canReopen: true,
    projectId: null,
  };
}

function render(element: ReactElement) {
  const client = new QueryClient();
  return renderPlain(element, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

/** The keys of the rows in the open menu, in order. */
function rowKeys(): (string | undefined)[] {
  return [...document.querySelectorAll<HTMLElement>("[data-session-row]")].map(
    (row) => row.dataset.sessionRow,
  );
}

function row(key: string): HTMLElement {
  return document.querySelector<HTMLElement>(`[data-session-row="${key}"]`)!;
}

/** Records visits to the pages of the sessions `keys`, in order. */
function visit(...keys: string[]) {
  for (const key of keys) {
    useShellStore.getState().recordPlace({
      workspaceId: "ws-1",
      surface: { kind: "agent-session", key },
      conversationId: null,
    });
  }
}

const button = () => screen.getByRole("button", { name: /^Agent sessions/u });

function setSessions(sessions: Record<string, AgentSession>, unseen: Record<string, true> = {}) {
  act(() => useRunningAgentSessionsStore.setState({ sessions, unseen }));
}

describe("Agent sessions button", () => {
  beforeEach(() => {
    available.agent = true;
    useAgentProgramsStore.setState({ profiles: [PROFILE] });
    useShellStore.getState().reset();
  });

  afterEach(() => {
    useRunningAgentSessionsStore.setState({ sessions: {}, unseen: {} });
    useAgentSessionsStore.setState({ recent: [] });
    useAgentProgramsStore.setState({ profiles: [] });
    useStartAgentSessionStore.getState().close();
    useDeviceKeybindStore.setState({ keybinds: [] });
    keybinds.data = [];
  });

  it("is hidden on the web and while no agent program is added", () => {
    available.agent = false;
    const { rerender } = render(<AgentSessionsButton />);
    expect(screen.queryByRole("button", { name: /Agent sessions/u })).toBeNull();
    available.agent = true;
    act(() => useAgentProgramsStore.setState({ profiles: [] }));
    rerender(<AgentSessionsButton />);
    expect(screen.queryByRole("button", { name: /Agent sessions/u })).toBeNull();
    act(() => useAgentProgramsStore.setState({ profiles: [PROFILE] }));
    expect(screen.getByRole("button", { name: "Agent sessions" })).toBeInTheDocument();
  });

  it("counts the sessions waiting for the person, else marks one working with a dot", () => {
    render(<AgentSessionsButton />);
    expect(screen.queryByTestId("agent-sessions-count")).toBeNull();
    expect(screen.queryByTestId("agent-sessions-working")).toBeNull();

    setSessions({ a: running("Claude", "working") });
    expect(screen.getByRole("button", { name: "Agent sessions, 1 working" })).toBeInTheDocument();
    expect(screen.getByTestId("agent-sessions-working")).toBeInTheDocument();
    expect(screen.queryByTestId("agent-sessions-count")).toBeNull();

    setSessions({
      a: running("Claude", "working"),
      b: running("Goose", "waiting"),
      c: running("Codex", "waiting"),
    });
    expect(screen.getByRole("button", { name: "Agent sessions, 2 need you" })).toBeInTheDocument();
    expect(screen.getByTestId("agent-sessions-count")).toHaveTextContent("2");
    expect(screen.queryByTestId("agent-sessions-working")).toBeNull();
  });

  it("opens the sessions, running first, and a row opens its session and closes the menu", async () => {
    act(() => useAgentSessionsStore.setState({ recent: [recent("b", 1), recent("a", 5)] }));
    setSessions({ a: running("Goose", "waiting") }, { b: true });
    const user = userEvent.setup();
    render(<AgentSessionsButton />);
    const button = screen.getByRole("button", { name: "Agent sessions, 1 needs you" });
    await user.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    const menu = screen.getByRole("region", { name: "Agent sessions" });
    expect(
      within(within(menu).getByRole("list"))
        .getAllByRole("button")
        .map((row) => row.getAttribute("aria-label")),
    ).toEqual(["Open Goose: Session a", "Open Claude: Session b, new"]);
    expect(within(menu).getByText("Needs you")).toBeInTheDocument();

    await user.click(within(menu).getByRole("button", { name: "Open Claude: Session b, new" }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key: "b" });
    expect(screen.queryByRole("region", { name: "Agent sessions" })).toBeNull();
  });

  it("offers New session and All sessions, and closes on Escape", async () => {
    act(() => useAgentSessionsStore.setState({ recent: [recent("a", 5)] }));
    const user = userEvent.setup();
    render(<AgentSessionsButton />);
    await user.click(screen.getByRole("button", { name: "Agent sessions" }));
    await user.click(screen.getByRole("button", { name: "New session" }));
    expect(useStartAgentSessionStore.getState().open).toBe(true);
    expect(screen.queryByRole("region", { name: "Agent sessions" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Agent sessions" }));
    await user.click(screen.getByRole("button", { name: "All sessions" }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-sessions" });

    await user.click(screen.getByRole("button", { name: "Agent sessions" }));
    expect(screen.getByRole("button", { name: "Open Claude: Session a" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Agent sessions" })).toBeNull();
  });

  it("says when there are no sessions yet", async () => {
    const user = userEvent.setup();
    render(<AgentSessionsButton />);
    await user.click(screen.getByRole("button", { name: "Agent sessions" }));
    const menu = screen.getByRole("region", { name: "Agent sessions" });
    expect(within(menu).getByText("No agent sessions yet.")).toBeInTheDocument();
    expect(within(menu).getByRole("button", { name: "New session" })).toBeInTheDocument();
  });

  it("lists every running session, however many", async () => {
    const keys = ["a", "b", "c", "d", "e", "f", "g", "h"];
    act(() => useAgentSessionsStore.setState({ recent: keys.map((k, i) => recent(k, i)) }));
    setSessions(Object.fromEntries(keys.map((key) => [key, running("Claude", "ready")])));
    const user = userEvent.setup();
    render(<AgentSessionsButton />);
    await user.click(button());
    expect(rowKeys()).toEqual(keys);
  });

  it("fills up to six rows with recent sessions after the running ones", async () => {
    const keys = ["a", "b", "c", "d", "e", "f", "g", "h"];
    act(() => useAgentSessionsStore.setState({ recent: keys.map((k, i) => recent(k, i)) }));
    setSessions({ h: running("Claude", "ready") });
    const user = userEvent.setup();
    render(<AgentSessionsButton />);
    await user.click(button());
    expect(rowKeys()).toEqual(["h", "a", "b", "c", "d", "e"]);
  });

  it("says in its tooltip where the switch goes, with the keys as bound", async () => {
    act(() => useAgentSessionsStore.setState({ recent: [recent("a", 5)] }));
    const user = userEvent.setup();
    render(<AgentSessionsButton />);
    await user.hover(button());
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("Last session: Session aCtrl+J");
    expect(tooltip).toHaveTextContent("All sessions hereCtrl+Shift+J");

    act(() => {
      useDeviceKeybindStore.getState().add({
        keystroke: "Ctrl+Alt+J",
        commandId: "workspace.toggle_agent_session",
        context: "GLOBAL",
      });
      useDeviceKeybindStore
        .getState()
        .add({ keystroke: "Ctrl+J", commandId: null as never, context: "GLOBAL" });
    });
    expect(screen.getByRole("tooltip")).toHaveTextContent("Ctrl+Alt+J");

    act(() => useShellStore.getState().setMainSurface({ kind: "agent-session", key: "a" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Back to Home");
    act(() => useAgentSessionsStore.setState({ recent: [] }));
    act(() => useShellStore.getState().setMainSurface({ kind: "conversation" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Start an agent session");
  });

  it("is highlighted on a session's page, not on the list page", () => {
    render(<AgentSessionsButton />);
    expect(button()).not.toHaveClass("text-rim-accent");
    act(() => useShellStore.getState().setMainSurface({ kind: "agent-session", key: "a" }));
    expect(button()).toHaveClass("text-rim-accent");
    expect(button()).toHaveAttribute("aria-current", "page");
    act(() => useShellStore.getState().setMainSurface({ kind: "agent-sessions" }));
    expect(button()).not.toHaveClass("text-rim-accent");
    expect(button()).not.toHaveAttribute("aria-current");
  });

  it("opens on the last session, which shows the switch key", async () => {
    act(() => useAgentSessionsStore.setState({ recent: [recent("a", 1), recent("b", 5)] }));
    visit("b");
    const user = userEvent.setup();
    render(<AgentSessionsButton />);
    await user.click(button());
    expect(row("b")).toHaveFocus();
    expect(row("b")).toHaveAttribute("aria-keyshortcuts", "Control+J");
    expect(within(row("b")).getByText("Ctrl+J")).toBeInTheDocument();
    expect(within(row("a")).queryByText("Ctrl+J")).toBeNull();
  });

  it("opens on a session's page on the one before, and marks the one open", async () => {
    act(() => useAgentSessionsStore.setState({ recent: [recent("a", 1), recent("b", 5)] }));
    visit("b", "a");
    act(() => useShellStore.getState().setMainSurface({ kind: "agent-session", key: "a" }));
    const user = userEvent.setup();
    render(<AgentSessionsButton />);
    await user.click(button());
    expect(row("b")).toHaveFocus();
    expect(row("a")).toHaveAttribute("aria-current", "page");
    expect(within(row("a")).getByText("Open now")).toBeInTheDocument();
    expect(screen.queryByText("Ctrl+J")).toBeNull();
  });

  it("opens on the first row when the wanted session is not listed", async () => {
    act(() => useAgentSessionsStore.setState({ recent: [recent("a", 1), recent("b", 5)] }));
    visit("gone");
    const user = userEvent.setup();
    render(<AgentSessionsButton />);
    await user.click(button());
    expect(row("a")).toHaveFocus();
  });

  it("moves with the arrows, wrapping, and opens with Enter", async () => {
    act(() => useAgentSessionsStore.setState({ recent: [recent("a", 1), recent("b", 5)] }));
    const user = userEvent.setup();
    render(<AgentSessionsButton />);
    await user.click(button());
    expect(row("a")).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(row("b")).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(row("a")).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(row("b")).toHaveFocus();
    act(() => screen.getByRole("button", { name: "All sessions" }).focus());
    await user.keyboard("{ArrowDown}");
    expect(row("a")).toHaveFocus();
    act(() => screen.getByRole("button", { name: "All sessions" }).focus());
    await user.keyboard("{ArrowUp}");
    expect(row("b")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key: "b" });
    expect(screen.queryByRole("region", { name: "Agent sessions" })).toBeNull();
  });

  it("offers a window of its own on a right click, whose menu leaves the list open", () => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", { value: {}, configurable: true });
    useAgentSessionsStore.setState({ recent: [recent("a", 1)] });
    render(<AgentSessionsButton />);
    fireEvent.click(button());
    fireEvent.contextMenu(row("a"));
    const item = screen.getByRole("menuitem", { name: "Open in new window" });
    fireEvent.mouseDown(item);
    expect(row("a")).toBeInTheDocument();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    fireEvent.click(item);
    expect(open).toHaveBeenCalledWith(
      expect.stringMatching(/^about:blank#small-\d+$/u),
      "_blank",
      "width=480,height=640",
    );
    expect(rowKeys()).toEqual([]);
    open.mockRestore();
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  });

  it("returns focus to where it was on Escape and on a second press", async () => {
    act(() => useAgentSessionsStore.setState({ recent: [recent("a", 1)] }));
    render(
      <>
        <input aria-label="elsewhere" />
        <AgentSessionsButton />
      </>,
    );
    const field = screen.getByRole("textbox", { name: "elsewhere" });
    const press = () => act(() => useAgentSessionsMenuStore.getState().toggle());

    act(() => field.focus());
    press();
    expect(row("a")).toHaveFocus();
    fireEvent.keyDown(row("a"), { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Agent sessions" })).toBeNull();
    expect(field).toHaveFocus();

    press();
    expect(row("a")).toHaveFocus();
    press();
    expect(field).toHaveFocus();
  });

  it("moves focus to a row left when the focused one leaves the list", async () => {
    act(() => useAgentSessionsStore.setState({ recent: [recent("a", 1), recent("b", 5)] }));
    visit("b");
    const user = userEvent.setup();
    render(<AgentSessionsButton />);
    await user.click(button());
    expect(row("b")).toHaveFocus();
    act(() => useAgentSessionsStore.setState({ recent: [recent("a", 1)] }));
    expect(row("a")).toHaveFocus();
    act(() => useAgentSessionsStore.setState({ recent: [] }));
    expect(screen.getByRole("region", { name: "Agent sessions" })).toHaveFocus();
  });

  it("names the keystroke that works everywhere before one for a single place", async () => {
    act(() => {
      useAgentSessionsStore.setState({ recent: [recent("a", 1)] });
      useDeviceKeybindStore.getState().add({
        keystroke: "Ctrl+Alt+J",
        commandId: "workspace.toggle_agent_session",
        context: "COMPOSER",
      });
    });
    const user = userEvent.setup();
    render(<AgentSessionsButton />);
    await user.click(button());
    expect(within(row("a")).getByText("Ctrl+J")).toBeInTheDocument();
  });

  it("closes with zen mode and when it unmounts", () => {
    const { unmount } = render(<AgentSessionsButton />);
    act(() => useAgentSessionsMenuStore.getState().setOpen(true));
    act(() => useShellStore.getState().toggleZenMode());
    expect(useAgentSessionsMenuStore.getState().open).toBe(false);
    act(() => useAgentSessionsMenuStore.getState().setOpen(true));
    unmount();
    expect(useAgentSessionsMenuStore.getState().open).toBe(false);
  });
});
