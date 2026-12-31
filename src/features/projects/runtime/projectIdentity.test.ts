import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../agents/acp/agentRunner", () => ({
  allowAgentProgram: vi.fn(() => Promise.resolve(true)),
  forgetAgentProgram: vi.fn(() => Promise.resolve()),
  allowedAgentPrograms: vi.fn(() => Promise.resolve([])),
  findAgentPrograms: vi.fn((names: string[]) => Promise.resolve(names.map(() => null))),
}));

const agentTeam = vi.hoisted(() => ({
  stopTeam: vi.fn((_projectId: string) => Promise.resolve()),
}));
vi.mock("./agentTeam", () => agentTeam);

import { disconnectAgent, removeAgentProgram } from "../../agents/acp/agentPrograms";
import type { AgentSession } from "../../agents/acp/agentSession";
import { sha256Base64Url } from "../../agents/runtime/agentCrypto";
import {
  useAgentProgramsStore,
  type AgentProgramProfile,
} from "../../agents/state/useAgentProgramsStore";
import {
  useRunningAgentSessionsStore,
  type SessionTeam,
} from "../../agents/state/useAgentSessionsStore";
import {
  useConnectedAgentsStore,
  type ConnectedAgent,
} from "../../agents/state/useConnectedAgentsStore";
import { makeProject } from "../__fixtures__/projects";
import { useProjectsStore, type Project } from "../state/useProjectsStore";
import {
  applyProjectGrants,
  dropEndedTeamIdentities,
  dropOrphanIdentities,
  projectGrants,
} from "./projectGrants";
import {
  deleteProject,
  disconnectProjectIdentity,
  dropDeletedProject,
  ensureProjectIdentity,
  makeLeadIdentity,
  makeWorkerIdentity,
  revokeLeadIdentity,
  revokeProjectIdentities,
  revokeTeamIdentities,
  revokeWorkerIdentity,
} from "./projectIdentity";

function profile(id: string, name: string): AgentProgramProfile {
  return {
    id,
    name,
    program: `/usr/bin/${id}`,
    resolvedProgram: `/usr/bin/${id}`,
    args: [],
    defaultFolder: null,
    presetId: null,
    agentId: `own-${id}`,
    token: `rimagent_own-token-of-${id}`,
    addedAt: "2026-12-10T10:00:00.000Z",
  };
}

const CLAUDE = profile("p-claude", "Claude Code");
const CODEX = profile("p-codex", "Codex");

/** A team with `id` and `name` and nothing allowed. */
function team(id: string, name: string) {
  return { id, name, programs: {}, maxWorkers: 3, reportChannel: null };
}

const RELAY = makeProject(
  "relay",
  "Relay",
  { w1: { all: false, channelIds: ["c1"] } },
  { teams: { on: true, teams: [team("t1", "Frontend"), team("t2", "DevOps")] } },
);
const SITE = makeProject(
  "site",
  "Site",
  { w2: { all: true, channelIds: [] } },
  { teams: { on: true, teams: [team("t1", "Docs")] } },
);

function ownAgent(id: string): ConnectedAgent {
  return {
    id,
    name: id,
    tokenHash: `hash-${id}`,
    pairedAt: "2026-12-10T10:00:00.000Z",
    grants: { w1: { all: true, channelIds: [] } },
    pluginApprovals: {},
    commandApprovals: [],
    projectId: null,
  };
}

const agents = () => useConnectedAgentsStore.getState().agents;
const agentOf = (id: string) => agents().find((agent) => agent.id === id);
const projectOf = (id: string) =>
  useProjectsStore.getState().projects.find((project) => project.id === id) as Project;

function setReads(id: string, agentsRead: boolean, places = projectOf(id).about.places) {
  const { about, local } = projectOf(id);
  useProjectsStore.getState().change(id, {
    name: about.name,
    places,
    folder: local.folder,
    profileId: local.profileId,
    agentsRead,
  });
}

describe("project identities", () => {
  beforeEach(() => {
    useAgentProgramsStore.setState({ profiles: [CLAUDE, CODEX] });
    useConnectedAgentsStore.setState({
      agents: [ownAgent("own-p-claude"), ownAgent("own-p-codex"), ownAgent("paired")],
    });
    useProjectsStore.setState({ projects: [RELAY, SITE], lastOpenedId: null });
  });

  afterEach(() => {
    useAgentProgramsStore.setState({ profiles: [] });
    useConnectedAgentsStore.setState({ agents: [] });
    useProjectsStore.setState({ projects: [], lastOpenedId: null });
    agentTeam.stopTeam.mockClear();
  });

  it("makes a separate identity for the program in the project, with nothing granted while reads are off", async () => {
    const identity = await ensureProjectIdentity("relay", CLAUDE);
    expect(identity).not.toBeNull();
    expect(identity?.token).toMatch(/^rimagent_/u);
    expect(identity?.token).not.toBe(CLAUDE.token);
    const agent = agentOf(identity!.agentId);
    expect(agent).toMatchObject({
      name: "Claude Code in Relay",
      projectId: "relay",
      grants: {},
      pluginApprovals: {},
      commandApprovals: [],
    });
    expect(agent?.tokenHash).toBe(await sha256Base64Url(identity!.token));
    expect(projectOf("relay").local.identities).toEqual({ "p-claude": identity });
    expect(JSON.stringify(agents())).not.toContain(identity!.token);
  });

  it("keeps the identity while its agent is connected, and shares one between two sessions", async () => {
    const [first, second] = await Promise.all([
      ensureProjectIdentity("relay", CLAUDE),
      ensureProjectIdentity("relay", CLAUDE),
    ]);
    expect(second).toEqual(first);
    expect(await ensureProjectIdentity("relay", CLAUDE)).toEqual(first);
    expect(agents().filter((agent) => agent.projectId === "relay")).toHaveLength(1);
  });

  it("gives each project its own identity for the same program", async () => {
    const relay = await ensureProjectIdentity("relay", CLAUDE);
    const site = await ensureProjectIdentity("site", CLAUDE);
    expect(relay?.agentId).not.toBe(site?.agentId);
    expect(relay?.token).not.toBe(site?.token);
    expect(agentOf(site!.agentId)?.projectId).toBe("site");
  });

  it("mints with the grants the project allows at that moment", async () => {
    setReads("relay", true);
    const identity = await ensureProjectIdentity("relay", CLAUDE);
    expect(agentOf(identity!.agentId)?.grants).toEqual({ w1: { all: false, channelIds: ["c1"] } });
  });

  it("makes none for a project or a program that is gone", async () => {
    expect(await ensureProjectIdentity("gone", CLAUDE)).toBeNull();
    const pending = ensureProjectIdentity("relay", CLAUDE);
    useProjectsStore.getState().remove("relay");
    expect(await pending).toBeNull();
    const removed = ensureProjectIdentity("site", CODEX);
    useAgentProgramsStore.setState({ profiles: [CLAUDE] });
    expect(await removed).toBeNull();
    expect(agents().filter((agent) => agent.projectId !== null)).toEqual([]);
  });

  it("makes a new identity once the old one was disconnected elsewhere", async () => {
    const first = await ensureProjectIdentity("relay", CLAUDE);
    useConnectedAgentsStore.getState().revoke(first!.agentId);
    const second = await ensureProjectIdentity("relay", CLAUDE);
    expect(second?.agentId).not.toBe(first?.agentId);
    expect(projectOf("relay").local.identities["p-claude"]).toEqual(second);
  });

  describe("worker identities", () => {
    /** Puts a stand-in session of the worker `key` of team `teamId` in memory. */
    function workerSession(key: string, profileId: string, teamId = "t1", status = "working") {
      const session = { status, getSnapshot: () => ({ profileId }) };
      const place: SessionTeam = {
        role: "worker",
        teamId,
        leadKey: "lead",
        branch: "rim/w-abc123",
        worktree: "/home/a/w",
        leadName: "Lead",
      };
      useRunningAgentSessionsStore.setState((state) => ({
        sessions: { ...state.sessions, [key]: session as unknown as AgentSession },
        teams: { ...state.teams, [key]: place },
      }));
    }

    const make = (key: string, title: string | null = null, program = CLAUDE) =>
      makeWorkerIdentity("relay", key, program, title);

    afterEach(() => useRunningAgentSessionsStore.setState({ sessions: {}, teams: {} }));

    it("makes one apart from the program's, marked as the worker's and as no lead's", async () => {
      setReads("relay", true);
      workerSession("w1", CLAUDE.id);
      const member = await ensureProjectIdentity("relay", CLAUDE);
      const worker = await make("w1");
      expect(worker?.agentId).not.toBe(member?.agentId);
      expect(worker?.token).not.toBe(member?.token);
      const agent = agentOf(worker!.agentId)!;
      expect(agent).toMatchObject({
        name: "Claude Code, Frontend worker in Relay",
        projectId: "relay",
        workerKey: "w1",
        grants: { w1: { all: false, channelIds: ["c1"] } },
      });
      expect("leadOf" in agent || "leadKey" in agent).toBe(false);
      expect(projectOf("relay").local.identities).toEqual({ "p-claude": member });
      const named = await make("w1", "Fix build");
      expect(agentOf(named!.agentId)?.name).toBe("Claude Code, Frontend worker: Fix build");
      expect(agentOf(worker!.agentId)).toBeUndefined();
    });

    it("makes none for a session that is no worker's, or whose team is gone", async () => {
      expect(await make("nobody")).toBeNull();
      workerSession("w1", CLAUDE.id, "t9");
      expect(await make("w1")).toBeNull();
      workerSession("w2", CLAUDE.id);
      const making = make("w2");
      useProjectsStore.getState().setTeams("relay", { on: true, teams: [team("t2", "DevOps")] });
      expect(await making).toBeNull();
      expect(agents().filter((agent) => agent.projectId !== null)).toEqual([]);
    });

    it("leaves none when the worker ends while it is made, and ends one worker's alone", async () => {
      workerSession("w1", CLAUDE.id);
      workerSession("w2", CLAUDE.id);
      const other = await make("w2");
      const ending = make("w1");
      revokeWorkerIdentity("w1");
      expect(await ending).toBeNull();
      expect(agents().filter((agent) => agent.workerKey !== undefined)).toEqual([
        agentOf(other!.agentId),
      ]);
      revokeWorkerIdentity("w2");
      expect(agentOf(other!.agentId)).toBeUndefined();
    });

    it("go with their program, their team and their project", async () => {
      workerSession("w1", CLAUDE.id);
      workerSession("w2", CODEX.id);
      workerSession("w3", CLAUDE.id, "t2");
      const claude = await make("w1");
      const codex = await make("w2", null, CODEX);
      const devops = await make("w3");
      revokeTeamIdentities("relay", "t2");
      expect(agentOf(devops!.agentId)).toBeUndefined();
      expect(agentOf(claude!.agentId)).toBeDefined();
      revokeProjectIdentities("relay", CLAUDE.id);
      expect(agentOf(claude!.agentId)).toBeUndefined();
      expect(agentOf(codex!.agentId)).toBeDefined();
      deleteProject("relay");
      expect(agentOf(codex!.agentId)).toBeUndefined();
    });

    it("on load, are disconnected unless their session is live", async () => {
      workerSession("live", CLAUDE.id);
      workerSession("ended", CLAUDE.id, "t1", "ended");
      const live = await make("live");
      const ended = await make("ended");
      dropEndedTeamIdentities();
      expect(agentOf(live!.agentId)).toBeDefined();
      expect(agentOf(ended!.agentId)).toBeUndefined();
    });
  });

  describe("where a project's agents post without asking", () => {
    const CHOSEN = { kind: "chosen" as const, channels: { w1: ["c1"] } };

    it("starts a new run for the project's identities when it changes, and for no other", async () => {
      setReads("relay", true);
      const member = await ensureProjectIdentity("relay", CLAUDE);
      const lead = await makeLeadIdentity("relay", "t1", "k1", CLAUDE, null);
      const site = await ensureProjectIdentity("site", CLAUDE);
      const changedAt = (id: string) => agentOf(id)?.scopeChangedAt;
      expect(changedAt(member!.agentId)).toBeUndefined();
      useProjectsStore.getState().setPosting("relay", CHOSEN);
      expect(changedAt(member!.agentId)).toBeDefined();
      expect(changedAt(lead!.agentId)).toBeDefined();
      expect(changedAt(site!.agentId)).toBeUndefined();
      expect(changedAt("paired")).toBeUndefined();
    });

    it("starts none when it is set to what it was", async () => {
      setReads("relay", true);
      useProjectsStore.getState().setPosting("relay", CHOSEN);
      const member = await ensureProjectIdentity("relay", CLAUDE);
      useProjectsStore.getState().setPosting("relay", { ...CHOSEN });
      useProjectsStore.getState().opened("relay");
      expect(agentOf(member!.agentId)?.scopeChangedAt).toBeUndefined();
    });
  });

  describe("lead identities", () => {
    /** Puts a stand-in session of the lead `key` in memory, running `profileId`'s program. */
    function leadSession(key: string, profileId: string, status = "working") {
      const session = { status, getSnapshot: () => ({ profileId }) };
      useRunningAgentSessionsStore.setState((state) => ({
        sessions: { ...state.sessions, [key]: session as unknown as AgentSession },
      }));
    }

    const make = (
      leadKey: string,
      {
        project = "relay",
        team: teamId = "t1",
        program = CLAUDE,
        title = null as string | null,
      } = {},
    ) => makeLeadIdentity(project, teamId, leadKey, program, title);

    afterEach(() => useRunningAgentSessionsStore.setState({ sessions: {} }));

    it("makes one apart from the program's ordinary one, marked with its team and session", async () => {
      setReads("relay", true);
      const member = await ensureProjectIdentity("relay", CLAUDE);
      const lead = await make("k1");
      expect(lead?.agentId).not.toBe(member?.agentId);
      expect(lead?.token).not.toBe(member?.token);
      expect(agentOf(lead!.agentId)).toMatchObject({
        name: "Claude Code, Frontend lead in Relay",
        projectId: "relay",
        leadOf: "t1",
        leadKey: "k1",
        grants: { w1: { all: false, channelIds: ["c1"] } },
      });
      expect("leadOf" in agentOf(member!.agentId)!).toBe(false);
      expect(projectOf("relay").local.identities).toEqual({ "p-claude": member });
      expect(JSON.stringify(projectOf("relay"))).not.toContain(lead!.token);
    });

    it("names it after what the lead is named", async () => {
      const lead = await make("k1", { title: "Read receipts" });
      expect(agentOf(lead!.agentId)?.name).toBe("Claude Code, Frontend lead: Read receipts");
    });

    it("gives two leads of the same program and team different identities", async () => {
      const [one, two] = await Promise.all([make("k1"), make("k2")]);
      expect(one?.agentId).not.toBe(two?.agentId);
      expect(one?.token).not.toBe(two?.token);
      expect(agentOf(one!.agentId)?.leadKey).toBe("k1");
      expect(agentOf(two!.agentId)?.leadKey).toBe("k2");
    });

    it("ending one lead disconnects only its own identity", async () => {
      const member = await ensureProjectIdentity("relay", CLAUDE);
      const one = await make("k1");
      const two = await make("k2");
      revokeLeadIdentity("k1");
      expect(agentOf(one!.agentId)).toBeUndefined();
      expect(agentOf(two!.agentId)).toBeDefined();
      expect(agentOf(member!.agentId)).toBeDefined();
      expect(agentOf("paired")).toBeDefined();
    });

    it("leaves none when the lead ends while its identity is being made, and another lead's stays", async () => {
      const ending = make("k1");
      const other = make("k2");
      revokeLeadIdentity("k1");
      expect(await ending).toBeNull();
      const kept = await other;
      expect(agents().filter((agent) => agent.projectId === "relay")).toEqual([
        agentOf(kept!.agentId),
      ]);
    });

    it("keeps the new identity when a lead starts again before the first one was made", async () => {
      const first = make("k1");
      revokeLeadIdentity("k1");
      const second = make("k1");
      expect(await first).toBeNull();
      const kept = await second;
      expect(agentOf(kept!.agentId)?.leadKey).toBe("k1");
      expect(agents().filter((agent) => agent.leadKey === "k1")).toHaveLength(1);
    });

    it("replaces an identity the same lead still had", async () => {
      const first = await make("k1");
      const second = await make("k1");
      expect(agentOf(first!.agentId)).toBeUndefined();
      expect(agentOf(second!.agentId)).toBeDefined();
    });

    it("makes none for a project, a team or a program that is gone", async () => {
      expect(await make("k1", { project: "gone" })).toBeNull();
      expect(await make("k1", { team: "t9" })).toBeNull();
      const removed = make("k1", { project: "site", program: CODEX });
      useAgentProgramsStore.setState({ profiles: [CLAUDE] });
      expect(await removed).toBeNull();
      const teamRemoved = make("k1", { team: "t2" });
      useProjectsStore.getState().setTeams("relay", { on: true, teams: [team("t1", "Frontend")] });
      expect(await teamRemoved).toBeNull();
      const projectRemoved = make("k1");
      useProjectsStore.getState().remove("relay");
      expect(await projectRemoved).toBeNull();
      expect(agents().filter((agent) => agent.projectId !== null)).toEqual([]);
    });

    it("removing one program keeps another program's leads, and revokes its own in every team", async () => {
      leadSession("k1", CLAUDE.id);
      leadSession("k2", CLAUDE.id);
      leadSession("k3", CODEX.id);
      const claudeFrontend = await make("k1");
      const claudeDevops = await make("k2", { team: "t2" });
      const codexLead = await make("k3", { program: CODEX });
      const claudeMember = await ensureProjectIdentity("relay", CLAUDE);
      const codexMember = await ensureProjectIdentity("relay", CODEX);
      revokeProjectIdentities("relay", CLAUDE.id);
      expect(agentOf(claudeFrontend!.agentId)).toBeUndefined();
      expect(agentOf(claudeDevops!.agentId)).toBeUndefined();
      expect(agentOf(claudeMember!.agentId)).toBeUndefined();
      expect(agentOf(codexLead!.agentId)).toBeDefined();
      expect(projectOf("relay").local.identities).toEqual({ "p-codex": codexMember });
    });

    it("removing the project disconnects every lead's identity", async () => {
      leadSession("k1", CLAUDE.id);
      const lead = await make("k1");
      const other = await make("k2", { team: "t2", program: CODEX });
      const site = await make("k3", { project: "site" });
      revokeProjectIdentities("relay");
      expect(agentOf(lead!.agentId)).toBeUndefined();
      expect(agentOf(other!.agentId)).toBeUndefined();
      expect(agentOf(site!.agentId)).toBeDefined();
    });

    it("removing a team disconnects every lead's identity of that team alone", async () => {
      const one = await make("k1");
      const two = await make("k2", { program: CODEX });
      const devops = await make("k3", { team: "t2" });
      const member = await ensureProjectIdentity("relay", CLAUDE);
      const site = await make("k4", { project: "site" });
      revokeTeamIdentities("relay", "t1");
      expect(agentOf(one!.agentId)).toBeUndefined();
      expect(agentOf(two!.agentId)).toBeUndefined();
      expect(agentOf(devops!.agentId)).toBeDefined();
      expect(agentOf(member!.agentId)).toBeDefined();
      expect(agentOf(site!.agentId)).toBeDefined();
    });

    it("Disconnect ends one lead's identity alone", async () => {
      const lead = await make("k1");
      const other = await make("k2");
      const member = await ensureProjectIdentity("relay", CLAUDE);
      expect(disconnectProjectIdentity(lead!.agentId)).toBe(true);
      expect(agentOf(lead!.agentId)).toBeUndefined();
      expect(agentOf(other!.agentId)).toBeDefined();
      expect(projectOf("relay").local.identities).toEqual({ "p-claude": member });
    });

    it("on load, disconnects the leads of an earlier run and keeps a live one's", async () => {
      leadSession("live", CLAUDE.id);
      leadSession("ended", CLAUDE.id, "ended");
      const live = await make("live");
      const ended = await make("ended");
      const earlier = await make("earlier");
      const member = await ensureProjectIdentity("relay", CLAUDE);
      useConnectedAgentsStore
        .getState()
        .add({ ...ownAgent("without-session"), projectId: "relay", leadOf: "t1" });
      dropEndedTeamIdentities();
      expect(agentOf(live!.agentId)).toBeDefined();
      expect(agentOf(member!.agentId)).toBeDefined();
      expect(agentOf("paired")).toBeDefined();
      expect(agentOf(ended!.agentId)).toBeUndefined();
      expect(agentOf(earlier!.agentId)).toBeUndefined();
      expect(agentOf("without-session")).toBeUndefined();
    });

    it("deleting a project stops its teams before its identities are revoked", async () => {
      const lead = await make("k1");
      let connectedThen: boolean | null = null;
      agentTeam.stopTeam.mockImplementationOnce(() => {
        connectedThen = agentOf(lead!.agentId) !== undefined;
        return Promise.resolve();
      });
      deleteProject("relay");
      expect(agentTeam.stopTeam).toHaveBeenCalledWith("relay");
      expect(connectedThen).toBe(true);
      expect(agentOf(lead!.agentId)).toBeUndefined();
    });

    it("a project the home server deleted stops its teams as well", () => {
      dropDeletedProject("site");
      expect(agentTeam.stopTeam).toHaveBeenCalledWith("site");
      expect(projectOf("site")).toBeUndefined();
    });
  });

  describe("grants follow the project", () => {
    it("turns reads on and off, and follows the places", async () => {
      const identity = await ensureProjectIdentity("relay", CLAUDE);
      const grants = () => agentOf(identity!.agentId)?.grants;
      setReads("relay", true);
      expect(grants()).toEqual({ w1: { all: false, channelIds: ["c1"] } });
      setReads("relay", true, { w1: { all: false, channelIds: ["c1", "c2"] } });
      expect(grants()).toEqual({ w1: { all: false, channelIds: ["c1", "c2"] } });
      setReads("relay", true, { w1: { all: true, channelIds: [] } });
      expect(grants()).toEqual({ w1: { all: true, channelIds: [] } });
      setReads("relay", false);
      expect(grants()).toEqual({});
    });

    it("changes only identities of that project, never an agent of its own", async () => {
      const relay = await ensureProjectIdentity("relay", CLAUDE);
      const site = await ensureProjectIdentity("site", CLAUDE);
      setReads("site", true);
      expect(agentOf(site!.agentId)?.grants).toEqual({ w2: { all: true, channelIds: [] } });
      expect(agentOf(relay!.agentId)?.grants).toEqual({});
      expect(agentOf("paired")?.grants).toEqual({ w1: { all: true, channelIds: [] } });
    });

    it("puts back grants changed on an identity by any other way", async () => {
      const identity = await ensureProjectIdentity("relay", CLAUDE);
      useConnectedAgentsStore
        .getState()
        .setGrants(identity!.agentId, { w9: { all: true, channelIds: [] } });
      expect(agentOf(identity!.agentId)?.grants).toEqual({});
    });

    it("changes grants only when they differ", async () => {
      setReads("relay", true);
      const identity = await ensureProjectIdentity("relay", CLAUDE);
      const before = agentOf(identity!.agentId);
      applyProjectGrants();
      expect(agentOf(identity!.agentId)).toBe(before);
    });

    it("grants nothing to an identity whose project is not there", () => {
      useConnectedAgentsStore.setState({
        agents: [{ ...ownAgent("stray"), projectId: "gone" }],
      });
      expect(agentOf("stray")?.grants).toEqual({});
    });

    it("reads the project's places only while reads are on", () => {
      expect(projectGrants(RELAY)).toEqual({});
      const on = { ...RELAY, local: { ...RELAY.local, agentsRead: true } };
      expect(projectGrants(on)).toBe(RELAY.about.places);
    });
  });

  describe("revoking", () => {
    it("removing a program disconnects its identities in every project, and nothing else", async () => {
      const claudeRelay = await ensureProjectIdentity("relay", CLAUDE);
      const claudeSite = await ensureProjectIdentity("site", CLAUDE);
      const codexRelay = await ensureProjectIdentity("relay", CODEX);
      await removeAgentProgram(CLAUDE.id);
      expect(agentOf(claudeRelay!.agentId)).toBeUndefined();
      expect(agentOf(claudeSite!.agentId)).toBeUndefined();
      expect(agentOf("own-p-claude")).toBeUndefined();
      expect(agentOf(codexRelay!.agentId)).toBeDefined();
      expect(agentOf("own-p-codex")).toBeDefined();
      expect(projectOf("relay").local.identities).toEqual({ "p-codex": codexRelay });
      expect(projectOf("site").local.identities).toEqual({});
    });

    it("deleting a project disconnects its identities, and nothing else", async () => {
      const claudeRelay = await ensureProjectIdentity("relay", CLAUDE);
      const codexRelay = await ensureProjectIdentity("relay", CODEX);
      const claudeSite = await ensureProjectIdentity("site", CLAUDE);
      deleteProject("relay");
      expect(projectOf("relay")).toBeUndefined();
      expect(agentOf(claudeRelay!.agentId)).toBeUndefined();
      expect(agentOf(codexRelay!.agentId)).toBeUndefined();
      expect(agentOf(claudeSite!.agentId)).toBeDefined();
      expect(agentOf("own-p-claude")).toBeDefined();
      expect(agentOf("paired")).toBeDefined();
    });

    it("Disconnect ends one identity and forgets it in its project, and keeps the program", async () => {
      const claudeRelay = await ensureProjectIdentity("relay", CLAUDE);
      const codexRelay = await ensureProjectIdentity("relay", CODEX);
      await expect(disconnectAgent(claudeRelay!.agentId)).resolves.toBe(true);
      expect(agentOf(claudeRelay!.agentId)).toBeUndefined();
      expect(agentOf(codexRelay!.agentId)).toBeDefined();
      expect(agentOf("own-p-claude")).toBeDefined();
      expect(useAgentProgramsStore.getState().profiles.map((item) => item.id)).toEqual([
        "p-claude",
        "p-codex",
      ]);
      expect(projectOf("relay").local.identities).toEqual({ "p-codex": codexRelay });
      const again = await ensureProjectIdentity("relay", CLAUDE);
      expect(again?.agentId).not.toBe(claudeRelay?.agentId);
    });

    it("does not take an agent of its own for a project identity", () => {
      expect(disconnectProjectIdentity("paired")).toBe(false);
      expect(agentOf("paired")).toBeDefined();
    });

    it("revokes stray identities of the project along with a program's", async () => {
      await ensureProjectIdentity("relay", CLAUDE);
      useConnectedAgentsStore.getState().add({ ...ownAgent("stray"), projectId: "relay" });
      revokeProjectIdentities("relay", CODEX.id);
      expect(agentOf("stray")).toBeUndefined();
      expect(Object.keys(projectOf("relay").local.identities)).toEqual(["p-claude"]);
    });
  });

  it("on load, disconnects identities of projects that are gone and forgets missing ones", async () => {
    const relay = await ensureProjectIdentity("relay", CLAUDE);
    const site = await ensureProjectIdentity("site", CLAUDE);
    useProjectsStore.getState().remove("relay");
    useConnectedAgentsStore.getState().revoke(site!.agentId);
    dropOrphanIdentities();
    expect(agentOf(relay!.agentId)).toBeUndefined();
    expect(projectOf("site").local.identities).toEqual({});
    expect(agentOf("paired")).toBeDefined();
    expect(agentOf("own-p-claude")).toBeDefined();
  });
});
