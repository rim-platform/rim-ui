import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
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
const git = vi.hoisted(() => ({ makeWorkerFolder: vi.fn() }));
vi.mock("../acp/workerFolder", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../acp/workerFolder")>()),
  ...git,
}));
const toasts = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("../../../shared/toast", () => ({ toast: toasts }));

import { lockVault, unlockVault } from "../../../core/accountVault/accountVault";
import { flushSealedStorage } from "../../../core/accountVault/sealedStorage";
import { useShellStore } from "../../../shell/state/useShellStore";
import { fakeAcpAgent as agent, helloAnswer } from "../../../test/fakeAcpAgent";
import { useDraftStore } from "../../messages/state/useDraftStore";
import { makeProject } from "../../projects/__fixtures__/projects";
import type { AgentTeam } from "../../projects/state/projectTeam";
import { useProjectsStore, type Project } from "../../projects/state/useProjectsStore";
import type { AskSubject } from "../runtime/askContext";
import { useAgentProgramsStore } from "../state/useAgentProgramsStore";
import {
  setAgentSessionDepsForTests,
  stopAllAgentSessions,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../state/useAgentSessionsStore";
import { useAskAgentStore } from "../state/useAskAgentStore";
import { useConnectedAgentsStore } from "../state/useConnectedAgentsStore";
import { LEAD_FOLDER, makeProfile, makeTeam } from "./__fixtures__/leadBox";
import { cancelBoxStart, ENDED_BEFORE_TASK, fillLeadFromBox, startFromBox } from "./startFromBox";
import { useLeadBoxStore, useLeadStartStore } from "./useLeadBoxStore";
import { useLeadOriginsStore } from "./useLeadOriginsStore";

const ALICE = { endpoint: "http://localhost:8080/api", principalId: "rimp1_alice" };
const PROFILE = makeProfile("p1", "Fake Agent");
const SUBJECT: AskSubject = {
  workspaceId: "ws-1",
  conversationId: "conv-1",
  messageId: null,
  channelName: "incidents",
  workspaceName: "Acme",
};
const HERE = { "ws-1": { all: false, channelIds: ["conv-1"] } };
const LISTED = "This start was cancelled. Its folder is listed on the project's page.";

/** Lets every step that waits for nothing but promises run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function setTeam(fields: Partial<AgentTeam> = {}, local: Partial<Project["local"]> = {}) {
  const teams = { on: true, teams: [makeTeam("t1", "Backend", fields)] };
  useProjectsStore.setState({
    projects: [
      makeProject("relay", "Relay", HERE, {
        folder: "/home/a/relay",
        agentsRead: true,
        teams,
        ...local,
      }),
    ],
  });
}

function openBox(text = "fix the build") {
  useLeadBoxStore.getState().open("conv-1", { projectId: "relay", teamId: "t1" }, text);
}

const start = () =>
  startFromBox("conv-1", { profile: PROFILE, repos: undefined, subject: SUBJECT });
const box = () => useLeadBoxStore.getState().boxes["conv-1"];
const state = () => useLeadStartStore.getState().starts["conv-1"];
/** The blocks of each prompt the agent got. */
const prompts = () =>
  agent
    .requests("session/prompt")
    .map((message) => (message.params as { prompt: Record<string, unknown>[] }).prompt);

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  lockVault();
  await unlockVault(ALICE, new Uint8Array(32).fill(1));
  agent.reset();
  agent
    .on("initialize", () => helloAnswer())
    .on("session/new", () => ({ sessionId: "sess_1" }))
    .on("session/prompt", () => undefined);
  setAgentSessionDepsForTests({
    bridgeStatus: () =>
      Promise.resolve({ enabled: true, listening: true, error: null, port: 47821 }),
  });
  git.makeWorkerFolder.mockReset().mockResolvedValue(LEAD_FOLDER);
  useAgentProgramsStore.setState({ profiles: [PROFILE] });
  setTeam();
  openBox();
});

afterEach(async () => {
  cancelBoxStart("conv-1");
  await stopAllAgentSessions();
  useLeadBoxStore.setState({ boxes: {} });
  useAgentSessionsStore.setState({ recent: [] });
  useAgentProgramsStore.setState({ profiles: [] });
  useConnectedAgentsStore.setState({ agents: [] });
  useProjectsStore.setState({ projects: [] });
  useAskAgentStore.setState({ about: {} });
  useDraftStore.setState({ drafts: {} });
  useShellStore.getState().reset();
  setAgentSessionDepsForTests({});
  vi.clearAllMocks();
});

describe("startFromBox", () => {
  it("starts a lead, gives it the task with a link to the channel, and closes the box", async () => {
    const surface = useShellStore.getState().mainSurface;
    await start();
    expect(git.makeWorkerFolder).toHaveBeenCalledWith(
      "/home/a/relay",
      expect.stringMatching(/^backend-lead-[a-z0-9]{6}$/),
      undefined,
    );
    expect(prompts()).toEqual([
      [
        { type: "text", text: "fix the build" },
        expect.objectContaining({
          type: "resource_link",
          uri: "rim://workspace/ws-1/conversation/conv-1",
        }),
        expect.objectContaining({ type: "text" }),
      ],
    ]);
    expect(box()).toBeUndefined();
    expect(Object.values(useLeadOriginsStore.getState().origins)).toEqual([
      { workspaceId: "ws-1", conversationId: "conv-1", rootMessageId: null },
    ]);
    expect(state()).toBeUndefined();
    expect(useRunningAgentSessionsStore.getState().fillComposer).toEqual({});
    expect(useShellStore.getState().mainSurface).toEqual(surface);
    const [key] = Object.keys(useRunningAgentSessionsStore.getState().sessions);
    expect(toasts.success).toHaveBeenCalledWith("Started a lead in Backend.", {
      action: { label: "Open", onClick: expect.any(Function) },
    });
    toasts.success.mock.calls[0][1].action.onClick();
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key });
  });

  it.each([
    ["reads are off", HERE, false],
    ["the project does not hold the channel", {}, true],
  ])("gives it only the text when %s", async (_why, places, agentsRead) => {
    setTeam({}, { agentsRead });
    useProjectsStore.setState((s) => ({
      projects: s.projects.map((p) => ({ ...p, about: { ...p.about, places } })),
    }));
    await start();
    expect(prompts()).toEqual([[{ type: "text", text: "fix the build" }]]);
  });

  it("goes by what the project allows when the task is sent", async () => {
    let made: (folder: unknown) => void = () => {};
    git.makeWorkerFolder.mockReturnValue(new Promise((resolve) => (made = resolve)));
    const done = start();
    setTeam({}, { agentsRead: false });
    made(LEAD_FOLDER);
    await done;
    expect(prompts()).toEqual([[{ type: "text", text: "fix the build" }]]);
  });

  const waiting = () => useRunningAgentSessionsStore.getState().leadInstructions;
  const added = (text: string) => `\n\nFrom RIM, for the Backend team:\n${text}`;

  it("adds the team's instructions after the task, or the ones changed for this lead", async () => {
    setTeam({ leadInstructions: "Work in small steps." }, { agentsRead: false });
    await start();
    openBox("and the tests");
    useLeadBoxStore.getState().update("conv-1", { instructions: "Only read." });
    await start();
    openBox("and the docs");
    useLeadBoxStore.getState().update("conv-1", { instructions: "  " });
    await start();
    expect(prompts().map(([first]) => first.text)).toEqual([
      `fix the build${added("Work in small steps.")}`,
      `and the tests${added("Only read.")}`,
      "and the docs",
    ]);
    expect(waiting()).toEqual({});
    expect(useRunningAgentSessionsStore.getState().fillComposer).toEqual({});
    expect(useProjectsStore.getState().projects[0].local.teams.teams[0].leadInstructions).toBe(
      "Work in small steps.",
    );
  });

  it.each([
    ["the team's", null],
    ["the changed ones", "Only read."],
  ])("sends a command alone and keeps %s for the next prompt", async (_which, instructions) => {
    setTeam({ leadInstructions: "Work in small steps." }, { agentsRead: false });
    openBox("/compact");
    useLeadBoxStore.getState().update("conv-1", { instructions });
    await start();
    const [key] = Object.keys(useRunningAgentSessionsStore.getState().sessions);
    expect(prompts()).toEqual([[{ type: "text", text: "/compact" }]]);
    expect(waiting()).toEqual({ [key]: instructions });
  });

  it("keeps the instructions waiting when the running lead refuses the prompt", async () => {
    setTeam({ leadInstructions: "Work in small steps." });
    useLeadBoxStore.getState().update("conv-1", { instructions: "Only read." });
    const { AgentSession } = await import("../acp/agentSession");
    const refuse = vi.spyOn(AgentSession.prototype, "prompt").mockRejectedValue(new Error("no"));
    await start();
    refuse.mockRestore();
    const [key] = Object.keys(useRunningAgentSessionsStore.getState().sessions);
    expect(waiting()).toEqual({ [key]: "Only read." });
  });

  it("keeps the instructions waiting when the lead can't be given the task", async () => {
    setTeam({ leadInstructions: "Work in small steps." });
    agent.on("session/new", () => {
      queueMicrotask(() => agent.exit({ code: 1 }));
      return undefined;
    });
    await start();
    const [key] = Object.keys(useRunningAgentSessionsStore.getState().sessions);
    expect(waiting()).toEqual({ [key]: null });
  });

  it("starts one lead for two calls, and none for a blank box", async () => {
    await Promise.all([start(), start()]);
    expect(git.makeWorkerFolder).toHaveBeenCalledTimes(1);
    expect(prompts()).toHaveLength(1);
    openBox("  \n");
    await start();
    expect(git.makeWorkerFolder).toHaveBeenCalledTimes(1);
    expect(box()?.text).toBe("  \n");
  });

  it("keeps the box and says why when the lead is refused", async () => {
    git.makeWorkerFolder.mockRejectedValue(new Error("The project's folder has no commits."));
    await start();
    expect(state()).toEqual({
      state: "failed",
      message: "The project's folder has no commits.",
      sessionKey: null,
    });
    expect(box()?.text).toBe("fix the build");
    expect(toasts.success).not.toHaveBeenCalled();
  });

  it.each([
    ["project", () => useProjectsStore.setState({ projects: [] }), "The project is gone."],
    ["team", () => setTeam({}, { teams: { on: true, teams: [] } }), "This team is gone."],
    [
      "agent",
      () => useAgentProgramsStore.setState({ profiles: [] }),
      "That agent program was removed from Settings > Agents.",
    ],
  ])("fails with the start's own sentence when the %s is gone", async (_what, drop, message) => {
    drop();
    await start();
    expect(state()).toEqual({ state: "failed", message, sessionKey: null });
    expect(git.makeWorkerFolder).not.toHaveBeenCalled();
    expect(box()?.text).toBe("fix the build");
  });

  it("does not prompt a lead whose team went while its program started", async () => {
    let answer: () => void = () => {};
    agent.on("session/new", (_params, id) => {
      answer = () => agent.respond(id, { sessionId: "sess_1" });
      return undefined;
    });
    const done = start();
    await vi.waitFor(() => expect(agent.requests("session/new")).toHaveLength(1));
    setTeam({}, { teams: { on: false, teams: [] } });
    answer();
    await done;
    expect(state()).toMatchObject({
      state: "failed",
      message: "Agent teams are off in this project.",
      sessionKey: expect.any(String),
    });
    expect(prompts()).toEqual([]);
  });

  it("names the session of a lead that ended before it got the task", async () => {
    agent.on("session/new", () => {
      queueMicrotask(() => agent.exit({ code: 1 }));
      return undefined;
    });
    await start();
    const [key] = Object.keys(useRunningAgentSessionsStore.getState().sessions);
    expect(state()).toEqual({ state: "failed", message: ENDED_BEFORE_TASK, sessionKey: key });
    expect(box()?.text).toBe("fix the build");
    expect(prompts()).toEqual([]);
  });

  it("keeps the box when the session refuses the prompt", async () => {
    const { AgentSession } = await import("../acp/agentSession");
    const refuse = vi
      .spyOn(AgentSession.prototype, "prompt")
      .mockRejectedValue(new Error("The agent can't take a prompt right now."));
    await start();
    refuse.mockRestore();
    expect(state()).toMatchObject({
      state: "failed",
      message: "The agent can't take a prompt right now.",
      sessionKey: expect.any(String),
    });
    expect(box()?.text).toBe("fix the build");
    expect(toasts.success).not.toHaveBeenCalled();
  });

  it("leaves how the turn goes to the session's page", async () => {
    agent.on("session/prompt", (_params, id) => {
      queueMicrotask(() => agent.fail(id, -32603, "The model is down."));
      return undefined;
    });
    await start();
    await settle();
    expect(box()).toBeUndefined();
    expect(state()).toBeUndefined();
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it("keeps text written after Enter, and sends what was there at Enter", async () => {
    let made: (folder: unknown) => void = () => {};
    git.makeWorkerFolder.mockReturnValue(new Promise((resolve) => (made = resolve)));
    const done = start();
    useLeadBoxStore.getState().update("conv-1", { text: "fix the build, then the docs" });
    made(LEAD_FOLDER);
    await done;
    expect(prompts()[0][0].text).toBe("fix the build");
    expect(box()?.text).toBe("fix the build, then the docs");
    expect(state()).toBeUndefined();
  });

  describe("cancelled", () => {
    it("while its folder is made, keeps the box and says only of a folder left", async () => {
      let made: (folder: unknown) => void = () => {};
      let fail: (error: Error) => void = () => {};
      git.makeWorkerFolder.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
      const first = start();
      cancelBoxStart("conv-1");
      expect(state()).toBeUndefined();
      fail(new Error("no"));
      await first;
      expect(toasts.info).not.toHaveBeenCalled();

      git.makeWorkerFolder.mockReturnValueOnce(new Promise((resolve) => (made = resolve)));
      const second = start();
      cancelBoxStart("conv-1");
      made(LEAD_FOLDER);
      await second;
      expect(toasts.info).toHaveBeenCalledExactlyOnceWith(LISTED);
      expect(state()).toBeUndefined();
      expect(box()?.text).toBe("fix the build");
      expect(useRunningAgentSessionsStore.getState().sessions).toEqual({});
    });

    it("while its program starts, stops it without the task", async () => {
      agent.on("session/new", () => undefined);
      const done = start();
      await vi.waitFor(() => expect(agent.requests("session/new")).toHaveLength(1));
      cancelBoxStart("conv-1");
      await done;
      await settle();
      expect(agent.stopAgentRun).toHaveBeenCalledTimes(1);
      expect(toasts.info).toHaveBeenCalledExactlyOnceWith(LISTED);
      expect(prompts()).toEqual([]);
      expect(state()).toBeUndefined();
      expect(box()?.text).toBe("fix the build");
    });

    it("leaves the start after it alone", async () => {
      let made: (folder: unknown) => void = () => {};
      git.makeWorkerFolder.mockReturnValueOnce(new Promise((resolve) => (made = resolve)));
      const first = start();
      cancelBoxStart("conv-1");
      agent.on("session/new", () => undefined);
      const second = start();
      made(LEAD_FOLDER);
      await first;
      expect(state()).toEqual({ state: "starting" });
      cancelBoxStart("conv-1");
      await second;
    });
  });

  describe("when the account locks", () => {
    /** Locks the account, lets `go` finish the step that waited, and checks nothing was touched. */
    async function lockDuring(done: Promise<void>, go: () => void) {
      lockVault();
      // What the account that signs in next has under the same key.
      openBox("another account's");
      vi.clearAllMocks();
      go();
      await done;
      await settle();
      expect(box()?.text).toBe("another account's");
      expect(useLeadStartStore.getState().starts).toEqual({});
      expect(useDraftStore.getState().drafts).toEqual({});
      expect(prompts()).toEqual([]);
      for (const shown of Object.values(toasts)) expect(shown).not.toHaveBeenCalled();
    }

    it("stops while the folder is made", async () => {
      let made: (folder: unknown) => void = () => {};
      git.makeWorkerFolder.mockReturnValue(new Promise((resolve) => (made = resolve)));
      await lockDuring(start(), () => made(LEAD_FOLDER));
    });

    it("stops while the program starts", async () => {
      agent.on("session/new", () => undefined);
      const done = start();
      await vi.waitFor(() => expect(agent.requests("session/new")).toHaveLength(1));
      await lockDuring(done, () => {});
    });

    it("stops while a prompt is refused", async () => {
      const { AgentSession } = await import("../acp/agentSession");
      let refuse: (error: Error) => void = () => {};
      const prompt = vi
        .spyOn(AgentSession.prototype, "prompt")
        .mockReturnValue(new Promise((_, reject) => (refuse = reject)));
      const done = start();
      await vi.waitFor(() => expect(prompt).toHaveBeenCalled());
      await lockDuring(done, () => refuse(new Error("no")));
      prompt.mockRestore();
    });
  });
});

describe("fillLeadFromBox", () => {
  it("puts the task alone in the lead's composer and sends nothing", () => {
    useRunningAgentSessionsStore.setState({
      projectIds: { "lead-1": "relay" },
      leadInstructions: { "lead-1": null },
    });
    openBox("  fix the build \n");
    fillLeadFromBox("conv-1", "lead-1", SUBJECT);
    expect(useRunningAgentSessionsStore.getState().fillComposer).toEqual({
      "lead-1": "fix the build",
    });
    expect(useRunningAgentSessionsStore.getState().leadInstructions).toEqual({ "lead-1": null });
    expect(useAskAgentStore.getState().about).toEqual({ "lead-1": SUBJECT });
    expect(box()).toBeUndefined();
    expect(prompts()).toEqual([]);
  });

  it("keeps the instructions changed in the box for that lead", () => {
    useRunningAgentSessionsStore.setState({ leadInstructions: { "lead-1": null } });
    useLeadBoxStore.getState().update("conv-1", { instructions: "Only read." });
    fillLeadFromBox("conv-1", "lead-1", SUBJECT);
    expect(useRunningAgentSessionsStore.getState().leadInstructions).toEqual({
      "lead-1": "Only read.",
    });
  });

  it("attaches no channel the lead's project may not read", () => {
    setTeam({}, { agentsRead: false });
    useRunningAgentSessionsStore.setState({ projectIds: { "lead-1": "relay" } });
    fillLeadFromBox("conv-1", "lead-1", SUBJECT);
    expect(useAskAgentStore.getState().about).toEqual({});
  });
});

describe("the box's store", () => {
  it("keeps boxes sealed per account and reads only the well-formed ones back", async () => {
    await flushSealedStorage();
    lockVault();
    expect(useLeadBoxStore.getState().boxes).toEqual({});
    await unlockVault(ALICE, new Uint8Array(32).fill(1));
    expect(box()).toEqual({
      projectId: "relay",
      teamId: "t1",
      sessionKey: null,
      profileId: null,
      text: "fix the build",
      instructions: null,
    });

    const { merge } = useLeadBoxStore.persist.getOptions();
    const good = box();
    const boxes = {
      good,
      list: [],
      noTeam: { ...good, teamId: 4 },
      noText: { ...good, text: null },
      badProfile: { ...good, profileId: 1 },
      badInstructions: { ...good, instructions: undefined },
    };
    const current = useLeadBoxStore.getState();
    expect(merge?.({ boxes }, current).boxes).toEqual({ good });
    for (const stored of [undefined, null, "x", { boxes: [] }, { boxes: 1 }]) {
      expect(merge?.(stored, current).boxes).toEqual({});
    }
  });
});
