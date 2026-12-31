import { beforeEach, describe, expect, it } from "vitest";

import { makeProject } from "../../projects/__fixtures__/projects";
import { useProjectsStore, type Project } from "../../projects/state/useProjectsStore";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";
import { askAgain, postingHolderOf, postingOf } from "./appPosting";
import type { AgentPosting } from "./posting";

const PLACES = { w1: { all: false, channelIds: ["c1", "c2"] } };
const CHOSEN: AgentPosting = { kind: "chosen", channels: { w1: ["c1", "c2"] } };
const ASKS = { kind: "ask" };

function agent(id: string, fields: Partial<ConnectedAgent> = {}): ConnectedAgent {
  return {
    id,
    name: id,
    tokenHash: `hash-${id}`,
    pairedAt: "2026-12-10T10:00:00.000Z",
    grants: PLACES,
    pluginApprovals: {},
    commandApprovals: [],
    projectId: null,
    ...fields,
  };
}

function project(local: Partial<Project["local"]> = {}): Project {
  return makeProject("relay", "Relay", PLACES, {
    agentsRead: true,
    posting: CHOSEN,
    identities: { p1: { agentId: "member", token: "rimagent_fake" } },
    ...local,
  });
}

const connect = (...agents: ConnectedAgent[]) => useConnectedAgentsStore.setState({ agents });

describe("where an agent posts without asking now", () => {
  beforeEach(() => {
    useProjectsStore.setState({ projects: [project()], lastOpenedId: null });
    connect(
      agent("own", { posting: CHOSEN }),
      agent("member", { projectId: "relay" }),
      agent("lead", { projectId: "relay", leadOf: "t1", leadKey: "k1" }),
      agent("worker", { projectId: "relay", workerKey: "k2" }),
    );
  });

  it("follows an agent's own setting, or its project's", () => {
    expect(postingOf("own")).toEqual(CHOSEN);
    expect(postingOf("member")).toEqual(CHOSEN);
    expect(postingOf("lead")).toEqual(CHOSEN);
    expect(postingHolderOf("own")).toEqual({ kind: "agent", agentId: "own" });
    expect(postingHolderOf("lead")).toEqual({ kind: "project", projectId: "relay" });
  });

  it("asks for a worker, whatever its project's setting", () => {
    useProjectsStore.setState({ projects: [project({ posting: { kind: "all" } })] });
    expect(postingOf("member")).toEqual({ kind: "all" });
    expect(postingOf("worker")).toEqual(ASKS);
    expect(postingHolderOf("worker")).toBeNull();
  });

  it("asks for an identity of the project's that is no program's and no lead's", () => {
    connect(agent("stray", { projectId: "relay" }));
    expect(postingOf("stray")).toEqual(ASKS);
  });

  it("asks for an agent that is gone or paused", () => {
    connect(
      agent("own", { posting: CHOSEN, paused: true }),
      agent("lead", { projectId: "relay", leadOf: "t1", leadKey: "k1", paused: true }),
    );
    for (const id of ["own", "lead", "gone"]) expect(postingOf(id)).toEqual(ASKS);
  });

  it("asks when the project is gone or its agents may not read", () => {
    useProjectsStore.setState({ projects: [project({ agentsRead: false })] });
    expect(postingOf("member")).toEqual(ASKS);
    useProjectsStore.setState({ projects: [] });
    expect(postingOf("member")).toEqual(ASKS);
    expect(postingOf("lead")).toEqual(ASKS);
  });

  it("leaves out what the agent can't read, and asks for a malformed setting", () => {
    connect(
      agent("own", { posting: CHOSEN, grants: { w1: { all: false, channelIds: ["c2"] } } }),
      agent("odd", { posting: { kind: "chosen", channels: { w1: "c1" } } as never }),
    );
    expect(postingOf("own")).toEqual({ kind: "chosen", channels: { w1: ["c2"] } });
    expect(postingOf("odd")).toEqual(ASKS);
  });

  it("asks again in one channel, or everywhere when it was everywhere", () => {
    askAgain({ kind: "agent", agentId: "own" }, "w1", "c1");
    expect(postingOf("own")).toEqual({ kind: "chosen", channels: { w1: ["c2"] } });
    expect(postingOf("member")).toEqual(CHOSEN);
    askAgain({ kind: "project", projectId: "relay" }, "w1", "c2");
    expect(postingOf("lead")).toEqual({ kind: "chosen", channels: { w1: ["c1"] } });
    useProjectsStore.getState().setPosting("relay", { kind: "all" });
    askAgain({ kind: "project", projectId: "relay" }, "w1", "c2");
    expect(postingOf("lead")).toEqual(ASKS);
  });
});
