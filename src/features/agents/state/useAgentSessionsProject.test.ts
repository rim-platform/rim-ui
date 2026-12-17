import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../acp/agentRunner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../acp/agentRunner")>()),
  ...(await import("../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
  allowedAgentPrograms: vi.fn(() => Promise.resolve([])),
  findAgentPrograms: vi.fn((names: string[]) => Promise.resolve(names.map(() => null))),
}));
vi.mock("../../notifications/runtime/desktopNotification", () => ({
  showDesktopNotification: vi.fn(() => Promise.resolve()),
}));

import { fakeAcpAgent as agent, helloAnswer } from "../../../test/fakeAcpAgent";
import { makeProject } from "../../projects/__fixtures__/projects";
import { useProjectsStore } from "../../projects/state/useProjectsStore";
import type { ClaudeRimServers } from "../acp/agentRunner";
import { useAgentProgramsStore, type AgentProgramProfile } from "./useAgentProgramsStore";
import {
  agentSessionOf,
  reopenAgentSession,
  retryAgentSession,
  setAgentSessionDepsForTests,
  startAgentSession,
  stopAllAgentSessions,
  useAgentSessionsStore,
} from "./useAgentSessionsStore";
import { useConnectedAgentsStore } from "./useConnectedAgentsStore";

const PROGRAM_TOKEN = "rimagent_program-own-token-for-project-sessions-0123";

const PROFILE: AgentProgramProfile = {
  id: "p1",
  name: "Fake Agent",
  program: "fake-agent",
  resolvedProgram: "/usr/bin/fake-agent",
  args: [],
  defaultFolder: "/home/a/project",
  presetId: null,
  agentId: "own-agent",
  token: PROGRAM_TOKEN,
  addedAt: "2026-12-10T10:00:00.000Z",
};

const CLAUDE: AgentProgramProfile = { ...PROFILE, id: "p-claude", presetId: "claude-code" };

const found = vi.fn<(cwd: string, port: number) => Promise<ClaudeRimServers>>();

/** The bearer token in the `mcpServers` of the `index`th request for `method`, or `null`. */
function tokenSent(method: string, index = 0): string | null {
  const params = agent.requests(method)[index]?.params as
    { mcpServers: { name: string; headers: { value: string }[] }[] } | undefined;
  const header = params?.mcpServers[0]?.headers[0]?.value;
  return header === undefined ? null : header.replace(/^Bearer /u, "");
}

/** The token the project keeps for the profile's identity. */
function identityToken(projectId: string, profileId = PROFILE.id): string | undefined {
  return useProjectsStore.getState().projects.find((project) => project.id === projectId)?.local
    .identities[profileId]?.token;
}

async function ready(key: string): Promise<void> {
  await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
}

describe("sessions in a project read with the project's identity", () => {
  beforeEach(() => {
    agent.reset();
    agent
      .on("initialize", () => helloAnswer())
      .on("session/new", () => ({ sessionId: "sess_1" }))
      .on("session/load", () => ({}))
      .on("session/cancel", () => undefined);
    found.mockReset().mockResolvedValue({ names: [], readable: true });
    setAgentSessionDepsForTests({
      bridgeStatus: () =>
        Promise.resolve({ enabled: true, listening: true, error: null, port: 47821 }),
      claudeRimServers: found,
    });
    useAgentProgramsStore.setState({ profiles: [PROFILE, CLAUDE] });
    useConnectedAgentsStore.setState({ agents: [] });
    useProjectsStore.setState({
      projects: [
        makeProject("relay", "Relay", { w1: { all: false, channelIds: ["c1"] } }),
        makeProject("site", "Site", { w2: { all: true, channelIds: [] } }),
      ],
      lastOpenedId: null,
    });
  });

  afterEach(async () => {
    await stopAllAgentSessions();
    useAgentSessionsStore.setState({ recent: [] });
    useAgentProgramsStore.setState({ profiles: [] });
    useConnectedAgentsStore.setState({ agents: [] });
    useProjectsStore.setState({ projects: [], lastOpenedId: null });
    setAgentSessionDepsForTests({});
  });

  it("starts a session with the project's identity", async () => {
    const key = startAgentSession(PROFILE, "/home/a/project", "relay");
    await ready(key);
    const token = identityToken("relay");
    expect(token).toBeDefined();
    expect(tokenSent("session/new")).toBe(token);
    expect(JSON.stringify(agent.received)).not.toContain(PROGRAM_TOKEN);
    const identity = useConnectedAgentsStore.getState().agents[0];
    expect(identity).toMatchObject({ projectId: "relay", name: "Fake Agent in Relay" });
    expect(agentSessionOf(key)?.getSnapshot().rimAgentId).toBe(identity.id);
  });

  it("starts a team's lead with the program's lead identity, apart from its ordinary one", async () => {
    useProjectsStore.getState().setTeams("relay", {
      on: true,
      teams: [{ id: "t1", name: "Frontend", programs: {}, maxWorkers: 3, reportChannel: null }],
    });
    const member = startAgentSession(PROFILE, "/home/a/project", "relay");
    await ready(member);
    const lead = startAgentSession(PROFILE, "/home/a/project", "relay", "", {
      team: { role: "lead", teamId: "t1" },
    });
    await ready(lead);
    const project = useProjectsStore.getState().projects[0];
    const leadIdentity = project.local.leadIdentities.t1[PROFILE.id];
    expect(leadIdentity).toBeDefined();
    expect(leadIdentity.token).not.toBe(identityToken("relay"));
    expect(tokenSent("session/new", 1)).toBe(leadIdentity.token);
    expect(agentSessionOf(lead)?.getSnapshot().rimAgentId).toBe(leadIdentity.agentId);
    expect(
      useConnectedAgentsStore.getState().agents.find((item) => item.id === leadIdentity.agentId),
    ).toMatchObject({
      name: "Fake Agent, Frontend lead in Relay",
      projectId: "relay",
      leadOf: "t1",
    });
  });

  it("starts a worker with the project's ordinary identity", async () => {
    const key = startAgentSession(PROFILE, "/home/a/project-w", "relay", "", {
      team: {
        role: "worker",
        teamId: "t1",
        branch: "rim/w-abc123",
        worktree: "/home/a/project-w",
        leadName: "Fake Agent lead in Relay",
      },
    });
    await ready(key);
    expect(tokenSent("session/new")).toBe(identityToken("relay"));
    expect(useProjectsStore.getState().projects[0].local.leadIdentities).toEqual({});
  });

  describe("models", () => {
    const wire = (current: string) => ({
      id: "model",
      name: "Model",
      category: "model",
      type: "select",
      currentValue: current,
      options: [
        { value: "sonnet", name: "Sonnet" },
        { value: "opus", name: "Opus" },
      ],
    });

    beforeEach(() => {
      agent
        .on("session/new", () => ({ sessionId: "sess_1", configOptions: [wire("sonnet")] }))
        .on("session/set_config_option", (params) => ({
          configOptions: [wire((params as { value: string }).value)],
        }));
    });

    const withModel = (value: string) =>
      useProjectsStore.setState({
        projects: [
          makeProject(
            "relay",
            "Relay",
            { w1: { all: false, channelIds: ["c1"] } },
            { profileId: PROFILE.id, model: { configId: "model", value } },
          ),
        ],
      });
    const profile = () => useAgentProgramsStore.getState().profiles[0];

    it("keeps the models a session offered for the program", async () => {
      await ready(startAgentSession(PROFILE, "/home/a/project", "relay"));
      expect(profile().knownModels).toMatchObject({
        configId: "model",
        options: [
          { value: "sonnet", name: "Sonnet" },
          { value: "opus", name: "Opus" },
        ],
      });
    });

    it("uses the project's model and leaves the program's remembered one", async () => {
      useAgentProgramsStore.setState({
        profiles: [{ ...PROFILE, preferredModel: { configId: "model", value: "sonnet" } }, CLAUDE],
      });
      withModel("opus");
      const key = startAgentSession(profile(), "/home/a/project", "relay");
      await ready(key);
      expect(agent.requests("session/set_config_option")[0].params).toMatchObject({
        value: "opus",
      });
      expect(profile().preferredModel).toEqual({ configId: "model", value: "sonnet" });
    });

    it("uses a model given for a worker over the project's", async () => {
      withModel("sonnet");
      const key = startAgentSession(profile(), "/home/a/project", "relay", "", {
        team: null,
        model: { configId: "model", value: "opus" },
      });
      await ready(key);
      expect(agent.requests("session/set_config_option")[0].params).toMatchObject({
        value: "opus",
      });
    });

    it("does not apply it for another program than the project's", async () => {
      withModel("opus");
      await ready(startAgentSession(CLAUDE, "/home/a/project", "relay"));
      expect(agent.requests("session/set_config_option")).toHaveLength(0);
    });

    it("says so in the transcript when the agent no longer offers it", async () => {
      withModel("gpt-9");
      const key = startAgentSession(PROFILE, "/home/a/project", "relay");
      await ready(key);
      expect(agentSessionOf(key)?.getSnapshot().transcript).toMatchObject([
        {
          kind: "notice",
          text: "gpt-9 isn't offered any more, so the session uses Fake Agent's default.",
        },
      ]);
    });
  });

  it("reopens a session with the same identity", async () => {
    const key = startAgentSession(PROFILE, "/home/a/project", "relay");
    await ready(key);
    agent.on("session/prompt", () => ({ stopReason: "end_turn" }));
    await agentSessionOf(key)!.prompt("Hello");
    const token = identityToken("relay");
    // An agent keeps a session only from its first prompt.
    agent.on("session/prompt", () => ({ stopReason: "end_turn" }));
    await agentSessionOf(key)!.prompt("Hello");
    await stopAllAgentSessions();
    expect(reopenAgentSession(key)).toBeNull();
    await ready(key);
    expect(tokenSent("session/load")).toBe(token);
    expect(JSON.stringify(agent.received)).not.toContain(PROGRAM_TOKEN);
    expect(useConnectedAgentsStore.getState().agents).toHaveLength(1);
  });

  it("retries a session with the same identity", async () => {
    const key = startAgentSession(PROFILE, "/home/a/project", "relay");
    await ready(key);
    const token = identityToken("relay");
    expect(await retryAgentSession(key)).toBeNull();
    await vi.waitFor(() => expect(agent.requests("session/new")).toHaveLength(2));
    await ready(key);
    expect(tokenSent("session/new", 1)).toBe(token);
    expect(JSON.stringify(agent.received)).not.toContain(PROGRAM_TOKEN);
  });

  it("gives sessions in two projects their own tokens", async () => {
    const relay = startAgentSession(PROFILE, "/home/a/project", "relay");
    await ready(relay);
    const site = startAgentSession(PROFILE, "/home/a/project", "site");
    await ready(site);
    const relayToken = identityToken("relay");
    const siteToken = identityToken("site");
    expect(relayToken).not.toBe(siteToken);
    expect(tokenSent("session/new", 0)).toBe(relayToken);
    expect(tokenSent("session/new", 1)).toBe(siteToken);
    const projects = useConnectedAgentsStore
      .getState()
      .agents.map((item) => item.projectId)
      .sort();
    expect(projects).toEqual(["relay", "site"]);
  });

  it("hands over no RIM tools in a project that is gone, never the program's own token", async () => {
    const key = startAgentSession(PROFILE, "/home/a/project", "gone");
    await ready(key);
    expect(tokenSent("session/new")).toBeNull();
    expect(JSON.stringify(agent.received)).not.toContain(PROGRAM_TOKEN);
    expect(agentSessionOf(key)?.rimTools).toBe("no_identity");
    expect(useConnectedAgentsStore.getState().agents).toEqual([]);
  });

  it("uses the program's own identity outside projects", async () => {
    const key = startAgentSession(PROFILE, "/home/a/project");
    await ready(key);
    expect(tokenSent("session/new")).toBe(PROGRAM_TOKEN);
    expect(useConnectedAgentsStore.getState().agents).toEqual([]);
  });

  it("keeps what a Claude Code session found of Claude Code's own connections", async () => {
    found.mockResolvedValue({ names: ["rim"], readable: true });
    const key = startAgentSession(CLAUDE, "/home/a/project", "relay");
    await ready(key);
    expect(found).toHaveBeenCalledWith("/home/a/project", 47821);
    await vi.waitFor(() =>
      expect(useProjectsStore.getState().projects[0].local.ownRimConnections["p-claude"]).toEqual({
        names: ["rim"],
        readable: true,
      }),
    );
  });
});
