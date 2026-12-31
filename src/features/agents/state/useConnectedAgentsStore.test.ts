import { afterEach, describe, expect, it } from "vitest";

import { sha256Base64Url } from "../runtime/agentCrypto";
import { mintToken } from "../runtime/pairing";
import { migrateConnectedAgents, useConnectedAgentsStore } from "./useConnectedAgentsStore";

const STORED = {
  id: "agent-1",
  name: "Claude Code",
  tokenHash: "hash",
  pairedAt: "2026-11-06T10:00:00.000Z",
  grants: { w1: { all: true, channelIds: [] } },
  pluginApprovals: { "dev.example.pods": { manifestHash: "h", commandIds: ["list"] } },
};

describe("useConnectedAgentsStore", () => {
  afterEach(() => {
    useConnectedAgentsStore.setState({ agents: [] });
  });

  it("gives an agent stored before RIM commands could be approved none of them", () => {
    expect(migrateConnectedAgents({ agents: [STORED] })).toEqual({
      agents: [{ ...STORED, commandApprovals: [], projectId: null }],
    });
  });

  it("reads the project an identity reads for as a non-empty string or null", () => {
    const read = (projectId: unknown) =>
      migrateConnectedAgents({ agents: [{ ...STORED, projectId }] }).agents[0].projectId;
    expect(read("project-1")).toBe("project-1");
    expect(read("")).toBeNull();
    expect(read(5)).toBeNull();
    expect(read(undefined)).toBeNull();
  });

  it("keeps the RIM commands an agent was stored with", () => {
    const agent = { ...STORED, commandApprovals: ["chat.set_topic"] };
    expect(migrateConnectedAgents({ agents: [agent] }).agents[0].commandApprovals).toEqual([
      "chat.set_topic",
    ]);
  });

  it("fills in missing plugin approvals and takes anything else as no agents", () => {
    const { pluginApprovals: _left, ...bare } = STORED;
    expect(migrateConnectedAgents({ agents: [bare] }).agents[0]).toMatchObject({
      pluginApprovals: {},
      commandApprovals: [],
    });
    expect(migrateConnectedAgents(null)).toEqual({ agents: [] });
    expect(migrateConnectedAgents({ agents: "x" })).toEqual({ agents: [] });
  });

  it("replaces one agent's RIM commands, once each, and marks its scope changed", () => {
    useConnectedAgentsStore.setState({
      agents: [
        { ...STORED, commandApprovals: [] },
        { ...STORED, id: "agent-2", commandApprovals: ["kept"] },
      ],
    });
    useConnectedAgentsStore
      .getState()
      .setCommandApprovals("agent-1", ["chat.set_topic", "chat.set_topic", "chat.pin_message"]);
    const [first, second] = useConnectedAgentsStore.getState().agents;
    expect(first.commandApprovals).toEqual(["chat.set_topic", "chat.pin_message"]);
    expect(first.scopeChangedAt).toEqual(expect.any(String));
    expect(second.commandApprovals).toEqual(["kept"]);
  });

  it("takes the approvals away with the agent", () => {
    useConnectedAgentsStore.setState({ agents: [{ ...STORED, commandApprovals: ["x"] }] });
    useConnectedAgentsStore.getState().revoke("agent-1");
    expect(useConnectedAgentsStore.getState().agents).toEqual([]);
  });

  it("renames one agent with the name cleaned, and ignores a name that cleans to nothing", () => {
    useConnectedAgentsStore.setState({
      agents: [
        { ...STORED, commandApprovals: [] },
        { ...STORED, id: "agent-2", commandApprovals: [] },
      ],
    });
    useConnectedAgentsStore.getState().rename("agent-1", "  Claude\u200b  at   work ");
    expect(useConnectedAgentsStore.getState().agents.map((agent) => agent.name)).toEqual([
      "Claude at work",
      "Claude Code",
    ]);
    useConnectedAgentsStore.getState().rename("agent-1", " \u200b ");
    expect(useConnectedAgentsStore.getState().agents[0].name).toBe("Claude at work");
  });

  describe("touch", () => {
    const FIRST = "2026-12-12T10:00:00.000Z";
    const full = {
      ...STORED,
      commandApprovals: [],
      projectId: null,
      scopeChangedAt: "2026-12-01T00:00:00.000Z",
    };
    const seenAt = () => useConnectedAgentsStore.getState().agents[0].lastSeenAt;
    const touch = (id: string, at: string) => useConnectedAgentsStore.getState().touch(id, at);

    it("sets lastSeenAt, skips a touch within a minute and takes one after", () => {
      useConnectedAgentsStore.setState({ agents: [full] });
      touch("agent-1", FIRST);
      expect(seenAt()).toBe(FIRST);
      touch("agent-1", "2026-12-12T10:00:30.000Z");
      expect(seenAt()).toBe(FIRST);
      touch("agent-1", "2026-12-12T10:01:01.000Z");
      expect(seenAt()).toBe("2026-12-12T10:01:01.000Z");
    });

    it("changes nothing but lastSeenAt", () => {
      useConnectedAgentsStore.setState({ agents: [full] });
      touch("agent-1", FIRST);
      expect(useConnectedAgentsStore.getState().agents[0]).toEqual({ ...full, lastSeenAt: FIRST });
    });

    it("does nothing for an unknown id", () => {
      useConnectedAgentsStore.setState({ agents: [full] });
      const before = useConnectedAgentsStore.getState().agents;
      touch("nobody", FIRST);
      expect(useConnectedAgentsStore.getState().agents).toBe(before);
    });

    it("ends a pending setup, even within a minute of the last note", () => {
      useConnectedAgentsStore.setState({ agents: [{ ...full, setupPending: true }] });
      touch("agent-1", FIRST);
      const [agent] = useConnectedAgentsStore.getState().agents;
      expect(agent).toEqual({ ...full, lastSeenAt: FIRST });
      expect("setupPending" in agent).toBe(false);

      useConnectedAgentsStore.setState({
        agents: [{ ...full, lastSeenAt: FIRST, setupPending: true }],
      });
      touch("agent-1", "2026-12-12T10:00:10.000Z");
      expect(useConnectedAgentsStore.getState().agents[0]).toEqual({
        ...full,
        lastSeenAt: "2026-12-12T10:00:10.000Z",
      });
    });
  });

  describe("rotateToken", () => {
    const pending = {
      ...STORED,
      commandApprovals: [],
      projectId: null,
      setupPending: true,
    };

    it("gives the agent a new token and keeps its id, name and grants", async () => {
      useConnectedAgentsStore.setState({ agents: [pending] });
      const token = await useConnectedAgentsStore.getState().rotateToken("agent-1");
      expect(token).toMatch(/^rimagent_[A-Za-z0-9_-]{43}$/);
      const [agent] = useConnectedAgentsStore.getState().agents;
      expect(agent).toEqual({ ...pending, tokenHash: await sha256Base64Url(token!) });
      expect(agent.tokenHash).not.toBe(pending.tokenHash);
    });

    it("uses a token minted beforehand, and marks a connected agent as not set up", async () => {
      const { setupPending: _pending, ...connected } = pending;
      const seen = { ...connected, lastSeenAt: "2026-12-14T09:00:00.000Z" };
      useConnectedAgentsStore.setState({ agents: [seen] });
      const minted = await mintToken();
      const token = await useConnectedAgentsStore.getState().rotateToken("agent-1", minted);
      expect(token).toBe(minted.token);
      expect(useConnectedAgentsStore.getState().agents).toEqual([
        { ...seen, tokenHash: minted.tokenHash, setupPending: true },
      ]);
    });

    it("gives nothing for an agent that is gone", async () => {
      useConnectedAgentsStore.setState({ agents: [pending] });
      expect(await useConnectedAgentsStore.getState().rotateToken("nobody")).toBeNull();
      expect(useConnectedAgentsStore.getState().agents).toEqual([pending]);
    });
  });

  it("keeps setupPending only when it is true", () => {
    const read = (setupPending: unknown) =>
      migrateConnectedAgents({ agents: [{ ...STORED, setupPending }] }).agents[0];
    expect(read(true).setupPending).toBe(true);
    for (const other of [false, "yes", 1, undefined]) {
      expect("setupPending" in read(other)).toBe(false);
    }
  });

  it("keeps paused only when it is true", () => {
    const read = (paused: unknown) =>
      migrateConnectedAgents({ agents: [{ ...STORED, paused }] }).agents[0];
    expect(read(true).paused).toBe(true);
    for (const other of [false, "yes", 1, undefined]) {
      expect("paused" in read(other)).toBe(false);
    }
  });

  it("keeps leadKey only when it is a non-empty string", () => {
    const read = (leadKey: unknown) =>
      migrateConnectedAgents({ agents: [{ ...STORED, leadKey }] }).agents[0];
    expect(read("k1").leadKey).toBe("k1");
    for (const other of ["", 7, null, undefined]) {
      expect("leadKey" in read(other)).toBe(false);
    }
  });

  it("keeps workerKey only when it is a non-empty string", () => {
    const read = (workerKey: unknown) =>
      migrateConnectedAgents({ agents: [{ ...STORED, workerKey }] }).agents[0];
    expect(read("k1").workerKey).toBe("k1");
    for (const other of ["", 7, null, undefined]) {
      expect("workerKey" in read(other)).toBe(false);
    }
  });

  describe("where an agent posts without asking", () => {
    const GRANTS = { w1: { all: false, channelIds: ["c1", "c2"] } };
    const CHOSEN = { kind: "chosen" as const, channels: { w1: ["c1", "c2"] } };
    const store = () => useConnectedAgentsStore.getState();
    const setUp = (fields = {}) =>
      useConnectedAgentsStore.setState(
        migrateConnectedAgents({ agents: [{ ...STORED, grants: GRANTS, ...fields }] }),
      );

    it("is kept from storage only when well formed, for what an agent of its own can read", () => {
      const read = (posting: unknown, fields = {}) =>
        migrateConnectedAgents({ agents: [{ ...STORED, grants: GRANTS, posting, ...fields }] })
          .agents[0];
      expect(read(CHOSEN).posting).toEqual(CHOSEN);
      expect(read({ kind: "chosen", channels: { w1: ["c1", "c9"] } }).posting).toEqual({
        kind: "chosen",
        channels: { w1: ["c1"] },
      });
      for (const other of [{ kind: "ask" }, "all", null, { kind: "chosen", channels: [] }]) {
        expect("posting" in read(other)).toBe(false);
      }
      expect("posting" in read(CHOSEN, { grants: {} })).toBe(false);
      expect("posting" in read(CHOSEN, { projectId: "relay" })).toBe(false);
    });

    it("is set within what it can read, and starts a new run", () => {
      setUp();
      store().setPosting("agent-1", { kind: "chosen", channels: { w1: ["c1"], w2: ["c1"] } });
      expect(store().agents[0].posting).toEqual({ kind: "chosen", channels: { w1: ["c1"] } });
      expect(store().agents[0].scopeChangedAt).toBeDefined();
      store().setPosting("agent-1", { kind: "ask" });
      expect("posting" in store().agents[0]).toBe(false);
    });

    it("is never set on a project's agent", () => {
      setUp({ projectId: "relay" });
      const before = store().agents[0];
      store().setPosting("agent-1", CHOSEN);
      expect(store().agents[0]).toEqual(before);
    });

    it("loses a channel it can no longer read, which doesn't come back with the grant", () => {
      setUp({ posting: CHOSEN });
      store().setGrants("agent-1", { w1: { all: false, channelIds: ["c2"] } });
      expect(store().agents[0].posting).toEqual({ kind: "chosen", channels: { w1: ["c2"] } });
      store().setGrants("agent-1", GRANTS);
      expect(store().agents[0].posting).toEqual({ kind: "chosen", channels: { w1: ["c2"] } });
      store().setPosting("agent-1", { kind: "all" });
      store().setGrants("agent-1", {});
      store().setGrants("agent-1", GRANTS);
      expect("posting" in store().agents[0]).toBe(false);
    });
  });

  it("keeps leadOf only when it is a non-empty string", () => {
    const read = (leadOf: unknown) =>
      migrateConnectedAgents({ agents: [{ ...STORED, leadOf }] }).agents[0];
    expect(read("t1").leadOf).toBe("t1");
    for (const other of ["", true, 1, null, undefined, { id: "t1" }]) {
      expect("leadOf" in read(other)).toBe(false);
    }
  });

  it("drops a lead mark without a team, leaving an ordinary agent", () => {
    const [agent] = migrateConnectedAgents({ agents: [{ ...STORED, lead: true }] }).agents;
    expect("lead" in agent).toBe(false);
    expect("leadOf" in agent).toBe(false);
    const [withTeam] = migrateConnectedAgents({
      agents: [{ ...STORED, lead: true, leadOf: "t1" }],
    }).agents;
    expect("lead" in withTeam).toBe(false);
    expect(withTeam.leadOf).toBe("t1");
  });

  it("pauses and resumes one agent, keeping its token and grants", () => {
    const agent = migrateConnectedAgents({ agents: [STORED] }).agents[0];
    const other = { ...agent, id: "agent-2" };
    useConnectedAgentsStore.setState({ agents: [agent, other] });

    useConnectedAgentsStore.getState().pause("agent-1");
    expect(useConnectedAgentsStore.getState().agents).toEqual([{ ...agent, paused: true }, other]);

    useConnectedAgentsStore.getState().resume("agent-1");
    const [resumed, untouched] = useConnectedAgentsStore.getState().agents;
    expect(resumed).toEqual(agent);
    expect("paused" in resumed).toBe(false);
    expect(untouched).toBe(other);
  });

  it("keeps a stored lastSeenAt that is a string and drops anything else", () => {
    const read = (lastSeenAt: unknown) =>
      migrateConnectedAgents({ agents: [{ ...STORED, lastSeenAt }] }).agents[0].lastSeenAt;
    expect(read("2026-12-12T10:00:00.000Z")).toBe("2026-12-12T10:00:00.000Z");
    expect(read(5)).toBeUndefined();
    const [dropped] = migrateConnectedAgents({ agents: [{ ...STORED, lastSeenAt: 5 }] }).agents;
    expect("lastSeenAt" in dropped).toBe(false);
  });
});
