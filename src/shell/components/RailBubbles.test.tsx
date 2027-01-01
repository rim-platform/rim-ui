import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ConversationTypeEnum, NotificationLevel } from "../../core/graphql/generated/schema-types";
import { queryKeys } from "../../core/query/keys";
import type { AgentSession, AgentSessionStatus } from "../../features/agents/acp/agentSession";
import {
  markAgentSessionSeen,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
  type RecentAgentSession,
} from "../../features/agents/state/useAgentSessionsStore";
import { useAuthStore } from "../../features/auth/state/useAuthStore";
import {
  makeConversation,
  workspaceMembers,
} from "../../features/conversations/__fixtures__/conversations";
import { useMutedStore } from "../../features/conversations/state/useMutedStore";
import { useUnreadStore } from "../../features/conversations/state/useUnreadStore";
import type { ConversationSummary } from "../../features/conversations/types";
import { useBlockedConversations } from "../../features/relay/state/useBlockedConversations";
import { useRelayStore } from "../../features/relay/state/useRelayStore";
import { useWorkspaceStore } from "../../features/workspaces/state/useWorkspaceStore";
import {
  allowSmallWindows,
  onlySmallWindow,
  openedSmallWindow,
  resetSmallWindows,
} from "../../test/fakeSmallWindows";
import { asked } from "../../test/fakeDesktopWindows";
import { useShellStore } from "../state/useShellStore";
import { WorkspaceRail } from "./WorkspaceRail";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock(
  "@tauri-apps/api/window",
  async () => (await import("../../test/fakeDesktopWindows")).fakeWindowModule,
);
vi.mock(
  "@tauri-apps/api/event",
  async () => (await import("../../test/fakeDesktopWindows")).fakeEventModule,
);
const platform = vi.hoisted(() => ({ current: "web" }));
vi.mock("../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../core/runtime/runtime")>()),
  detectPlatform: () => platform.current,
}));
vi.mock("../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
const available = vi.hoisted(() => ({ agent: true }));
vi.mock("../../features/agent/agentAvailability", () => ({
  agentAvailable: () => available.agent,
  commandOfferedHere: () => true,
}));
vi.mock("../../features/workspaces/api/useMyServers", () => ({
  useMyServers: () => ({ data: [{ id: "ws-1", name: "Alpha", owner: null }] }),
}));

const SPACE = "direct-1";

function dm(id: string, peer: string, overrides: Partial<ConversationSummary> = {}) {
  return makeConversation({
    id,
    serverId: SPACE,
    title: null,
    conversationType: ConversationTypeEnum.DIRECT,
    memberIds: ["me", peer],
    ...overrides,
  });
}

/** Renders the rail with `inbox` as the direct space's list and `counts` unread. */
function renderRail(inbox: ConversationSummary[] = [], counts: Record<string, number> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(queryKeys.conversations(SPACE), {
    items: inbox,
    pageInfo: { hasNext: false, hasPrev: false },
  });
  client.setQueryData(queryKeys.serverMembers(SPACE), workspaceMembers);
  useUnreadStore.getState().setCounts(SPACE, counts);
  return render(
    <QueryClientProvider client={client}>
      <WorkspaceRail />
    </QueryClientProvider>,
  );
}

/** The accessible names of the rail's bubbles, in order. */
function bubbles(): (string | null)[] {
  return screen
    .queryAllByRole("button", { name: /^Open / })
    .map((button) => button.getAttribute("aria-label"));
}

/** A running session as the rail reads it: its status and the agent's name. */
function running(name: string, status: AgentSessionStatus): AgentSession {
  return {
    status,
    getSnapshot: () => ({ name }),
    subscribe: () => () => {},
  } as unknown as AgentSession;
}

/** A recent entry of a session whose program no longer runs. */
function ended(key: string, agentName: string): RecentAgentSession {
  return {
    key,
    profileId: "p1",
    agentName,
    cwd: "/home/a/project",
    acpSessionId: `acp-${key}`,
    title: "Old work",
    startedAt: "2026-11-10T10:00:00.000Z",
    lastActivityAt: "2026-11-10T11:00:00.000Z",
    canReopen: true,
    projectId: null,
  };
}

function setSessions(sessions: Record<string, AgentSession>, unseen: Record<string, true> = {}) {
  act(() => useRunningAgentSessionsStore.setState({ sessions, unseen }));
}

beforeEach(() => {
  requestMock.mockReset();
  requestMock.mockImplementation(() => new Promise(() => {}));
  available.agent = true;
  useShellStore.getState().reset();
  useWorkspaceStore.setState({ workspaceId: "ws-1" });
  useAuthStore.setState({ session: { userId: "me" } as never });
  useRelayStore.setState({
    info: { directSpaceId: SPACE, serverId: "relay" } as never,
    spaces: {},
    forked: [],
  });
});

afterEach(() => {
  useShellStore.getState().reset();
  useWorkspaceStore.setState({ workspaceId: null });
  useAuthStore.setState({ session: null });
  useRelayStore.setState({ info: null });
  useUnreadStore.setState({ counts: {}, spaceOf: {} });
  useMutedStore.setState({ mutedIds: new Set() });
  useBlockedConversations.getState().reset();
  useRunningAgentSessionsStore.setState({ sessions: {}, unseen: {} });
  useAgentSessionsStore.setState({ recent: [] });
});

describe("rail bubbles for direct messages", () => {
  it("shows a DM with unread messages and opens it", async () => {
    renderRail([dm("a", "u-alice")], { a: 1 });
    const bubble = screen.getByRole("button", { name: "Open Alice, 1 unread message" });
    expect(bubble).toHaveAttribute("title", "Alice");
    await userEvent.click(bubble);
    expect(useWorkspaceStore.getState().workspaceId).toBe(SPACE);
    expect(useShellStore.getState().selectedConversationId).toBe("a");
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "conversation" });
    expect(bubbles()).toEqual([]);
  });

  it("opens a DM in a window of its own from the right-click menu, and shows that window", async () => {
    platform.current = "desktop";
    allowSmallWindows();
    renderRail([dm("a", "u-alice")], { a: 1 });
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Open Alice/u }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Open in new window" }));
    expect(onlySmallWindow().content).toEqual({
      kind: "chat",
      workspaceId: SPACE,
      conversationId: "a",
    });
    const { id } = await openedSmallWindow();
    expect(bubbles()).toEqual(["Open Alice, 1 unread message, in its own window"]);
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Open Alice/u }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Show window" }));
    await vi.waitFor(() => expect(asked).toContain(`${id} setFocus`));
    expect(useWorkspaceStore.getState().workspaceId).toBe("ws-1");
    resetSmallWindows();
    vi.mocked(window.open).mockRestore();
    platform.current = "web";
  });

  it("shows a group by its title", () => {
    const group = makeConversation({
      id: "g",
      serverId: SPACE,
      title: "Lunch",
      conversationType: ConversationTypeEnum.GROUP,
    });
    renderRail([group], { g: 3 });
    expect(bubbles()).toEqual(["Open Lunch, 3 unread messages"]);
  });

  it("leaves out muted, silent, invited and blocked conversations", () => {
    useMutedStore.setState({ mutedIds: new Set(["muted"]) });
    useBlockedConversations.getState().setIn(SPACE, { blocked: "p-1" });
    renderRail(
      [
        dm("muted", "u-alice"),
        dm("silent", "u-alice", { effectiveNotificationLevel: NotificationLevel.NONE }),
        dm("invited", "u-alice", { memberIds: ["u-alice"], pendingMemberIds: ["me"] }),
        dm("blocked", "u-alice"),
      ],
      { muted: 1, silent: 1, invited: 1, blocked: 1 },
    );
    expect(bubbles()).toEqual([]);
  });

  it("leaves out the conversation shown now, until another page is open", () => {
    useWorkspaceStore.setState({ workspaceId: SPACE });
    useShellStore.getState().setSelectedConversationId("a");
    useShellStore.getState().setMainSurface({ kind: "conversation" });
    renderRail([dm("a", "u-alice")], { a: 1 });
    expect(bubbles()).toEqual([]);
    act(() => useShellStore.getState().setMainSurface({ kind: "home" }));
    expect(bubbles()).toEqual(["Open Alice, 1 unread message"]);
  });

  it("shows the first four in the inbox's order, with counts capped at 99+", () => {
    const inbox = ["e", "d", "c", "b", "a"].map((id) => dm(id, "u-bob", { title: id }));
    renderRail(inbox, { a: 1, b: 1, c: 1, d: 1, e: 120 });
    expect(bubbles().map((name) => name?.split(",")[0])).toEqual([
      "Open e",
      "Open d",
      "Open c",
      "Open b",
    ]);
    expect(screen.getByRole("button", { name: /^Open e,/ })).toHaveTextContent("99+");
  });

  it("goes away once read, and adds nothing to the rail with nothing unread", () => {
    const { container } = renderRail([dm("a", "u-alice")]);
    const bare = container.querySelector("aside")!.childElementCount;
    act(() => useUnreadStore.getState().increment("a", SPACE));
    expect(bubbles()).toHaveLength(1);
    act(() => useUnreadStore.getState().markRead("a"));
    expect(bubbles()).toEqual([]);
    expect(container.querySelector("aside")!.childElementCount).toBe(bare);
  });

  it("is reached by the arrow keys between Direct messages and the workspaces", async () => {
    const user = userEvent.setup();
    renderRail([dm("a", "u-alice")], { a: 1 });
    screen.getByRole("button", { name: "Direct messages (1 unread)" }).focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("button", { name: /^Open Alice/ })).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("button", { name: "Alpha" })).toHaveFocus();
  });
});

describe("rail bubbles for agent sessions", () => {
  it("shows none on the web", () => {
    available.agent = false;
    renderRail();
    setSessions({ a: running("Claude", "waiting") }, { a: true });
    expect(bubbles()).toEqual([]);
  });

  it("shows waiting sessions first, then finished and ended ones", () => {
    useAgentSessionsStore.setState({ recent: [ended("dead", "Codex")] });
    renderRail();
    setSessions(
      {
        done: running("Claude", "ready"),
        dead: running("Codex", "failed"),
        ask: running("Goose", "waiting"),
        busy: running("Claude", "working"),
      },
      { done: true, dead: true },
    );
    const names = bubbles();
    expect(names[0]).toBe("Open Goose: New session, needs you");
    expect(names.slice(1).sort()).toEqual([
      "Open Claude: New session, finished",
      "Open Codex: Old work, ended",
    ]);
    expect(screen.getByTestId("rail-session-waiting")).toHaveTextContent("!");
    expect(screen.getAllByTestId("rail-session-finished")).toHaveLength(2);
  });

  it("leaves out the session shown, and one seen since", () => {
    renderRail();
    setSessions(
      { a: running("Claude", "ready"), b: running("Goose", "ready") },
      { a: true, b: true },
    );
    act(() => useShellStore.getState().setMainSurface({ kind: "agent-session", key: "a" }));
    expect(bubbles()).toEqual(["Open Goose: New session, finished"]);
    act(() => markAgentSessionSeen("b"));
    expect(bubbles()).toEqual([]);
  });

  it("opens the session", async () => {
    renderRail();
    setSessions({ a: running("Claude", "waiting") });
    await userEvent.click(screen.getByRole("button", { name: /^Open Claude/ }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key: "a" });
  });
});
