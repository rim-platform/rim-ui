import { afterEach, describe, expect, it } from "vitest";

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
