import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./agentRunner", async () =>
  (await import("../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
);

import { fakeAcpAgent as agent, helloAnswer } from "../../../test/fakeAcpAgent";
import { useAgentProgramsStore, type AgentProgramProfile } from "../state/useAgentProgramsStore";
import {
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../state/useAgentSessionsStore";
import { knownModelsStale, probeAgentModels, setModelProbeDepsForTests } from "./agentModels";

const PROFILE: AgentProgramProfile = {
  id: "p1",
  name: "Fake Agent",
  program: "fake-agent",
  resolvedProgram: "/usr/bin/fake-agent",
  args: ["acp"],
  defaultFolder: "/home/a/project",
  presetId: null,
  agentId: "agent-1",
  token: "rimagent_probe-test-token-0123456789abcdefghijklmnopqrs",
  addedAt: "2026-12-11T08:00:00.000Z",
};

const wireOption = {
  id: "model",
  name: "Model",
  category: "model",
  type: "select",
  currentValue: "opus",
  options: [
    { value: "sonnet", name: "Sonnet" },
    { value: "opus", name: "Opus" },
  ],
};

describe("probeAgentModels", () => {
  beforeEach(() => {
    agent.reset();
    agent.on("initialize", () => helloAnswer());
    setModelProbeDepsForTests({ homeFolder: () => Promise.resolve("/home/a") });
    useAgentProgramsStore.setState({ profiles: [PROFILE] });
  });

  afterEach(() => {
    setModelProbeDepsForTests(null);
    useAgentProgramsStore.setState({ profiles: [] });
    vi.useRealTimers();
  });

  it("reads the model option, keeps it for the program and stops the process", async () => {
    agent.on("session/new", () => ({ sessionId: "s1", configOptions: [wireOption] }));
    const known = await probeAgentModels(PROFILE, "/code/relay");
    expect(known).toMatchObject({
      configId: "model",
      current: "opus",
      options: [
        { value: "sonnet", name: "Sonnet" },
        { value: "opus", name: "Opus" },
      ],
    });
    expect(useAgentProgramsStore.getState().profiles[0].knownModels).toEqual(known);
    expect(agent.requests("session/new")[0].params).toEqual({ cwd: "/code/relay", mcpServers: [] });
    expect(agent.requests("session/prompt")).toHaveLength(0);
    expect(agent.stopAgentRun).toHaveBeenCalledTimes(1);
  });

  it("reads the older model list", async () => {
    agent.on("session/new", () => ({
      sessionId: "s1",
      models: {
        currentModelId: "m1",
        availableModels: [
          { modelId: "m1", name: "One" },
          { modelId: "m2", name: "Two" },
        ],
      },
    }));
    const known = await probeAgentModels(PROFILE, null);
    expect(known).toMatchObject({ configId: null, current: "m1" });
    expect(known.options.map((option) => option.value)).toEqual(["m1", "m2"]);
    // Without a folder it starts in the program's own.
    expect(agent.requests("session/new")[0].params).toMatchObject({ cwd: "/home/a/project" });
  });

  it("starts in the home folder when the program has no folder", async () => {
    agent.on("session/new", () => ({ sessionId: "s1", configOptions: [wireOption] }));
    await probeAgentModels({ ...PROFILE, defaultFolder: null }, null);
    expect(agent.requests("session/new")[0].params).toMatchObject({ cwd: "/home/a" });
  });

  it("leaves no session behind", async () => {
    agent.on("session/new", () => ({ sessionId: "s1", configOptions: [wireOption] }));
    await probeAgentModels(PROFILE, null);
    expect(useAgentSessionsStore.getState().recent).toEqual([]);
    expect(useRunningAgentSessionsStore.getState().sessions).toEqual({});
  });

  it("does not ask for the agent's background tasks", async () => {
    agent.on("session/new", () => ({ sessionId: "s1", configOptions: [wireOption] }));
    await probeAgentModels({ ...PROFILE, presetId: "claude-code" }, null);
    expect(agent.requests("initialize")).toHaveLength(1);
    expect(JSON.stringify(agent.requests("initialize")[0])).not.toContain("asyncTasks");
  });

  it("gives up after its time and stops the process", async () => {
    setModelProbeDepsForTests({ timeoutMs: 20 });
    agent.on("session/new", () => undefined);
    await expect(probeAgentModels(PROFILE, null)).rejects.toThrow(
      "Fake Agent did not answer in time.",
    );
    expect(agent.stopAgentRun).toHaveBeenCalled();
    expect(useAgentProgramsStore.getState().profiles[0].knownModels ?? null).toBeNull();
  });

  it("says so when the agent offers no models", async () => {
    agent.on("session/new", () => ({ sessionId: "s1" }));
    await expect(probeAgentModels(PROFILE, null)).rejects.toThrow(
      "Fake Agent offers no models to choose.",
    );
    expect(agent.stopAgentRun).toHaveBeenCalled();
  });

  it("runs one probe per program at a time", async () => {
    agent.on("session/new", () => ({ sessionId: "s1", configOptions: [wireOption] }));
    const first = probeAgentModels(PROFILE, null);
    const second = probeAgentModels(PROFILE, null);
    expect(second).toBe(first);
    await first;
    expect(agent.requests("session/new")).toHaveLength(1);
    await probeAgentModels(PROFILE, null);
    expect(agent.requests("session/new")).toHaveLength(2);
  });

  it("rejects for a program that was never found", async () => {
    await expect(probeAgentModels({ ...PROFILE, resolvedProgram: null }, null)).rejects.toThrow(
      "Remove this agent and add it again.",
    );
  });
});

describe("knownModelsStale", () => {
  it("is stale when missing or older than a day", () => {
    const now = Date.parse("2026-12-11T12:00:00Z");
    const known = (seenAt: string) => ({ configId: null, options: [], current: null, seenAt });
    expect(knownModelsStale(null, now)).toBe(true);
    expect(knownModelsStale(known("2026-12-11T00:00:00Z"), now)).toBe(false);
    expect(knownModelsStale(known("2026-12-10T11:00:00Z"), now)).toBe(true);
    expect(knownModelsStale(known("nonsense"), now)).toBe(true);
  });
});
