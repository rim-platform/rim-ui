import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./agentRunner", async () =>
  (await import("../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
);

import { logger } from "../../../core/logger";
import { fakeAcpAgent as agent, helloAnswer } from "../../../test/fakeAcpAgent";
import {
  backgroundHello,
  callStatus,
  commandCall,
  ownTurnSpawned,
  taskEnded,
  taskSpawned,
} from "../../../test/fakeBackground";
import type { AgentProgramProfile } from "../state/useAgentProgramsStore";
import { ACP_PRESETS, findPreset } from "./acpPresets";
import { AgentSession } from "./agentSession";
import { endedCommandsPrompt } from "./backgroundTasks";

const CLAUDE: AgentProgramProfile = {
  id: "profile-1",
  name: "Claude",
  program: "claude-agent-acp",
  resolvedProgram: "/usr/local/bin/claude-agent-acp",
  args: [],
  defaultFolder: "/p",
  presetId: "claude-code",
  agentId: "agent-1",
  token: "rimagent_background-test-token-0123456789abcdefghijk",
  addedAt: "2027-01-01T10:00:00.000Z",
};
const CODEX: AgentProgramProfile = { ...CLAUDE, name: "Codex", presetId: "codex" };

/** The ids of the prompts and stop requests the agent got and has not answered. */
let prompts: number[] = [];
let stops: number[] = [];

/** Lets the microtasks queued so far run. */
async function settle() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** Sends updates of the session and lets them be heard. */
async function hear(...updates: Record<string, unknown>[]) {
  for (const update of updates) agent.update("sess_1", update);
  await settle();
}

function say(text: string) {
  return { sessionUpdate: "agent_message_chunk", content: { type: "text", text } };
}

function newSession() {
  return new AgentSession({
    bridgeStatus: () =>
      Promise.resolve({ enabled: false, listening: false, error: null, port: 47821 }),
    claudeRimServers: () => Promise.resolve({ names: ["rim"], readable: true }),
  });
}

async function started(profile = CLAUDE) {
  const subject = newSession();
  await subject.start({ profile, cwd: "/p" });
  expect(subject.status).toBe("ready");
  return subject;
}

/** Ends the newest prompt's turn. */
async function endPrompt(stopReason = "end_turn") {
  agent.respond(prompts[prompts.length - 1], { stopReason });
  await settle();
}

/** A session whose first turn left the command `make` running as task `t1`. */
async function withCommand(profile = CLAUDE) {
  const subject = await started(profile);
  void subject.prompt("Build it");
  await hear(commandCall("c1", "make"), taskSpawned("t1", "c1"));
  await endPrompt();
  expect(subject.status).toBe("ready");
  return subject;
}

const running = (subject: AgentSession) => subject.getSnapshot().background.map((task) => task.id);
const notices = (subject: AgentSession) =>
  subject.transcript.flatMap((item) => (item.kind === "notice" ? [item.text] : []));
const callOf = (subject: AgentSession, id: string) => {
  const item = subject.transcript.find(
    (entry) => entry.kind === "tool_call" && entry.call.toolCallId === id,
  );
  return item?.kind === "tool_call" ? item.call : undefined;
};
const sentTexts = () =>
  agent
    .requests("session/prompt")
    .map((request) => (request.params as { prompt: { text: string }[] }).prompt[0].text);
const stopped = () =>
  agent
    .requests("_session/async_task/stop")
    .map((request) => (request.params as { asyncTaskId: string }).asyncTaskId);

/** Asks for permission about the call `toolCallId`. */
async function askPermission(id: number, toolCallId: string) {
  agent.ask(id, "session/request_permission", {
    sessionId: "sess_1",
    toolCall: { toolCallId, title: "Write done.txt" },
    options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }],
  });
  await settle();
}
const answerTo = (id: number) => agent.received.find((message) => message.id === id)?.result;

describe("a session's background commands", () => {
  beforeEach(() => {
    agent.reset();
    prompts = [];
    stops = [];
    vi.spyOn(logger, "warn").mockImplementation(() => {});
    agent
      .on("initialize", backgroundHello)
      .on("session/new", () => ({ sessionId: "sess_1" }))
      .on("session/prompt", (_params, id) => void prompts.push(id))
      .on("_session/async_task/stop", (_params, id) => void stops.push(id));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("what the agent is asked and told", () => {
    const capabilities = () =>
      (agent.requests("initialize")[0].params as Record<string, Record<string, unknown>>)
        .clientCapabilities;

    it("asks Claude Code and Codex for their tasks and tells them to use the background", async () => {
      await started(CODEX);
      expect(capabilities()._meta).toEqual({
        jetbrains: { air: { version: 1, capabilities: ["asyncTasks"] } },
      });
      expect(agent.requests("session/new")[0].params).toMatchObject({
        _meta: {
          jetbrains: {
            air: { customInstructions: findPreset("codex")?.background?.instructions },
          },
        },
      });
    });

    it("asks no other agent", async () => {
      const others = ACP_PRESETS.filter((preset) => preset.background === null);
      expect(others.map((preset) => preset.id)).not.toContain("codex");
      for (const presetId of [null, ...others.map((preset) => preset.id)]) {
        agent.received = [];
        const subject = await started({ ...CLAUDE, presetId });
        expect(capabilities()).not.toHaveProperty("_meta");
        expect(agent.requests("session/new")[0].params).not.toHaveProperty("_meta");
        await hear(taskSpawned("t1"));
        expect(running(subject)).toEqual([]);
      }
    });

    it("tells nothing to an agent that doesn't report its tasks", async () => {
      agent.on("initialize", () => helloAnswer());
      await started();
      expect(agent.requests("session/new")[0].params).not.toHaveProperty("_meta");
    });

    it("keeps the instructions beside Claude Code's own options, also when reopening", async () => {
      agent.on("session/load", () => ({}));
      const subject = newSession();
      await subject.start({ profile: CLAUDE, cwd: "/p", projectSession: true, reopen: "sess_1" });
      expect(agent.requests("session/load")[0].params).toMatchObject({
        _meta: {
          claudeCode: { options: { disallowedTools: ["mcp__rim"] } },
          jetbrains: {
            air: { customInstructions: findPreset("claude-code")?.background?.instructions },
          },
        },
      });
    });
  });

  it("lists what runs in order, and marks its call until it ends", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1234);
    const subject = await started();
    void subject.prompt("Go");
    await hear(
      commandCall("c1", "make"),
      taskSpawned("t1", "c1"),
      callStatus("c1", "completed"),
      taskSpawned("t2", null, { taskType: "monitor", name: "Watch the log", canStop: false }),
      { sessionUpdate: "async_task_progress", asyncTaskId: "t2", name: "Watch the new log" },
      { sessionUpdate: "async_task_progress", asyncTaskId: "nobody", name: "No one" },
    );
    expect(subject.getSnapshot().background).toEqual([
      {
        id: "t1",
        name: "Run t1",
        isCommand: true,
        toolCallId: "c1",
        startedAt: 1234,
        canStop: true,
        stopping: false,
      },
      {
        id: "t2",
        name: "Watch the new log",
        isCommand: false,
        toolCallId: null,
        startedAt: 1234,
        canStop: false,
        stopping: false,
      },
    ]);
    expect(callOf(subject, "c1")).toMatchObject({ status: "completed", background: "running" });
    await hear(taskEnded("t1"), taskEnded("t2", "failed"), taskEnded("nobody"));
    expect(running(subject)).toEqual([]);
    expect(callOf(subject, "c1")?.background).toBeUndefined();
    expect(notices(subject)).toEqual(["`make` finished.", "Watch the new log failed."]);
  });

  it("marks the call a task names only later", async () => {
    const subject = await started();
    void subject.prompt("Go");
    await hear(commandCall("c1", "make"), taskSpawned("t1"));
    expect(callOf(subject, "c1")?.background).toBeUndefined();
    await hear({ sessionUpdate: "async_task_progress", asyncTaskId: "t1", toolCallId: "c1" });
    expect(callOf(subject, "c1")?.background).toBe("running");
  });

  it("leaves commands running when the turn is cancelled", async () => {
    const subject = await started(CODEX);
    void subject.prompt("Go");
    await hear(
      commandCall("c1", "make"),
      taskSpawned("t1", "c1"),
      commandCall("c2", "ls", "pending"),
    );
    await subject.cancel();
    await endPrompt("cancelled");
    expect(stopped()).toEqual([]);
    expect(running(subject)).toEqual(["t1"]);
    expect(callOf(subject, "c1")).toMatchObject({ status: "in_progress", background: "running" });
    expect(callOf(subject, "c2")?.status).toBe("cancelled");
  });

  it.each(["ended", "failed", "stopped"])("empties the list when the session %s", async (how) => {
    const subject = await withCommand(CODEX);
    if (how === "stopped") await subject.stop();
    else agent.exit({ code: how === "ended" ? 0 : 1 });
    await settle();
    expect(subject.status).toBe(how === "failed" ? "failed" : "ended");
    expect(running(subject)).toEqual([]);
    expect(callOf(subject, "c1")?.background).toBe("stopped");
    await hear(taskSpawned("t9"), taskEnded("t1"));
    expect(running(subject)).toEqual([]);
    expect(sentTexts()).toEqual(["Build it"]);
  });

  describe("stopping one", () => {
    it("waits for the agent, whose update comes before its answer", async () => {
      const subject = await withCommand(CODEX);
      const stop = subject.stopBackground("t1");
      expect(subject.getSnapshot().background[0].stopping).toBe(true);
      void subject.stopBackground("t1");
      await settle();
      expect(stopped()).toEqual(["t1"]);
      await hear(taskEnded("t1", "stopped"), callStatus("c1", "failed"));
      agent.respond(stops[0], { stopped: true });
      await expect(stop).resolves.toBeUndefined();
      expect(running(subject)).toEqual([]);
      expect(callOf(subject, "c1")).toMatchObject({ status: "failed", background: "stopped" });
      expect(notices(subject)).toEqual([]);
      expect(sentTexts()).toEqual(["Build it"]);
    });

    it("takes the agent's answer when no update came", async () => {
      const subject = await withCommand();
      const stop = subject.stopBackground("t1");
      await settle();
      agent.respond(stops[0], { stopped: true });
      await stop;
      expect(running(subject)).toEqual([]);
      expect(callOf(subject, "c1")?.background).toBe("stopped");
    });

    it.each(["refused", "failed"])("keeps it and says so when the request is %s", async (how) => {
      const subject = await withCommand();
      const stop = subject.stopBackground("t1");
      await settle();
      if (how === "refused") agent.respond(stops[0], { stopped: false });
      else agent.fail(stops[0], -32603, "No");
      await expect(stop).rejects.toThrow("The command did not stop.");
      expect(subject.getSnapshot().background).toMatchObject([{ id: "t1", stopping: false }]);
    });
  });

  describe("the agent's own turns", () => {
    it("works from its start to its end, and then is ready", async () => {
      const subject = await withCommand();
      await hear(taskEnded("t1"), ownTurnSpawned("own"));
      expect(subject.status).toBe("working");
      expect(running(subject)).toEqual([]);
      await hear(say("All green."), taskEnded("own"));
      expect(subject.status).toBe("ready");
      expect(sentTexts()).toEqual(["Build it"]);
      expect(subject.transcript.at(-1)).toMatchObject({ kind: "agent_message" });
    });

    it("starts a message of its own rather than adding to the last turn's", async () => {
      const subject = await started();
      void subject.prompt("Go");
      await hear(say("Waiting."));
      await endPrompt();
      await hear(ownTurnSpawned("own"), say("Going on."));
      expect(subject.transcript.map((item) => item.kind)).toEqual([
        "user",
        "agent_message",
        "agent_message",
      ]);
    });

    it("asks the person, and goes on working after the answer", async () => {
      const subject = await withCommand();
      await hear(taskEnded("t1"), ownTurnSpawned("own"));
      await askPermission(70, "c5");
      expect(subject.status).toBe("waiting");
      const { requestId } = subject.pendingPermissions[0];
      subject.answerPermission(requestId, { outcome: "selected", optionId: "yes" });
      await settle();
      expect(subject.status).toBe("working");
      expect(answerTo(70)).toEqual({ outcome: { outcome: "selected", optionId: "yes" } });
    });

    it("sends the queue once it ended well", async () => {
      const subject = await withCommand();
      await hear(ownTurnSpawned("own"));
      subject.enqueue("And then this");
      await settle();
      expect(sentTexts()).toEqual(["Build it"]);
      await hear(taskEnded("own"));
      expect(sentTexts()).toEqual(["Build it", "And then this"]);
      expect(subject.status).toBe("working");
    });

    it("keeps working when a prompt ends first, and ends with the later of the two", async () => {
      const subject = await started();
      const turn = subject.prompt("Go");
      await hear(ownTurnSpawned("own"));
      subject.enqueue("Next");
      await endPrompt();
      await expect(turn).resolves.toBe("end_turn");
      expect(subject.status).toBe("working");
      expect(sentTexts()).toEqual(["Go"]);
      await hear(taskEnded("own"));
      expect(sentTexts()).toEqual(["Go", "Next"]);
      await hear(ownTurnSpawned("own-2"), taskEnded("own-2"));
      expect(subject.status).toBe("working");
      await endPrompt();
      expect(subject.status).toBe("ready");
    });

    it("is cancelled with its requests, and holds the queue", async () => {
      const subject = await withCommand();
      await hear(ownTurnSpawned("own"), commandCall("c2", "ls"));
      await askPermission(71, "c3");
      subject.enqueue("Later");
      const cancel = subject.cancel();
      await settle();
      expect(answerTo(71)).toEqual({ outcome: { outcome: "cancelled" } });
      expect(stopped()).toEqual(["own"]);
      expect(agent.requests("session/cancel")).toHaveLength(0);
      await hear(taskEnded("own", "stopped"));
      agent.respond(stops[0], { stopped: true });
      await cancel;
      expect(subject.status).toBe("ready");
      expect(notices(subject)).toEqual(["Stopped."]);
      expect(callOf(subject, "c2")?.status).toBe("cancelled");
      expect(callOf(subject, "c1")?.background).toBe("running");
      expect(subject.getSnapshot().queued).toHaveLength(1);
      expect(sentTexts()).toEqual(["Build it"]);
    });

    it.each(["refuses", "fails", "never answers"])(
      "counts as ended after a cancel the agent %s",
      async (how) => {
        const subject = await withCommand();
        await hear(ownTurnSpawned("own"));
        if (how === "never answers") vi.useFakeTimers();
        const cancel = subject.cancel();
        await settle();
        if (how === "refuses") agent.respond(stops[0], { stopped: false });
        else if (how === "fails") agent.fail(stops[0], -32603, "No");
        else await vi.advanceTimersByTimeAsync(60_000);
        await cancel;
        expect(subject.status).toBe("ready");
        expect(notices(subject)).toEqual(["Stopped."]);
        await hear(taskEnded("own"));
        expect(notices(subject)).toEqual(["Stopped."]);
      },
    );

    it("is cancelled together with a prompt's turn, said once", async () => {
      const subject = await started();
      void subject.prompt("Go");
      await hear(ownTurnSpawned("own"));
      void subject.cancel();
      await settle();
      expect(agent.requests("session/cancel")).toHaveLength(1);
      await hear(taskEnded("own", "stopped"));
      expect(subject.status).toBe("working");
      await endPrompt("cancelled");
      expect(subject.status).toBe("ready");
      expect(notices(subject)).toEqual(["Stopped."]);
    });

    it("says so and holds the queue when it fails", async () => {
      const subject = await withCommand();
      await hear(ownTurnSpawned("own"));
      subject.enqueue("Later");
      await hear(taskEnded("own", "failed"));
      expect(subject.status).toBe("ready");
      expect(notices(subject)).toEqual(["The agent could not finish this turn."]);
      expect(subject.getSnapshot().queued).toHaveLength(1);
    });
  });

  describe("a request between turns", () => {
    it("is shown while something runs in the background, and the queue follows the answer", async () => {
      const subject = await withCommand();
      await askPermission(72, "c6");
      expect(subject.status).toBe("waiting");
      subject.enqueue("Next");
      subject.answerPermission(subject.pendingPermissions[0].requestId, { outcome: "cancelled" });
      await settle();
      expect(sentTexts()).toEqual(["Build it", "Next"]);
    });

    it("is refused by a cancel, which leaves the session ready", async () => {
      const subject = await withCommand();
      await askPermission(73, "c6");
      await subject.cancel();
      await settle();
      expect(subject.status).toBe("ready");
      expect(answerTo(73)).toEqual({ outcome: { outcome: "cancelled" } });
      expect(agent.requests("session/cancel")).toHaveLength(0);
    });

    it("is refused when nothing runs in the background", async () => {
      const subject = await started();
      await askPermission(74, "c6");
      expect(subject.status).toBe("ready");
      expect(answerTo(74)).toEqual({ outcome: { outcome: "cancelled" } });
    });
  });

  describe("telling an agent that doesn't go on by itself", () => {
    const told = (...commands: string[]) =>
      endedCommandsPrompt(commands.map((command) => ({ command, failed: false })));

    it("tells it at once when it is ready, without words of the person's", async () => {
      const subject = await withCommand(CODEX);
      await hear(taskEnded("t1"), callStatus("c1", "completed"));
      expect(sentTexts()).toEqual(["Build it", told("make")]);
      expect(subject.status).toBe("working");
      expect(callOf(subject, "c1")).toMatchObject({ status: "completed" });
      await hear(say("It built."));
      await endPrompt();
      expect(subject.status).toBe("ready");
      expect(
        subject.transcript.map((item) => (item.kind === "notice" ? item.text : item.kind)),
      ).toEqual(["user", "tool_call", "`make` finished.", "agent_message"]);
    });

    it("says that a command failed", async () => {
      await withCommand(CODEX);
      await hear(taskEnded("t1", "failed"));
      expect(sentTexts()[1]).toBe(endedCommandsPrompt([{ command: "make", failed: true }]));
    });

    it("never tells Claude Code, which goes on by itself", async () => {
      await withCommand();
      await hear(taskEnded("t1"));
      expect(sentTexts()).toEqual(["Build it"]);
    });

    it("waits for the running turn, and tells of two at once", async () => {
      const subject = await withCommand(CODEX);
      await hear(taskSpawned("t2"));
      void subject.prompt("Something else");
      await hear(taskEnded("t1"), taskEnded("t2"));
      expect(sentTexts()).toHaveLength(2);
      await endPrompt();
      expect(sentTexts().slice(2)).toEqual([told("make", "Run t2")]);
    });

    it("lets the queue go first", async () => {
      const subject = await withCommand(CODEX);
      void subject.prompt("Something else");
      subject.enqueue("Queued");
      await hear(taskEnded("t1"));
      await endPrompt();
      expect(sentTexts().slice(1)).toEqual(["Something else", "Queued"]);
      await endPrompt();
      expect(sentTexts().slice(3)).toEqual([told("make")]);
    });

    it("waits while a held queue is left, and goes on once it is emptied", async () => {
      const subject = await withCommand(CODEX);
      void subject.prompt("Something else");
      subject.enqueue("Held");
      await endPrompt("cancelled");
      await hear(taskEnded("t1"));
      expect(sentTexts()).toHaveLength(2);
      subject.removeQueued(subject.getSnapshot().queued[0].id);
      expect(sentTexts().slice(2)).toEqual([told("make")]);
    });

    it("doesn't tell of a command that ended in the turn it started in", async () => {
      const subject = await started(CODEX);
      void subject.prompt("Go");
      await hear(commandCall("c1", "make"), taskSpawned("t1", "c1"), taskEnded("t1"));
      await endPrompt();
      expect(notices(subject)).toEqual(["`make` finished."]);
      expect(sentTexts()).toEqual(["Go"]);
      expect(subject.status).toBe("ready");
    });

    it("doesn't tell of other background work", async () => {
      await withCommand(CODEX);
      await hear(taskSpawned("t2", null, { taskType: "monitor" }), taskEnded("t2"));
      expect(sentTexts()).toEqual(["Build it"]);
    });

    it.each(["cancelled", "failed", "needs signing in"])(
      "drops it when the turn it waits for is %s",
      async (how) => {
        const subject = await withCommand(CODEX);
        void subject.prompt("Something else");
        await hear(taskEnded("t1"));
        const id = prompts[prompts.length - 1];
        if (how === "cancelled") agent.respond(id, { stopReason: "cancelled" });
        else agent.fail(id, how === "failed" ? -32603 : -32000, "No");
        await settle();
        expect(subject.status).toBe("ready");
        void subject.prompt("Again");
        await settle();
        await endPrompt();
        expect(sentTexts()).toEqual(["Build it", "Something else", "Again"]);
      },
    );

    it("keeps nothing to send again when it needs signing in, and then tells no more", async () => {
      const subject = await withCommand(CODEX);
      await hear(taskSpawned("t2"), taskEnded("t1"));
      agent.fail(prompts[1], -32000, "Authentication required");
      await settle();
      expect(subject.getSnapshot()).toMatchObject({
        status: "ready",
        needsSignIn: true,
        retryPrompt: null,
      });
      await hear(taskEnded("t2"));
      expect(sentTexts()).toHaveLength(2);
    });
  });

  it("starts nothing for a reopened session's replay, and shows RIM's own prompt as a notice", async () => {
    const user = (text: string) => ({
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text },
    });
    agent.on("session/load", (_params, id) => {
      queueMicrotask(() => {
        for (const update of [
          user("Build it"),
          commandCall("c1", "make"),
          taskSpawned("t1", "c1"),
          ownTurnSpawned("own"),
          user(endedCommandsPrompt([{ command: "make", failed: false }])),
          say("It built."),
          user("Thanks"),
        ]) {
          agent.update("sess_1", update);
        }
        agent.respond(id, {});
      });
      return undefined;
    });
    const subject = newSession();
    await subject.start({ profile: CODEX, cwd: "/p", reopen: "sess_1" });
    expect(subject.status).toBe("ready");
    expect(running(subject)).toEqual([]);
    expect(callOf(subject, "c1")?.background).toBeUndefined();
    expect(
      subject.transcript.map((item) =>
        item.kind === "notice" || item.kind === "user" ? item.text : item.kind,
      ),
    ).toEqual([
      "Build it",
      "tool_call",
      "RIM told Codex that a background command ended.",
      "agent_message",
      "Thanks",
    ]);
  });
});
