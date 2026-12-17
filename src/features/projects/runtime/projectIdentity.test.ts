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
import { sha256Base64Url } from "../../agents/runtime/agentCrypto";
import {
  useAgentProgramsStore,
  type AgentProgramProfile,
} from "../../agents/state/useAgentProgramsStore";
import {
  useConnectedAgentsStore,
  type ConnectedAgent,
} from "../../agents/state/useConnectedAgentsStore";
import { makeProject } from "../__fixtures__/projects";
import { useProjectsStore, type Project } from "../state/useProjectsStore";
import { applyProjectGrants, dropOrphanIdentities, projectGrants } from "./projectGrants";
import {
  deleteProject,
  disconnectProjectIdentity,
  dropDeletedProject,
  ensureLeadIdentity,
  ensureProjectIdentity,
  revokeProjectIdentities,
  revokeTeamIdentities,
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

  describe("lead identities", () => {
    it("makes a lead identity apart from the program's ordinary one, marked with its team", async () => {
      setReads("relay", true);
      const member = await ensureProjectIdentity("relay", CLAUDE);
      const lead = await ensureLeadIdentity("relay", "t1", CLAUDE);
      expect(lead?.agentId).not.toBe(member?.agentId);
      expect(lead?.token).not.toBe(member?.token);
      expect(agentOf(lead!.agentId)).toMatchObject({
        name: "Claude Code, Frontend lead in Relay",
        projectId: "relay",
        leadOf: "t1",
        grants: { w1: { all: false, channelIds: ["c1"] } },
      });
      expect("leadOf" in agentOf(member!.agentId)!).toBe(false);
      expect(projectOf("relay").local.leadIdentities).toEqual({ t1: { "p-claude": lead } });
      expect(projectOf("relay").local.identities).toEqual({ "p-claude": member });
    });

    it("gives the same program a lead identity of its own in each team", async () => {
      const frontend = await ensureLeadIdentity("relay", "t1", CLAUDE);
      const devops = await ensureLeadIdentity("relay", "t2", CLAUDE);
      expect(devops?.agentId).not.toBe(frontend?.agentId);
      expect(agentOf(devops!.agentId)).toMatchObject({
        name: "Claude Code, DevOps lead in Relay",
        leadOf: "t2",
      });
      expect(projectOf("relay").local.leadIdentities).toEqual({
        t1: { "p-claude": frontend },
        t2: { "p-claude": devops },
      });
    });

    it("keeps the lead identity, and never shares one being made with another kind or team", async () => {
      const [lead, member, again, other] = await Promise.all([
        ensureLeadIdentity("relay", "t1", CLAUDE),
        ensureProjectIdentity("relay", CLAUDE),
        ensureLeadIdentity("relay", "t1", CLAUDE),
        ensureLeadIdentity("relay", "t2", CLAUDE),
      ]);
      expect(again).toEqual(lead);
      expect(member?.agentId).not.toBe(lead?.agentId);
      expect(other?.agentId).not.toBe(lead?.agentId);
      expect(await ensureLeadIdentity("relay", "t1", CLAUDE)).toEqual(lead);
      expect(agents().filter((agent) => agent.projectId === "relay")).toHaveLength(3);
    });

    it("makes none for a project, a team or a program that is gone", async () => {
      expect(await ensureLeadIdentity("gone", "t1", CLAUDE)).toBeNull();
      expect(await ensureLeadIdentity("relay", "t9", CLAUDE)).toBeNull();
      const removed = ensureLeadIdentity("site", "t1", CODEX);
      useAgentProgramsStore.setState({ profiles: [CLAUDE] });
      expect(await removed).toBeNull();
      const teamRemoved = ensureLeadIdentity("relay", "t2", CLAUDE);
      useProjectsStore.getState().setTeams("relay", { on: true, teams: [team("t1", "Frontend")] });
      expect(await teamRemoved).toBeNull();
      expect(agents().filter((agent) => agent.projectId !== null)).toEqual([]);
    });

    it("removing one program keeps another program's lead identities, and revokes its own in every team", async () => {
      const claudeFrontend = await ensureLeadIdentity("relay", "t1", CLAUDE);
      const claudeDevops = await ensureLeadIdentity("relay", "t2", CLAUDE);
      const claudeMember = await ensureProjectIdentity("relay", CLAUDE);
      const codexLead = await ensureLeadIdentity("relay", "t1", CODEX);
      revokeProjectIdentities("relay", CLAUDE.id);
      expect(agentOf(claudeFrontend!.agentId)).toBeUndefined();
      expect(agentOf(claudeDevops!.agentId)).toBeUndefined();
      expect(agentOf(claudeMember!.agentId)).toBeUndefined();
      expect(agentOf(codexLead!.agentId)).toBeDefined();
      expect(projectOf("relay").local.leadIdentities).toEqual({ t1: { "p-codex": codexLead } });
      expect(projectOf("relay").local.identities).toEqual({});
    });

    it("revoking a project's identities takes its lead identities too", async () => {
      const lead = await ensureLeadIdentity("relay", "t1", CLAUDE);
      const other = await ensureLeadIdentity("relay", "t2", CODEX);
      revokeProjectIdentities("relay");
      expect(agentOf(lead!.agentId)).toBeUndefined();
      expect(agentOf(other!.agentId)).toBeUndefined();
      expect(projectOf("relay").local.leadIdentities).toEqual({});
    });

    it("revoking a team's identities takes that team's alone", async () => {
      const frontendClaude = await ensureLeadIdentity("relay", "t1", CLAUDE);
      const frontendCodex = await ensureLeadIdentity("relay", "t1", CODEX);
      const devops = await ensureLeadIdentity("relay", "t2", CLAUDE);
      const member = await ensureProjectIdentity("relay", CLAUDE);
      const site = await ensureLeadIdentity("site", "t1", CLAUDE);
      revokeTeamIdentities("relay", "t1");
      expect(agentOf(frontendClaude!.agentId)).toBeUndefined();
      expect(agentOf(frontendCodex!.agentId)).toBeUndefined();
      expect(agentOf(devops!.agentId)).toBeDefined();
      expect(agentOf(member!.agentId)).toBeDefined();
      expect(agentOf(site!.agentId)).toBeDefined();
      expect(projectOf("relay").local.leadIdentities).toEqual({ t2: { "p-claude": devops } });
      expect(projectOf("site").local.leadIdentities).toEqual({ t1: { "p-claude": site } });
    });

    it("Disconnect forgets a lead identity in its project", async () => {
      const lead = await ensureLeadIdentity("relay", "t1", CLAUDE);
      const member = await ensureProjectIdentity("relay", CLAUDE);
      expect(disconnectProjectIdentity(lead!.agentId)).toBe(true);
      expect(agentOf(lead!.agentId)).toBeUndefined();
      expect(projectOf("relay").local.leadIdentities).toEqual({});
      expect(projectOf("relay").local.identities).toEqual({ "p-claude": member });
    });

    it("on load, forgets lead identities whose agent is gone", async () => {
      const lead = await ensureLeadIdentity("relay", "t1", CLAUDE);
      const kept = await ensureLeadIdentity("relay", "t1", CODEX);
      const gone = await ensureLeadIdentity("relay", "t2", CODEX);
      useConnectedAgentsStore.getState().revoke(lead!.agentId);
      useConnectedAgentsStore.getState().revoke(gone!.agentId);
      dropOrphanIdentities();
      expect(projectOf("relay").local.leadIdentities).toEqual({ t1: { "p-codex": kept } });
    });

    it("deleting a project stops its teams before its identities are revoked", async () => {
      const lead = await ensureLeadIdentity("relay", "t1", CLAUDE);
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
