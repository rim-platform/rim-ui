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
import { postingOf } from "../runtime/appPosting";
import { useAgentProgramsStore, type AgentProgramProfile } from "./useAgentProgramsStore";
import {
  agentSessionOf,
  endLeadWorkers,
  onWorkersEnding,
  reopenAgentSession,
  retryAgentSession,
  setAgentSessionDepsForTests,
  startAgentSession,
  stopAllAgentSessions,
  useAgentSessionsStore,
  type SessionTeam,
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

  describe("a team's leads", () => {
    const LEAD: SessionTeam = { role: "lead", teamId: "t1", folder: null };

    beforeEach(() => {
      agent.separateRuns = true;
      useProjectsStore.getState().setTeams("relay", {
        on: true,
        teams: [
          {
            id: "t1",
            name: "Frontend",
            programs: {},
            maxWorkers: 3,
            reportChannel: null,
            leadInstructions: "",
            workerInstructions: "",
          },
        ],
      });
      agent.on("session/prompt", () => ({ stopReason: "end_turn" }));
    });

    const startLead = (name = "") =>
      startAgentSession(PROFILE, "/home/a/project", "relay", name, { team: LEAD });
    const leadAgents = () =>
      useConnectedAgentsStore.getState().agents.filter((item) => item.leadOf !== undefined);
    const identityOf = (key: string) => leadAgents().find((item) => item.leadKey === key);

    it("each start with an identity of their own, apart from the program's ordinary one", async () => {
      const member = startAgentSession(PROFILE, "/home/a/project", "relay");
      await ready(member);
      const one = startLead();
      await ready(one);
      const two = startLead("Read receipts");
      await ready(two);
      expect(leadAgents()).toHaveLength(2);
      expect(identityOf(one)).toMatchObject({
        name: "Fake Agent, Frontend lead in Relay",
        projectId: "relay",
        leadOf: "t1",
      });
      expect(identityOf(two)?.name).toBe("Fake Agent, Frontend lead: Read receipts");
      const tokens = [0, 1, 2].map((index) => tokenSent("session/new", index));
      expect(tokens[0]).toBe(identityToken("relay"));
      expect(new Set(tokens).size).toBe(3);
      expect(agentSessionOf(one)?.getSnapshot().rimAgentId).toBe(identityOf(one)?.id);
      expect(agentSessionOf(two)?.getSnapshot().rimAgentId).toBe(identityOf(two)?.id);
    });

    it("are disconnected one by one as they end, and the program's own identity never", async () => {
      const member = startAgentSession(PROFILE, "/home/a/project", "relay");
      await ready(member);
      const one = startLead();
      await ready(one);
      const two = startLead();
      await ready(two);
      await agentSessionOf(one)!.stop();
      expect(leadAgents().map((item) => item.leadKey)).toEqual([two]);
      agent.exit({ code: 1, signal: null, reason: "exited" });
      await vi.waitFor(() => expect(leadAgents()).toEqual([]));
      expect(useConnectedAgentsStore.getState().agents).toHaveLength(1);
    });

    it("leave no identity when they end while it is being made", async () => {
      const ending = startLead();
      const other = startLead();
      await agentSessionOf(ending)!.stop();
      await ready(other);
      expect(leadAgents().map((item) => item.leadKey)).toEqual([other]);
      expect(agentSessionOf(ending)?.status).toBe("ended");
      expect(agent.requests("session/new")).toHaveLength(1);
    });

    it("leave no identity when the account locks while it is being made", async () => {
      startLead();
      await stopAllAgentSessions();
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
      expect(leadAgents()).toEqual([]);
    });

    it("get a new identity when tried again, after the old one and their workers are gone", async () => {
      const key = startLead();
      await ready(key);
      const before = identityOf(key)!.id;
      const seen: string[][] = [];
      const off = useConnectedAgentsStore.subscribe(() => {
        const ids = leadAgents().map((item) => item.id);
        // A worker's identity coming or going leaves the leads as they were.
        if (seen.length === 0 || seen[seen.length - 1].join() !== ids.join()) seen.push(ids);
      });
      const ending = vi.fn();
      const offWorkers = onWorkersEnding(() => ending(leadAgents().map((item) => item.id)));
      const worker = startAgentSession(PROFILE, "/home/a/project-w", "relay", "", {
        team: {
          role: "worker",
          teamId: "t1",
          leadKey: key,
          branch: "rim/w-abc123",
          worktree: "/home/a/project-w",
          leadName: "Lead",
        },
      });
      await ready(worker);
      seen.length = 0;
      seen.push([before]);
      expect(await retryAgentSession(key)).toBeNull();
      await ready(key);
      const after = identityOf(key)!.id;
      expect(after).not.toBe(before);
      expect(seen).toEqual([[before], [], [after]]);
      expect(ending).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => expect(agentSessionOf(worker)).toBeUndefined());
      expect(tokenSent("session/new", 2)).not.toBe(tokenSent("session/new", 0));
      off();
      offWorkers();
    });

    it("get a new identity when reopened, also while another lead runs", async () => {
      const key = startLead("Search");
      await ready(key);
      await agentSessionOf(key)!.prompt("Hello");
      const before = identityOf(key)!.id;
      await agentSessionOf(key)!.stop();
      const other = startLead();
      await ready(other);
      const kept = identityOf(other)!.id;
      expect(reopenAgentSession(key)).toBeNull();
      await ready(key);
      expect(identityOf(key)!.id).not.toBe(before);
      expect(identityOf(key)!.name).toBe("Fake Agent, Frontend lead: Search");
      expect(identityOf(other)!.id).toBe(kept);
      expect(leadAgents()).toHaveLength(2);
    });
  });

  describe("a team's workers", () => {
    const startWorker = (teamId = "t1", name = "") =>
      startAgentSession(PROFILE, "/home/a/project-w", "relay", name, {
        team: {
          role: "worker",
          teamId,
          leadKey: "k-lead",
          branch: "rim/w-abc123",
          worktree: "/home/a/project-w",
          leadName: "Fake Agent lead in Relay",
        },
      });
    const workerOf = (key: string) =>
      useConnectedAgentsStore.getState().agents.find((item) => item.workerKey === key);

    beforeEach(() => {
      agent.separateRuns = true;
      const { teams } = useProjectsStore.getState().projects[0].local;
      useProjectsStore.getState().setTeams("relay", {
        ...teams,
        on: true,
        teams: [
          {
            id: "t1",
            name: "Frontend",
            programs: {},
            maxWorkers: 3,
            reportChannel: null,
            leadInstructions: "",
            workerInstructions: "",
          },
        ],
      });
      const { change, setPosting } = useProjectsStore.getState();
      change("relay", {
        name: "Relay",
        places: { w1: { all: false, channelIds: ["c1"] } },
        folder: null,
        profileId: null,
        model: null,
        agentsRead: true,
      });
      setPosting("relay", { kind: "all" });
    });

    it("read with an identity of their own, never the program's, which asks before it posts", async () => {
      const member = startAgentSession(PROFILE, "/home/a/project", "relay");
      await ready(member);
      const key = startWorker("t1", "Fix build");
      await ready(key);
      const identity = workerOf(key)!;
      expect(identity.name).toBe("Fake Agent, Frontend worker: Fix build");
      expect(identity.leadOf).toBeUndefined();
      expect(tokenSent("session/new", 1)).not.toBe(identityToken("relay"));
      expect(agentSessionOf(key)?.getSnapshot().rimAgentId).toBe(identity.id);
      expect(postingOf(identity.id)).toEqual({ kind: "ask" });
      expect(postingOf(agentSessionOf(member)!.getSnapshot().rimAgentId!)).toEqual({ kind: "all" });
    });

    it("lose it when they end", async () => {
      const one = startWorker();
      const two = startWorker();
      await Promise.all([ready(one), ready(two)]);
      await agentSessionOf(one)!.stop();
      expect(workerOf(one)).toBeUndefined();
      expect(workerOf(two)).toBeDefined();
    });

    it("lose it with their lead, also when their program can't be stopped", async () => {
      const key = startWorker();
      await ready(key);
      const session = agentSessionOf(key)!;
      const stop = vi.spyOn(session, "stop").mockRejectedValue(new Error("stuck"));
      await endLeadWorkers("k-lead");
      expect(agentSessionOf(key)).toBeUndefined();
      expect(workerOf(key)).toBeUndefined();
      stop.mockRestore();
      await session.stop();
    });

    it("leave none when they end while it is being made", async () => {
      const key = startWorker();
      await agentSessionOf(key)!.stop();
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
      expect(useConnectedAgentsStore.getState().agents).toEqual([]);
    });

    it("start without RIM when none can be made, and never with the program's", async () => {
      const key = startWorker("t9");
      await ready(key);
      expect(agentSessionOf(key)?.getSnapshot().rimAgentId).toBeNull();
      expect(tokenSent("session/new")).toBeNull();
      expect(useConnectedAgentsStore.getState().agents).toEqual([]);
    });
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
