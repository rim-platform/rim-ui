import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useShellStore } from "../../../shell/state/useShellStore";
import type { AgentSession, AgentSessionStatus } from "../acp/agentSession";
import {
  dismissAgentSession,
  removeRecentAgentSession,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
  type RecentAgentSession,
} from "../state/useAgentSessionsStore";
import { currentSwitchTarget, goToSwitchTarget } from "./sessionSwitch";

const shell = () => useShellStore.getState();

function recent(key: string, minutesAgo: number): RecentAgentSession {
  const at = new Date(Date.UTC(2026, 10, 10, 12, 0) - minutesAgo * 60_000).toISOString();
  return {
    key,
    profileId: "p1",
    agentName: "Claude",
    cwd: "/home/a/project",
    acpSessionId: `acp-${key}`,
    title: `Session ${key}`,
    customTitle: null,
    startedAt: at,
    lastActivityAt: at,
    canReopen: true,
    projectId: null,
    team: null,
  };
}

function held(status: AgentSessionStatus): AgentSession {
  return { status } as unknown as AgentSession;
}

/** Records a visit to the session's page, then goes to a conversation. */
function visit(key: string) {
  shell().recordPlace({
    workspaceId: "ws-1",
    surface: { kind: "agent-session", key },
    conversationId: null,
  });
}

describe("where the switch goes", () => {
  beforeEach(() => {
    shell().reset();
    useAgentSessionsStore.setState({ recent: [recent("new", 1), recent("old", 9)] });
  });

  afterEach(() => {
    useRunningAgentSessionsStore.setState({ sessions: {} });
    useAgentSessionsStore.setState({ recent: [] });
    shell().reset();
  });

  it("opens the session visited last", () => {
    visit("old");
    expect(currentSwitchTarget()).toEqual({ kind: "session", key: "old" });
  });

  it("opens the first listed session after a restart", () => {
    expect(currentSwitchTarget()).toEqual({ kind: "session", key: "new" });
    useRunningAgentSessionsStore.setState({ sessions: { old: held("ready") } });
    expect(currentSwitchTarget()).toEqual({ kind: "session", key: "old" });
  });

  it("opens the first listed session when the last one was removed", () => {
    visit("old");
    removeRecentAgentSession("old");
    expect(shell().lastSessionKey).toBeNull();
    expect(currentSwitchTarget()).toEqual({ kind: "session", key: "new" });
  });

  it("opens the first listed session when the last one was closed", () => {
    useRunningAgentSessionsStore.setState({
      sessions: { old: held("ended"), live: held("ready") },
    });
    visit("old");
    dismissAgentSession("old");
    expect(currentSwitchTarget()).toEqual({ kind: "session", key: "live" });
  });

  it("asks to start one with no sessions", () => {
    useAgentSessionsStore.setState({ recent: [] });
    visit("gone");
    expect(currentSwitchTarget()).toEqual({ kind: "start" });
  });

  it("ignores a session that needs the person", () => {
    useRunningAgentSessionsStore.setState({
      sessions: { old: held("ready"), new: held("waiting") },
      unseen: { new: true },
    });
    visit("old");
    expect(currentSwitchTarget()).toEqual({ kind: "session", key: "old" });
  });

  it("goes Home from a session with nowhere to return to", () => {
    shell().setMainSurface({ kind: "agent-session", key: "old" });
    expect(currentSwitchTarget()).toEqual({ kind: "home" });
  });

  it("goes back to the session under a plugin's panel that covers its page", () => {
    visit("old");
    shell().setMainSurface({ kind: "agent-session", key: "old" });
    shell().openPluginPanel("plugin", "panel", "main_area");
    expect(currentSwitchTarget()).toEqual({ kind: "session", key: "old" });
    goToSwitchTarget(currentSwitchTarget());
    expect(shell().activePluginPanel).toBeNull();
    expect(currentSwitchTarget()).toEqual({ kind: "home" });

    shell().openPluginPanel("plugin", "panel", "tool_panel");
    expect(currentSwitchTarget()).toEqual({ kind: "home" });
  });

  it("opens the last session from the list page", () => {
    visit("old");
    shell().setMainSurface({ kind: "agent-sessions" });
    expect(currentSwitchTarget()).toEqual({ kind: "session", key: "old" });
  });
});
