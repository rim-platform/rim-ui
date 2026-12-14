import { describe, expect, it } from "vitest";

import { makeProject } from "../../projects/__fixtures__/projects";
import type { AgentProgramProfile } from "../state/useAgentProgramsStore";
import type { RecordEntry } from "../state/useAgentRecordStore";
import type { ConnectedAgent } from "../state/useConnectedAgentsStore";
import { agentRows, type AgentRowsInput } from "./agentRows";

function agent(id: string, name: string, more: Partial<ConnectedAgent> = {}): ConnectedAgent {
  return {
    id,
    name,
    tokenHash: `hash-${id}`,
    pairedAt: "2026-12-01T10:00:00.000Z",
    grants: {},
    pluginApprovals: {},
    commandApprovals: [],
    projectId: null,
    ...more,
  };
}

function profile(id: string, name: string, agentId: string): AgentProgramProfile {
  return {
    id,
    name,
    program: "claude-agent-acp",
    resolvedProgram: "/usr/bin/claude-agent-acp",
    args: [],
    defaultFolder: null,
    presetId: "claude-code",
    agentId,
    token: `rimagent_${id}`,
    addedAt: "2026-12-01T10:00:00.000Z",
  };
}

function entry(agentId: string, at: string): RecordEntry {
  return {
    at,
    agentId,
    agentName: agentId,
    tool: "rim_read_messages",
    workspaceId: "w1",
    channelId: "c1",
    query: false,
    messageIds: ["m1"],
    refused: false,
  };
}

function rows(input: Partial<AgentRowsInput>) {
  return agentRows({
    agents: [],
    profiles: [],
    projects: [],
    recordEntries: [],
    liveSessionProfileIds: new Set(),
    ...input,
  });
}

describe("agentRows", () => {
  it("joins a program RIM starts and its agent into one row", () => {
    const result = rows({
      agents: [agent("a1", "Claude Code")],
      profiles: [profile("p1", "Claude Code", "a1")],
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      agent: { id: "a1" },
      profile: { id: "p1" },
      startedBy: "rim",
      lastUsedAt: null,
      sessionRunning: false,
      projects: [],
    });
  });

  it("keeps a row for a program whose agent is missing", () => {
    const result = rows({ profiles: [profile("p1", "Claude Code", "gone")] });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ agent: null, profile: { id: "p1" }, startedBy: "rim" });
  });

  it("lists an agent started outside RIM on its own", () => {
    const result = rows({ agents: [agent("a1", "Codex")] });
    expect(result[0]).toMatchObject({ agent: { id: "a1" }, profile: null, startedBy: "outside" });
  });

  it("puts a program's project identities under its row, not in rows of their own", () => {
    const result = rows({
      agents: [
        agent("a1", "Claude Code"),
        agent("id-relay", "Claude Code in Relay", { projectId: "relay" }),
        agent("id-site", "Claude Code in Site", { projectId: "site" }),
        agent("id-stale", "Claude Code in Old", { projectId: "other" }),
      ],
      profiles: [profile("p1", "Claude Code", "a1")],
      projects: [
        makeProject(
          "relay",
          "Relay",
          {},
          { identities: { p1: { agentId: "id-relay", token: "t" } } },
        ),
        makeProject("site", "Site", {}, { identities: { p1: { agentId: "id-site", token: "t" } } }),
        // Its identity points at an agent of another project, so it is not listed.
        makeProject("old", "Old", {}, { identities: { p1: { agentId: "id-stale", token: "t" } } }),
        makeProject("none", "None", {}, { identities: { p1: { agentId: "missing", token: "t" } } }),
      ],
    });
    expect(result).toHaveLength(1);
    expect(result[0].projects).toEqual([
      { projectId: "relay", projectName: "Relay", agentId: "id-relay" },
      { projectId: "site", projectName: "Site", agentId: "id-site" },
    ]);
  });

  it("takes the last use from the newer of the record and the bridge's last sighting", () => {
    const result = rows({
      agents: [
        agent("a1", "A", { lastSeenAt: "2026-12-10T09:00:00.000Z" }),
        agent("a2", "B", { lastSeenAt: "2026-12-10T08:00:00.000Z" }),
        agent("a3", "C"),
      ],
      recordEntries: [
        entry("a1", "2026-12-10T08:30:00.000Z"),
        entry("a2", "2026-12-10T10:00:00.000Z"),
        entry("a2", "2026-12-10T07:00:00.000Z"),
        entry("a3", "2026-12-09T07:00:00.000Z"),
      ],
    });
    const byId = Object.fromEntries(result.map((row) => [row.agent?.id, row.lastUsedAt]));
    expect(byId).toEqual({
      a1: "2026-12-10T09:00:00.000Z",
      a2: "2026-12-10T10:00:00.000Z",
      a3: "2026-12-09T07:00:00.000Z",
    });
  });

  it("says a session is running only for the profile that has one", () => {
    const result = rows({
      agents: [agent("a1", "A"), agent("a2", "B")],
      profiles: [profile("p1", "A", "a1"), profile("p2", "B", "a2")],
      liveSessionProfileIds: new Set(["p2"]),
    });
    const byId = Object.fromEntries(result.map((row) => [row.agent?.id, row.sessionRunning]));
    expect(byId).toEqual({ a1: false, a2: true });
  });

  it("sorts a running session first, then the newest use, then the never used by name", () => {
    const result = rows({
      agents: [
        agent("never-b", "Beta"),
        agent("old", "Old", { lastSeenAt: "2026-12-01T10:00:00.000Z" }),
        agent("never-a", "alpha"),
        agent("new", "New", { lastSeenAt: "2026-12-10T10:00:00.000Z" }),
        agent("running", "Zed"),
      ],
      profiles: [profile("p-running", "Zed", "running"), profile("p-gone", "Gamma", "gone")],
      liveSessionProfileIds: new Set(["p-running"]),
    });
    expect(result.map((row) => row.agent?.name ?? row.profile?.name)).toEqual([
      "Zed",
      "New",
      "Old",
      "alpha",
      "Beta",
      "Gamma",
    ]);
  });
});
