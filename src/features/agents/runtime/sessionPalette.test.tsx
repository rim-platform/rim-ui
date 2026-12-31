import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const available = vi.hoisted(() => ({ agent: true }));
vi.mock("../../agent/agentAvailability", () => ({
  agentAvailable: () => available.agent,
  commandOfferedHere: () => available.agent,
}));

import type { PaletteMatch } from "../../commands/runtime/paletteSearch";
import type { CommandDefinition } from "../../commands/types";
import { useProjectsStore, type Project } from "../../projects/state/useProjectsStore";
import type { AgentSession, AgentSessionStatus } from "../acp/agentSession";
import {
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
  type RecentAgentSession,
} from "../state/useAgentSessionsStore";
import {
  AGENT_SESSIONS_CATEGORY,
  isSessionPaletteItem,
  sessionsFirst,
  useSessionPaletteItems,
  type SessionPaletteItem,
} from "./sessionPalette";

function running(name: string, status: AgentSessionStatus): AgentSession {
  return {
    status,
    getSnapshot: () => ({ name }),
    subscribe: () => () => {},
  } as unknown as AgentSession;
}

function recent(key: string, title: string, projectId: string | null = null): RecentAgentSession {
  const at = "2026-11-10T12:00:00.000Z";
  return {
    key,
    profileId: "p1",
    agentName: "Claude",
    cwd: "/home/a/project",
    acpSessionId: `acp-${key}`,
    title,
    startedAt: at,
    lastActivityAt: at,
    canReopen: true,
    projectId,
  };
}

function items(): SessionPaletteItem[] {
  return renderHook(() => useSessionPaletteItems()).result.current;
}

describe("the palette's agent sessions", () => {
  beforeEach(() => {
    available.agent = true;
  });

  afterEach(() => {
    useRunningAgentSessionsStore.setState({ sessions: {}, projectIds: {} });
    useAgentSessionsStore.setState({ recent: [] });
    useProjectsStore.setState({ projects: [] });
  });

  it("lists running sessions only, the waiting ones first", () => {
    useAgentSessionsStore.setState({
      recent: [recent("a", "One"), recent("b", "Two"), recent("c", "Three"), recent("d", "Four")],
    });
    useRunningAgentSessionsStore.setState({
      sessions: {
        a: running("Claude", "working"),
        b: running("Goose", "waiting"),
        c: running("Codex", "ended"),
      },
    });
    const listed = items();
    expect(listed.map((item) => item.agentSession.key)).toEqual(["b", "a"]);
    expect(listed[0]).toMatchObject({
      id: "agent-session.b",
      title: "Two",
      category: AGENT_SESSIONS_CATEGORY,
      agentSession: { status: "waiting" },
    });
    expect(isSessionPaletteItem(listed[0])).toBe(true);
  });

  it("names a session without a title, and its project when it has one", () => {
    useProjectsStore.setState({
      projects: [{ id: "pr1", about: { name: "Website" } } as unknown as Project],
    });
    useRunningAgentSessionsStore.setState({
      sessions: { a: running("Claude", "ready"), b: running("Goose", "ready") },
      projectIds: { a: "pr1", b: "gone" },
    });
    const byKey = new Map(items().map((item) => [item.agentSession.key, item]));
    expect(byKey.get("a")).toMatchObject({
      title: "New session",
      description: "Claude · Website · Ready",
      agentSession: { detail: "Claude · Website" },
    });
    expect(byKey.get("b")?.description).toBe("Goose · Ready");
  });

  it("shows invisible characters in the title and the agent's name", () => {
    useAgentSessionsStore.setState({ recent: [recent("a", "Fix\u202Ethis")] });
    useRunningAgentSessionsStore.setState({ sessions: { a: running("Cl\u200Bade", "ready") } });
    const [item] = items();
    expect(item.title).not.toContain("\u202E");
    expect(item.description).not.toContain("\u200B");
  });

  it("lists none on the web", () => {
    available.agent = false;
    useRunningAgentSessionsStore.setState({ sessions: { a: running("Claude", "ready") } });
    expect(items()).toEqual([]);
  });

  it("follows the sessions as they come and go", () => {
    const { result } = renderHook(() => useSessionPaletteItems());
    expect(result.current).toEqual([]);
    act(() =>
      useRunningAgentSessionsStore.setState({ sessions: { a: running("Claude", "ready") } }),
    );
    expect(result.current).toHaveLength(1);
  });

  it.each([0, 2, 5])("puts at most three of %i sessions first", (count) => {
    useRunningAgentSessionsStore.setState({
      sessions: Object.fromEntries(
        Array.from({ length: count }, (_, i) => [`s${i}`, running("Claude", "ready")]),
      ),
    });
    const sessions = items();
    const command = { id: "chat.help" } as CommandDefinition;
    const matches = [...sessions, command].map((item): PaletteMatch<CommandDefinition> => ({
      item,
      tier: 0,
      score: 0,
      titleRanges: null,
      descriptionRanges: null,
    }));
    // The entries arrive in another order than the sessions are listed in.
    matches.reverse();
    expect(sessionsFirst(matches, sessions, 3).map((match) => match.item.id)).toEqual([
      ...sessions.slice(0, 3).map((item) => item.id),
      "chat.help",
    ]);
  });
});
