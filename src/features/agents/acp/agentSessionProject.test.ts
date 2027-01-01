import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./agentRunner", async () =>
  (await import("../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
);

import { fakeAcpAgent as agent, helloAnswer } from "../../../test/fakeAcpAgent";
import type { AgentBridgeStatus } from "../api/agentBridge";
import type { AgentProgramProfile } from "../state/useAgentProgramsStore";
import type { ClaudeRimServers } from "./agentRunner";
import { AgentSession, projectServerName, serverToolsRule } from "./agentSession";

const PROGRAM_TOKEN = "rimagent_program-own-token-0123456789abcdefghijklmn";
const PROJECT_TOKEN = "rimagent_project-identity-token-0123456789abcdefgh";

const PROFILE: AgentProgramProfile = {
  id: "profile-1",
  name: "Fake Agent",
  program: "fake-agent",
  resolvedProgram: "/usr/local/bin/fake-agent",
  args: [],
  defaultFolder: null,
  presetId: null,
  agentId: "agent-program",
  token: PROGRAM_TOKEN,
  addedAt: "2026-12-10T10:00:00.000Z",
};

const CLAUDE: AgentProgramProfile = { ...PROFILE, presetId: "claude-code", name: "Claude Code" };

const BRIDGE_ON: AgentBridgeStatus = { enabled: true, listening: true, error: null, port: 47821 };

const IDENTITY = { agentId: "agent-project", token: PROJECT_TOKEN };

function session(
  found: ClaudeRimServers | Error = { names: [], readable: true },
  bridge: AgentBridgeStatus = BRIDGE_ON,
) {
  const claudeRimServers = vi.fn((_cwd: string, _port: number) =>
    found instanceof Error ? Promise.reject(found) : Promise.resolve(found),
  );
  const subject = new AgentSession({
    bridgeStatus: () => Promise.resolve(bridge),
    claudeRimServers,
  });
  return { subject, claudeRimServers };
}

function scriptAgent() {
  agent
    .on("initialize", () => helloAnswer())
    .on("session/new", () => ({ sessionId: "sess_1" }))
    .on("session/load", () => ({}));
}

/** The `mcpServers` of the one session request `method` sent. */
function serversOf(method: string) {
  return (agent.requests(method)[0].params as { mcpServers: unknown }).mcpServers;
}

describe("AgentSession in a project", () => {
  beforeEach(() => {
    agent.reset();
    scriptAgent();
  });

  it("reads with the project's identity, under its own server name", async () => {
    const { subject } = session();
    await subject.start({ profile: PROFILE, cwd: "/p", identity: IDENTITY, projectSession: true });
    expect(serversOf("session/new")).toEqual([
      {
        type: "http",
        name: "rim-project",
        url: "http://127.0.0.1:47821/mcp",
        headers: [{ name: "Authorization", value: `Bearer ${PROJECT_TOKEN}` }],
      },
    ]);
    expect(JSON.stringify(agent.received)).not.toContain(PROGRAM_TOKEN);
    expect(subject.getSnapshot().rimAgentId).toBe("agent-project");
    expect(subject.rimTools).toBe("available");
  });

  it("reopens with the project's identity too", async () => {
    const { subject } = session();
    await subject.start({
      profile: PROFILE,
      cwd: "/p",
      reopen: "sess_old",
      identity: IDENTITY,
      projectSession: true,
    });
    expect(serversOf("session/load")).toEqual([
      expect.objectContaining({
        name: "rim-project",
        headers: [{ name: "Authorization", value: `Bearer ${PROJECT_TOKEN}` }],
      }),
    ]);
    expect(JSON.stringify(agent.received)).not.toContain(PROGRAM_TOKEN);
  });

  it("hands over no RIM tools at all without an identity, never the program's token", async () => {
    const { subject } = session();
    await subject.start({ profile: PROFILE, cwd: "/p", identity: "none", projectSession: true });
    expect(serversOf("session/new")).toEqual([]);
    expect(JSON.stringify(agent.received)).not.toContain(PROGRAM_TOKEN);
    expect(subject.rimTools).toBe("no_identity");
    expect(subject.getSnapshot().rimAgentId).toBeNull();
    expect(subject.status).toBe("ready");
  });

  it("reads with the program's own identity, as rim-session, outside projects", async () => {
    const { subject } = session();
    await subject.start({ profile: PROFILE, cwd: "/p" });
    expect(serversOf("session/new")).toEqual([
      expect.objectContaining({
        name: "rim-session",
        headers: [{ name: "Authorization", value: `Bearer ${PROGRAM_TOKEN}` }],
      }),
    ]);
    expect(subject.getSnapshot().rimAgentId).toBe("agent-program");
  });
});

describe("Claude Code's own connections to RIM", () => {
  beforeEach(() => {
    agent.reset();
    scriptAgent();
  });

  it("turns them off in a Claude Code project session, on a new session", async () => {
    const { subject, claudeRimServers } = session({ names: ["rim", "rim-local"], readable: true });
    await subject.start({ profile: CLAUDE, cwd: "/p", identity: IDENTITY, projectSession: true });
    expect(claudeRimServers).toHaveBeenCalledWith("/p", 47821);
    expect(agent.requests("session/new")[0].params).toMatchObject({
      cwd: "/p",
      _meta: { claudeCode: { options: { disallowedTools: ["mcp__rim", "mcp__rim-local"] } } },
    });
    expect(subject.getSnapshot()).toMatchObject({
      ownRimConnectionsOff: ["rim", "rim-local"],
      claudeSettingsReadable: true,
    });
  });

  it("turns them off when a project session is reopened", async () => {
    const { subject } = session({ names: ["rim"], readable: true });
    await subject.start({
      profile: CLAUDE,
      cwd: "/p",
      reopen: "sess_old",
      identity: IDENTITY,
      projectSession: true,
    });
    expect(agent.requests("session/load")[0].params).toMatchObject({
      sessionId: "sess_old",
      _meta: { claudeCode: { options: { disallowedTools: ["mcp__rim"] } } },
    });
  });

  it("names its own server apart from one of Claude Code's that it turns off", async () => {
    const { subject } = session({ names: ["rim-project", "rim-project-2__x"], readable: true });
    await subject.start({ profile: CLAUDE, cwd: "/p", identity: IDENTITY, projectSession: true });
    const params = agent.requests("session/new")[0].params as {
      mcpServers: { name: string }[];
      _meta: { claudeCode: { options: { disallowedTools: string[] } } };
    };
    expect(params._meta.claudeCode.options.disallowedTools).toEqual([
      "mcp__rim-project",
      "mcp__rim-project-2",
    ]);
    expect(params.mcpServers.map((server) => server.name)).toEqual(["rim-project-3"]);
  });

  it("sends nothing extra when there are none, and notes what it found", async () => {
    const { subject } = session({ names: [], readable: true });
    await subject.start({ profile: CLAUDE, cwd: "/p", identity: IDENTITY, projectSession: true });
    expect(agent.requests("session/new")[0].params).not.toHaveProperty("_meta");
    expect(subject.getSnapshot()).toMatchObject({
      ownRimConnectionsOff: [],
      claudeSettingsReadable: true,
    });
  });

  it("notes settings it could not read", async () => {
    const { subject } = session(new Error("ipc_unavailable"));
    await subject.start({ profile: CLAUDE, cwd: "/p", identity: IDENTITY, projectSession: true });
    expect(agent.requests("session/new")[0].params).not.toHaveProperty("_meta");
    expect(subject.getSnapshot()).toMatchObject({
      ownRimConnectionsOff: [],
      claudeSettingsReadable: false,
    });
  });

  it("does not look outside projects, or for other agents", async () => {
    const outside = session({ names: ["rim"], readable: true });
    await outside.subject.start({ profile: CLAUDE, cwd: "/p" });
    expect(outside.claudeRimServers).not.toHaveBeenCalled();
    expect(agent.requests("session/new")[0].params).not.toHaveProperty("_meta");
    expect(outside.subject.getSnapshot().ownRimConnectionsOff).toBeNull();

    agent.reset();
    scriptAgent();
    const other = session({ names: ["rim"], readable: true });
    await other.subject.start({
      profile: PROFILE,
      cwd: "/p",
      identity: IDENTITY,
      projectSession: true,
    });
    expect(other.claudeRimServers).not.toHaveBeenCalled();
    expect(agent.requests("session/new")[0].params).not.toHaveProperty("_meta");
    expect(other.subject.getSnapshot().ownRimConnectionsOff).toBeNull();
  });
});

describe("projectServerName", () => {
  it("keeps rim-project unless a rule would turn it off", () => {
    expect(projectServerName([])).toBe("rim-project");
    expect(projectServerName(["mcp__rim", "mcp__rim-local"])).toBe("rim-project");
    expect(projectServerName(["mcp__rim-project"])).toBe("rim-project-2");
  });
});

describe("serverToolsRule", () => {
  it("names a whole server as Claude Code's permission rules match it", () => {
    expect(serverToolsRule("rim")).toBe("mcp__rim");
    expect(serverToolsRule("rim-local")).toBe("mcp__rim-local");
    expect(serverToolsRule("rim local.v2")).toBe("mcp__rim_local_v2");
    expect(serverToolsRule("a__b")).toBe("mcp__a");
    expect(serverToolsRule("x_")).toBe("mcp__x");
  });
});
