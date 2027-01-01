import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./agentRunner", async () =>
  (await import("../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
);

import { logger } from "../../../core/logger";
import { fakeAcpAgent as agent, helloAnswer } from "../../../test/fakeAcpAgent";
import type { AgentBridgeStatus } from "../api/agentBridge";
import {
  ABOUT_A_CHANNEL,
  ABOUT_A_MESSAGE,
  askContext,
  rimReference,
  type AskSubject,
} from "../runtime/askContext";
import type { AgentProgramProfile } from "../state/useAgentProgramsStore";
import {
  type AgentSessionDeps,
  ADD_AGAIN,
  AgentSession,
  cannotReopenSentence,
  combineQueued,
  type AgentSessionStatus,
  type PromptContext,
} from "./agentSession";

const TOKEN = "rimagent_session-test-token-0123456789abcdefghijklmnop";

const PROFILE: AgentProgramProfile = {
  id: "profile-1",
  name: "Fake Agent",
  program: "fake-agent",
  resolvedProgram: "/usr/local/bin/fake-agent",
  args: ["acp"],
  defaultFolder: "/home/a/project",
  presetId: null,
  agentId: "agent-1",
  token: TOKEN,
  addedAt: "2026-11-10T10:00:00.000Z",
};

const BRIDGE_ON: AgentBridgeStatus = { enabled: true, listening: true, error: null, port: 47821 };

function session(
  bridge: AgentBridgeStatus | Error = BRIDGE_ON,
  extra: Partial<AgentSessionDeps> = {},
) {
  return new AgentSession({
    ...extra,
    bridgeStatus: () =>
      bridge instanceof Error ? Promise.reject(bridge) : Promise.resolve(bridge),
  });
}

function scriptAgent(http = true) {
  agent
    .on("initialize", () => helloAnswer(http))
    .on("session/new", () => ({
      sessionId: "sess_1",
      modes: {
        currentModeId: "ask",
        availableModes: [
          { id: "ask", name: "Ask" },
          { id: "code", name: "Code" },
        ],
      },
    }))
    .on("session/set_mode", () => ({}));
}

/** A channel "Ask agent…" was used on. */
const BACKEND: AskSubject = {
  workspaceId: "01a232f3-e254-7007-9903-8cbfb36d414d",
  conversationId: "01a232f4-1631-7263-93a9-501ef0f87aad",
  messageId: null,
  channelName: "backend",
  workspaceName: "Acme",
};

/** A `user_message_chunk` as an agent replays it. */
function userChunk(content: Record<string, unknown>, messageId?: string) {
  return { sessionUpdate: "user_message_chunk", content, ...(messageId ? { messageId } : {}) };
}

/** An `agent_message_chunk` of plain text. */
function agentChunk(text: string) {
  return { sessionUpdate: "agent_message_chunk", content: { type: "text", text } };
}

/**
 * Reopens `sess_old` while the agent replays `updates`.
 *
 * @returns The transcript, without item ids.
 */
async function replayed(updates: Record<string, unknown>[]) {
  agent
    .on("initialize", () => helloAnswer())
    .on("session/load", (_params, id) => {
      queueMicrotask(() => {
        for (const update of updates) agent.update("sess_old", update);
        agent.respond(id, {});
      });
      return undefined;
    });
  const subject = session();
  await subject.start({ profile: PROFILE, cwd: "/p", reopen: "sess_old" });
  expect(subject.status).toBe("ready");
  return subject.transcript.map(({ id: _id, ...item }) => item);
}

/** Records each status the session passes through. */
function statuses(subject: AgentSession): AgentSessionStatus[] {
  const seen: AgentSessionStatus[] = [subject.status];
  subject.subscribe(() => {
    if (seen[seen.length - 1] !== subject.status) seen.push(subject.status);
  });
  return seen;
}

describe("AgentSession", () => {
  const logged: unknown[][] = [];

  beforeEach(() => {
    agent.reset();
    logged.length = 0;
    for (const level of ["debug", "warn", "error"] as const) {
      vi.spyOn(logger, level).mockImplementation((...args: unknown[]) => {
        logged.push(args);
      });
    }
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => void logged.push(args));
  });

  afterEach(() => {
    expect(JSON.stringify(logged)).not.toContain(TOKEN);
    vi.restoreAllMocks();
  });

  it("starts the program in the folder and opens a session with RIM's tools", async () => {
    scriptAgent();
    const subject = session();
    const seen = statuses(subject);
    await subject.start({ profile: PROFILE, cwd: "/home/a/project" });
    expect(agent.startAgentRun).toHaveBeenCalledWith({
      program: "/usr/local/bin/fake-agent",
      args: ["acp"],
      cwd: "/home/a/project",
    });
    expect(agent.requests("session/new")[0].params).toEqual({
      cwd: "/home/a/project",
      mcpServers: [
        {
          type: "http",
          name: "rim-session",
          url: "http://127.0.0.1:47821/mcp",
          headers: [{ name: "Authorization", value: `Bearer ${TOKEN}` }],
        },
      ],
    });
    expect(subject.rimTools).toBe("available");
    expect(subject.modes.map((mode) => mode.id)).toEqual(["ask", "code"]);
    expect(subject.currentModeId).toBe("ask");
    expect(seen).toEqual(["starting", "ready"]);
    expect(JSON.stringify(subject.getSnapshot())).not.toContain(TOKEN);
  });

  it.each([
    ["claude-code", "rim"],
    ["codex", "rim-session"],
  ])("names RIM's server for %s outside a project %s", async (presetId, name) => {
    scriptAgent();
    await session().start({ profile: { ...PROFILE, presetId }, cwd: "/p" });
    expect(agent.requests("session/new")[0].params).toMatchObject({ mcpServers: [{ name }] });
  });

  it("opens the session without RIM's tools while agents may not connect", async () => {
    scriptAgent();
    const subject = session({ ...BRIDGE_ON, enabled: false, listening: false });
    await subject.start({ profile: PROFILE, cwd: "/p" });
    expect(agent.requests("session/new")[0].params).toEqual({ cwd: "/p", mcpServers: [] });
    expect(subject.rimTools).toBe("bridge_off");
    expect(JSON.stringify(agent.received)).not.toContain(TOKEN);
  });

  it("treats a bridge it cannot read as off", async () => {
    scriptAgent();
    const subject = session(new Error("ipc_unavailable"));
    await subject.start({ profile: PROFILE, cwd: "/p" });
    expect(subject.rimTools).toBe("bridge_off");
  });

  it("opens the session without RIM's tools when the agent can't reach them", async () => {
    scriptAgent(false);
    const subject = session();
    await subject.start({ profile: PROFILE, cwd: "/p" });
    expect(agent.requests("session/new")[0].params).toEqual({ cwd: "/p", mcpServers: [] });
    expect(subject.rimTools).toBe("agent_cannot");
  });

  it("fails with a sentence when the agent needs signing in", async () => {
    agent
      .on("initialize", () => helloAnswer())
      .on("session/new", (_params, id) => {
        queueMicrotask(() => agent.fail(id, -32000, "Authentication required"));
        return undefined;
      });
    const subject = session();
    await subject.start({ profile: { ...PROFILE, presetId: "codex" }, cwd: "/p" });
    expect(subject.status).toBe("failed");
    expect(subject.getSnapshot().error).toBe("Fake Agent needs you to sign in first.");
    expect(subject.getSnapshot().needsSignIn).toBe(true);
    expect(subject.getSnapshot().retryPrompt).toBeNull();
    expect(agent.stopAgentRun).toHaveBeenCalled();
  });

  it("keeps a prompt the agent refused for want of signing in, to send again", async () => {
    scriptAgent();
    agent.on("session/prompt", (_params, id) => {
      queueMicrotask(() => agent.fail(id, -32000, "Authentication required"));
      return undefined;
    });
    const subject = session();
    await subject.start({ profile: PROFILE, cwd: "/p" });
    expect(subject.getSnapshot().needsSignIn).toBe(false);
    expect(await subject.prompt("Fix the build")).toBeNull();
    const snapshot = subject.getSnapshot();
    expect(snapshot.status).toBe("ready");
    expect(snapshot.needsSignIn).toBe(true);
    expect(snapshot.retryPrompt).toEqual({ text: "Fix the build" });
    expect(snapshot.transcript.at(-1)).toMatchObject({
      kind: "notice",
      tone: "error",
      text: "Fake Agent needs you to sign in first.",
    });
  });

  it("keeps nothing to send again when the refused prompt was for one send only", async () => {
    scriptAgent();
    agent.on("session/prompt", (_params, id) => {
      queueMicrotask(() => agent.fail(id, -32000, "Authentication required"));
      return undefined;
    });
    const subject = session();
    await subject.start({ profile: PROFILE, cwd: "/p" });
    const context = { label: "Brief", blocks: [{ type: "text" as const, text: "[]" }], once: true };
    expect(await subject.prompt("Brief me", context)).toBeNull();
    expect(subject.getSnapshot().needsSignIn).toBe(true);
    expect(subject.getSnapshot().retryPrompt).toBeNull();
  });

  it("fails without starting anything when the profile's full path is not known", async () => {
    const subject = session();
    await subject.start({ profile: { ...PROFILE, resolvedProgram: null }, cwd: "/p" });
    expect(subject.status).toBe("failed");
    expect(subject.getSnapshot().error).toBe(ADD_AGAIN);
    expect(agent.startAgentRun).not.toHaveBeenCalled();
  });

  it("fails when the program does not start", async () => {
    agent.startAgentRun.mockRejectedValueOnce(new Error("fake-agent was not found."));
    const subject = session();
    await subject.start({ profile: PROFILE, cwd: "/p" });
    expect(subject.status).toBe("failed");
    expect(subject.getSnapshot().error).toBe("fake-agent was not found.");
  });

  it("notes a message posted in RIM between a turn's updates, which go on after it", async () => {
    scriptAgent();
    const subject = session();
    const post = { workspaceId: "w1", channelId: "c1", messageId: "m1" };
    agent.on("session/prompt", (_params, id) => {
      queueMicrotask(() => {
        const call = { toolCallId: "t1", title: "Send", kind: "other" };
        agent.update("sess_1", agentChunk("Hel"));
        agent.update("sess_1", { sessionUpdate: "tool_call", ...call, status: "in_progress" });
        subject.notePosted(post);
        agent.update("sess_1", {
          sessionUpdate: "tool_call_update",
          toolCallId: "t1",
          status: "completed",
        });
        agent.update("sess_1", agentChunk("Do"));
        agent.update("sess_1", agentChunk("ne"));
        agent.respond(id, { stopReason: "end_turn" });
      });
      return undefined;
    });
    await subject.start({ profile: PROFILE, cwd: "/p" });
    await subject.prompt("Go");
    expect(subject.status).toBe("ready");
    const { transcript } = subject.getSnapshot();
    expect(transcript.map((item) => item.kind)).toEqual([
      "user",
      "agent_message",
      "tool_call",
      "rim_post",
      "agent_message",
    ]);
    expect(transcript[2]).toMatchObject({ call: { status: "completed" } });
    expect(transcript[3]).toEqual({ kind: "rim_post", id: expect.any(String), ...post });
    expect(transcript[4]).toMatchObject({ content: [{ type: "text", text: "Done" }] });
  });

  it("merges a turn's chunks into messages and its updates into tool calls and one plan", async () => {
    scriptAgent();
    agent.on("session/prompt", (_params, id) => {
      queueMicrotask(() => {
        const say = (sessionUpdate: string, text: string, messageId?: string) =>
          agent.update("sess_1", { sessionUpdate, content: { type: "text", text }, messageId });
        say("agent_thought_chunk", "Look");
        say("agent_thought_chunk", "ing");
        say("agent_message_chunk", "Hel", "m1");
        say("agent_message_chunk", "lo", "m1");
        agent.update("sess_1", {
          sessionUpdate: "plan",
          entries: [{ content: "Read", priority: "high", status: "in_progress" }],
        });
        agent.update("sess_1", {
          sessionUpdate: "tool_call",
          toolCallId: "c1",
          title: "Read file",
          kind: "read",
          status: "in_progress",
        });
        agent.update("sess_1", {
          sessionUpdate: "plan",
          entries: [{ content: "Read", priority: "high", status: "completed" }],
        });
        agent.update("sess_1", {
          sessionUpdate: "tool_call_update",
          toolCallId: "c1",
          status: "completed",
        });
        say("agent_message_chunk", "Done", "m2");
        agent.update("other_session", {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "x" },
        });
        agent.respond(id, { stopReason: "end_turn" });
      });
      return undefined;
    });
    const subject = session();
    await subject.start({ profile: PROFILE, cwd: "/p" });
    const seen = statuses(subject);
    await expect(subject.prompt("Check the logs")).resolves.toBe("end_turn");
    expect(seen).toEqual(["ready", "working", "ready"]);
    expect(subject.transcript.map(({ id: _id, ...item }) => item)).toEqual([
      { kind: "user", text: "Check the logs" },
      { kind: "thought", messageId: null, content: [{ type: "text", text: "Looking" }] },
      { kind: "agent_message", messageId: "m1", content: [{ type: "text", text: "Hello" }] },
      {
        kind: "plan",
        entries: [{ content: "Read", priority: "high", status: "completed" }],
      },
      {
        kind: "tool_call",
        call: {
          toolCallId: "c1",
          title: "Read file",
          kind: "read",
          status: "completed",
          content: [],
          locations: [],
        },
      },
      { kind: "agent_message", messageId: "m2", content: [{ type: "text", text: "Done" }] },
    ]);
    expect(agent.requests("session/prompt")[0].params).toEqual({
      sessionId: "sess_1",
      prompt: [{ type: "text", text: "Check the logs" }],
    });
  });

  describe("context use", () => {
    /** A prompt that sends `updates` and ends the turn. */
    function turn(updates: Record<string, unknown>[], stopReason = "end_turn") {
      agent.on("session/prompt", (_params, id) => {
        queueMicrotask(() => {
          for (const update of updates) agent.update("sess_1", update);
          agent.respond(id, { stopReason });
        });
        return undefined;
      });
    }

    it("stores the usage, and keeps the last cost when an update has none", async () => {
      scriptAgent();
      turn([
        {
          sessionUpdate: "usage_update",
          used: 100,
          size: 1000,
          cost: { amount: 0.5, currency: "USD" },
        },
        { sessionUpdate: "usage_update", used: 200, size: 1000 },
      ]);
      const subject = session();
      await subject.start({ profile: PROFILE, cwd: "/p" });
      expect(subject.getSnapshot()).toMatchObject({ usage: null, usageReported: "unknown" });
      await subject.prompt("Hi");
      expect(subject.getSnapshot().usage).toEqual({
        used: 200,
        size: 1000,
        cost: { amount: 0.5, currency: "USD" },
      });
      expect(subject.getSnapshot().usageReported).toBe("yes");
    });

    it("keeps the plan limits across updates without them and merges them per window", async () => {
      scriptAgent();
      const meta = (windows: Record<string, unknown>) => ({
        "_claude/rateLimit": { unifiedWindows: windows },
      });
      turn([
        {
          sessionUpdate: "usage_update",
          used: 1,
          size: 10,
          _meta: meta({ five_hour: { utilization: 0.1, resetsAt: 100 } }),
        },
        { sessionUpdate: "usage_update", used: 2, size: 10 },
        {
          sessionUpdate: "usage_update",
          used: 3,
          size: 10,
          _meta: meta({ seven_day: { utilization: 0.2, resetsAt: 200 } }),
        },
      ]);
      const subject = session();
      await subject.start({ profile: PROFILE, cwd: "/p" });
      expect(subject.getSnapshot().planLimits).toBeNull();
      await subject.prompt("Hi");
      expect(subject.getSnapshot().planLimits).toEqual({
        five_hour: { share: 0.1, resetsAt: 100000, reached: false },
        seven_day: { share: 0.2, resetsAt: 200000, reached: false },
      });
    });

    it("says the agent does not report it once a turn ends without an update", async () => {
      scriptAgent();
      turn([]);
      const subject = session();
      await subject.start({ profile: PROFILE, cwd: "/p" });
      await subject.prompt("Hi");
      expect(subject.getSnapshot()).toMatchObject({ usage: null, usageReported: "no" });
    });

    it("does not decide from a cancelled turn", async () => {
      scriptAgent();
      turn([], "cancelled");
      const subject = session();
      await subject.start({ profile: PROFILE, cwd: "/p" });
      await subject.prompt("Hi");
      expect(subject.getSnapshot().usageReported).toBe("unknown");
    });
  });

  it("waits for the person on a permission request and sends their answer", async () => {
    scriptAgent();
    let promptId = -1;
    agent.on("session/prompt", (_params, id) => {
      promptId = id;
      queueMicrotask(() =>
        agent.ask(9, "session/request_permission", {
          sessionId: "sess_1",
          toolCall: {
            toolCallId: "c2",
            title: "Run npm test",
            kind: "execute",
            rawInput: { cmd: "npm test" },
          },
          options: [
            { optionId: "allow", name: "Allow once", kind: "allow_once" },
            { optionId: "reject", name: "Reject", kind: "reject_once" },
          ],
        }),
      );
      return undefined;
    });
    const subject = session();
    await subject.start({ profile: PROFILE, cwd: "/p" });
    const seen = statuses(subject);
    const turn = subject.prompt("Run the tests");
    await vi.waitFor(() => expect(subject.status).toBe("waiting"));
    const [pending] = subject.pendingPermissions;
    expect(pending.toolCall).toMatchObject({
      toolCallId: "c2",
      title: "Run npm test",
      rawInput: { cmd: "npm test" },
    });
    expect(pending.options.map((option) => option.optionId)).toEqual(["allow", "reject"]);
    expect(() =>
      subject.answerPermission(pending.requestId, { outcome: "selected", optionId: "nope" }),
    ).toThrow("The agent did not offer that answer.");
    subject.answerPermission(pending.requestId, { outcome: "selected", optionId: "allow" });
    expect(subject.status).toBe("working");
    expect(subject.pendingPermissions).toEqual([]);
    await vi.waitFor(() =>
      expect(agent.received.find((message) => message.id === 9)?.result).toEqual({
        outcome: { outcome: "selected", optionId: "allow" },
      }),
    );
    agent.respond(promptId, { stopReason: "end_turn" });
    await turn;
    expect(seen).toEqual(["ready", "working", "waiting", "working", "ready"]);
  });

  it("cancels a turn: waiting requests answer cancelled and unfinished calls are marked", async () => {
    scriptAgent();
    let promptId = -1;
    agent.on("session/prompt", (_params, id) => {
      promptId = id;
      queueMicrotask(() => {
        agent.update("sess_1", {
          sessionUpdate: "tool_call",
          toolCallId: "c3",
          title: "Edit",
          status: "in_progress",
        });
        agent.ask(10, "session/request_permission", {
          sessionId: "sess_1",
          toolCall: { toolCallId: "c3" },
          options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
        });
      });
      return undefined;
    });
    agent.on("session/cancel", () => undefined);
    const subject = session();
    await subject.start({ profile: PROFILE, cwd: "/p" });
    const turn = subject.prompt("Edit it");
    await vi.waitFor(() => expect(subject.status).toBe("waiting"));
    await subject.cancel();
    expect(subject.pendingPermissions).toEqual([]);
    expect(subject.status).toBe("working");
    await vi.waitFor(() =>
      expect(agent.received.find((message) => message.id === 10)?.result).toEqual({
        outcome: { outcome: "cancelled" },
      }),
    );
    expect(agent.requests("session/cancel")).toHaveLength(1);
    agent.respond(promptId, { stopReason: "cancelled" });
    await expect(turn).resolves.toBe("cancelled");
    const items = subject.transcript;
    expect(items.find((item) => item.kind === "tool_call")).toMatchObject({
      call: { status: "cancelled" },
    });
    expect(items[items.length - 1]).toMatchObject({ kind: "notice", text: "Stopped." });
    expect(subject.status).toBe("ready");
  });

  it("takes prompts only when ready", async () => {
    scriptAgent();
    const subject = session();
    await expect(subject.prompt("too early")).rejects.toThrow(
      "The agent can't take a prompt right now.",
    );
    await subject.start({ profile: PROFILE, cwd: "/p" });
    await expect(subject.prompt("   ")).rejects.toThrow("Write something for the agent first.");
    expect(agent.requests("session/prompt")).toHaveLength(0);
  });

  it("marks a prompt the team's lead sent with the lead's name, and the person's with none", async () => {
    scriptAgent();
    agent.on("session/prompt", () => ({ stopReason: "end_turn" }));
    const subject = session();
    await subject.start({ profile: PROFILE, cwd: "/p" });
    await subject.prompt("Fix the build", undefined, "Claude Code lead in Relay");
    await subject.prompt("Thanks");
    expect(subject.transcript[0]).toMatchObject({
      kind: "user",
      text: "Fix the build",
      fromLead: "Claude Code lead in Relay",
    });
    expect(subject.transcript[1]).toMatchObject({ kind: "user", text: "Thanks" });
    expect("fromLead" in subject.transcript[1]).toBe(false);
    expect(agent.requests("session/prompt").map((r) => (r.params as never)["prompt"])).toEqual([
      [{ type: "text", text: "Fix the build" }],
      [{ type: "text", text: "Thanks" }],
    ]);
  });

  it("sends what the person attached after their words, and keeps its label", async () => {
    scriptAgent();
    agent.on("session/prompt", () => ({ stopReason: "end_turn" }));
    const subject = session();
    await subject.start({ profile: PROFILE, cwd: "/p" });
    const link = {
      type: "resource_link" as const,
      uri: "rim://workspace/w/conversation/c",
      name: "#general in Acme",
      title: null,
      mimeType: null,
    };
    await subject.prompt("Summarise it", {
      label: "About: #general",
      blocks: [link, { type: "text", text: "Use RIM's tools to read it." }],
    });
    expect(agent.requests("session/prompt").map((r) => (r.params as never)["prompt"])).toEqual([
      [
        { type: "text", text: "Summarise it" },
        { type: "resource_link", uri: link.uri, name: link.name },
        { type: "text", text: "Use RIM's tools to read it." },
      ],
    ]);
    expect(subject.transcript[0]).toMatchObject({
      kind: "user",
      text: "Summarise it",
      about: "About: #general",
    });
  });

  it("sends the context of Ask agent after the words and shows only the words and the chip, with no ids kept", async () => {
    scriptAgent();
    agent.on("session/prompt", () => ({ stopReason: "end_turn" }));
    const subject = session();
    await subject.start({ profile: PROFILE, cwd: "/p" });
    const context = askContext(BACKEND);
    await subject.prompt("Read the channel and summarise what was asked.", context);
    expect(agent.requests("session/prompt").map((r) => (r.params as never)["prompt"])).toEqual([
      [
        { type: "text", text: "Read the channel and summarise what was asked." },
        { type: "resource_link", uri: rimReference(BACKEND), name: "#backend in Acme" },
        context.blocks[1],
      ],
    ]);
    expect(subject.transcript.map(({ id: _id, ...item }) => item)).toEqual([
      {
        kind: "user",
        text: "Read the channel and summarise what was asked.",
        about: "About: #backend",
      },
    ]);
  });

  it("refuses an attachment that is not text or a link, sending nothing", async () => {
    scriptAgent();
    const subject = session();
    await subject.start({ profile: PROFILE, cwd: "/p" });
    await expect(
      subject.prompt("Look", {
        label: "About: a file",
        blocks: [{ type: "resource", uri: "file:///x", mimeType: null, text: "inline" }],
      }),
    ).rejects.toThrow("A prompt can only hold text and links.");
    expect(agent.requests("session/prompt")).toHaveLength(0);
    expect(subject.transcript).toEqual([]);
  });

  describe("the queue", () => {
    /** Leaves every prompt open, its request id added to `ids`. */
    function holdPrompts(ids: number[]) {
      agent.on("session/prompt", (_params, id) => {
        ids.push(id);
        return undefined;
      });
    }

    /** A ready session whose first prompt, "First", is still running. */
    async function working(ids: number[]) {
      scriptAgent();
      holdPrompts(ids);
      const subject = session();
      await subject.start({ profile: PROFILE, cwd: "/p" });
      const turn = subject.prompt("First");
      await vi.waitFor(() => expect(ids).toHaveLength(1));
      return { subject, turn };
    }

    function sentPrompts() {
      return agent.requests("session/prompt").map((r) => (r.params as never)["prompt"]);
    }

    /** Lets the microtasks queued so far run. */
    async function settle() {
      for (let i = 0; i < 10; i++) await Promise.resolve();
    }

    it("queues only while a turn runs, and drops the queue when the session ends", async () => {
      scriptAgent();
      holdPrompts([]);
      const subject = session();
      expect(() => subject.enqueue("too early")).toThrow(
        "The agent can't take a message right now.",
      );
      await subject.start({ profile: PROFILE, cwd: "/p" });
      expect(() => subject.enqueue("ready")).toThrow("The agent can't take a message right now.");
      void subject.prompt("First");
      subject.enqueue("a");
      expect(() => subject.enqueue("   ")).toThrow("Write something for the agent first.");
      expect(subject.getSnapshot().queued).toEqual([{ id: "queued-0", text: "a" }]);
      await subject.stop();
      expect(subject.getSnapshot().queued).toEqual([]);
      expect(() => subject.enqueue("late")).toThrow("The agent can't take a message right now.");
    });

    it("sends what was queued as one prompt once the turn ends", async () => {
      const ids: number[] = [];
      const { subject, turn } = await working(ids);
      subject.enqueue("a");
      subject.enqueue("b");
      agent.respond(ids[0], { stopReason: "end_turn" });
      await expect(turn).resolves.toBe("end_turn");
      expect(subject.status).toBe("working");
      expect(subject.getSnapshot().queued).toEqual([]);
      await vi.waitFor(() => expect(ids).toHaveLength(2));
      expect(sentPrompts()).toEqual([
        [{ type: "text", text: "First" }],
        [{ type: "text", text: "a\n\nb" }],
      ]);
      expect(
        subject.transcript.flatMap((item) => (item.kind === "user" ? [item.text] : [])),
      ).toEqual(["First", "a\n\nb"]);
    });

    it("holds the queue after a cancelled turn until it is sent", async () => {
      const ids: number[] = [];
      const { subject, turn } = await working(ids);
      subject.enqueue("a");
      agent.respond(ids[0], { stopReason: "cancelled" });
      await expect(turn).resolves.toBe("cancelled");
      await settle();
      expect(subject.status).toBe("ready");
      expect(subject.getSnapshot().queued.map((entry) => entry.text)).toEqual(["a"]);
      expect(ids).toHaveLength(1);
      const next = subject.sendQueued();
      await vi.waitFor(() => expect(ids).toHaveLength(2));
      expect(sentPrompts()[1]).toEqual([{ type: "text", text: "a" }]);
      agent.respond(ids[1], { stopReason: "end_turn" });
      await expect(next).resolves.toBe("end_turn");
    });

    it("holds the queue after a turn that fails", async () => {
      const ids: number[] = [];
      const { subject, turn } = await working(ids);
      subject.enqueue("a");
      agent.fail(ids[0], -32603, "Internal error");
      await expect(turn).resolves.toBeNull();
      await settle();
      expect(subject.status).toBe("ready");
      expect(subject.getSnapshot().queued.map((entry) => entry.text)).toEqual(["a"]);
      expect(ids).toHaveLength(1);
    });

    it("sends a new message after the held queue, all in one prompt", async () => {
      const ids: number[] = [];
      const { subject, turn } = await working(ids);
      subject.enqueue("a");
      agent.respond(ids[0], { stopReason: "cancelled" });
      await turn;
      void subject.sendQueued({ text: "b" });
      await vi.waitFor(() => expect(ids).toHaveLength(2));
      expect(sentPrompts()[1]).toEqual([{ type: "text", text: "a\n\nb" }]);
    });

    it("combines the context of the queued messages, the chips once each", async () => {
      const ids: number[] = [];
      const { subject, turn } = await working(ids);
      const backend: PromptContext = {
        label: "About: #backend",
        blocks: [{ type: "text", text: "backend hint" }],
      };
      const general: PromptContext = {
        label: "About: #general",
        blocks: [{ type: "text", text: "general hint" }],
      };
      subject.enqueue("a", backend);
      subject.enqueue("b");
      subject.enqueue("c", general);
      subject.enqueue("d", backend);
      agent.respond(ids[0], { stopReason: "end_turn" });
      await turn;
      await vi.waitFor(() => expect(ids).toHaveLength(2));
      expect(sentPrompts()[1]).toEqual([
        { type: "text", text: "a\n\nb\n\nc\n\nd" },
        { type: "text", text: "backend hint" },
        { type: "text", text: "general hint" },
        { type: "text", text: "backend hint" },
      ]);
      expect(subject.transcript.at(-1)).toMatchObject({
        kind: "user",
        about: "About: #backend · About: #general",
      });
    });

    it("removes a queued message", async () => {
      const { subject } = await working([]);
      subject.enqueue("a");
      subject.enqueue("b");
      expect(subject.removeQueued("queued-0")).toEqual({ id: "queued-0", text: "a" });
      expect(subject.removeQueued("queued-0")).toBeNull();
      expect(subject.getSnapshot().queued).toEqual([{ id: "queued-1", text: "b" }]);
    });

    it("refuses to send nothing, or to send while a turn runs", async () => {
      scriptAgent();
      holdPrompts([]);
      const subject = session();
      await subject.start({ profile: PROFILE, cwd: "/p" });
      await expect(subject.sendQueued()).rejects.toThrow("Nothing is queued.");
      void subject.prompt("First");
      subject.enqueue("a");
      await expect(subject.sendQueued()).rejects.toThrow(
        "The agent can't take a prompt right now.",
      );
      expect(subject.getSnapshot().queued).toHaveLength(1);
    });

    it("puts the messages back in the queue when the prompt is refused", async () => {
      const ids: number[] = [];
      const { subject, turn } = await working(ids);
      subject.enqueue("a");
      agent.respond(ids[0], { stopReason: "cancelled" });
      await turn;
      vi.spyOn(subject, "prompt").mockRejectedValueOnce(new Error("Refused."));
      await expect(subject.sendQueued({ text: "b" })).rejects.toThrow("Refused.");
      expect(subject.getSnapshot().queued).toEqual([
        { id: "queued-0", text: "a" },
        { id: "queued-1", text: "b" },
      ]);
    });
  });

  it("sets a mode the agent offers and follows the agent's own changes", async () => {
    scriptAgent();
    const subject = session();
    await subject.start({ profile: PROFILE, cwd: "/p" });
    await subject.setMode("code");
    expect(subject.currentModeId).toBe("code");
    await expect(subject.setMode("root")).rejects.toThrow("The agent has no such mode.");
    agent.update("sess_1", { sessionUpdate: "current_mode_update", currentModeId: "ask" });
    expect(subject.currentModeId).toBe("ask");
  });

  describe("sending into a running turn", () => {
    const STEERING = { _meta: { steering: { supported: true } } };

    /** Lets the microtasks queued so far run. */
    async function settle() {
      for (let i = 0; i < 10; i++) await Promise.resolve();
    }

    /**
     * A session of an agent that takes messages mid-turn, its first prompt "First" running.
     * Prompts and steering requests stay open, their ids in `prompts` and `steers`.
     */
    async function running(supported = true) {
      const prompts: number[] = [];
      const steers: number[] = [];
      scriptAgent();
      agent
        .on("initialize", () => ({ ...helloAnswer(), ...(supported ? STEERING : {}) }))
        .on("session/prompt", (_params, id) => void prompts.push(id))
        .on("_session/steering", (_params, id) => void steers.push(id));
      const subject = session();
      await subject.start({ profile: PROFILE, cwd: "/p" });
      const turn = subject.prompt("First");
      await vi.waitFor(() => expect(prompts).toHaveLength(1));
      return { subject, turn, prompts, steers };
    }

    function userTexts(subject: AgentSession) {
      return subject.transcript.flatMap((item) => (item.kind === "user" ? [item.text] : []));
    }

    function sentPrompts() {
      return agent.requests("session/prompt").map((r) => (r.params as never)["prompt"]);
    }

    it("sends the message and marks it, with the turn still running", async () => {
      const { subject, steers } = await running();
      const sent = subject.steer("Also this", {
        label: "About: #ops",
        blocks: [{ type: "text", text: "context" }],
      });
      expect(subject.status).toBe("working");
      expect(subject.transcript[1]).toMatchObject({
        kind: "user",
        text: "Also this",
        midTurn: true,
        about: "About: #ops",
      });
      agent.respond(steers[0], { outcome: "injected" });
      await expect(sent).resolves.toBe("sent");
      expect(agent.requests("_session/steering")[0].params).toMatchObject({
        sessionId: "sess_1",
        prompt: [
          { type: "text", text: "Also this" },
          { type: "text", text: "context" },
        ],
      });
      expect(subject.status).toBe("working");
      expect(subject.getSnapshot().queued).toEqual([]);
    });

    it("refuses when ready, unsupported, blank or for one of the agent's commands", async () => {
      const refused = "The agent can't take a message right now.";
      const { subject, turn, prompts } = await running();
      agent.update("sess_1", {
        sessionUpdate: "available_commands_update",
        availableCommands: [{ name: "compact", description: "Compacts" }],
      });
      await expect(subject.steer("   ")).rejects.toThrow("Write something for the agent first.");
      await expect(subject.steer(" /compact now")).rejects.toThrow(refused);
      expect(subject.canSteer("/nothing here")).toBe(true);
      agent.respond(prompts[0], { stopReason: "end_turn" });
      await turn;
      await expect(subject.steer("late")).rejects.toThrow(refused);
      expect(agent.requests("_session/steering")).toHaveLength(0);

      agent.reset();
      const other = await running(false);
      await expect(other.subject.steer("no")).rejects.toThrow(refused);
      expect(userTexts(other.subject)).toEqual(["First"]);
    });

    it("queues a message no turn took, and sends the queue when the turn ends", async () => {
      const { subject, turn, prompts, steers } = await running();
      const sent = subject.steer("Too late");
      agent.respond(steers[0], { outcome: "promptRequired", reason: "noRunningTurn" });
      await expect(sent).resolves.toBe("queued");
      expect(userTexts(subject)).toEqual(["First"]);
      expect(subject.getSnapshot().queued.map((entry) => entry.text)).toEqual(["Too late"]);
      agent.respond(prompts[0], { stopReason: "end_turn" });
      await turn;
      await vi.waitFor(() => expect(sentPrompts()).toHaveLength(2));
      expect(sentPrompts()[1]).toEqual([{ type: "text", text: "Too late" }]);
    });

    it("sends it as the next prompt when the turn has already ended", async () => {
      const { subject, turn, prompts, steers } = await running();
      const sent = subject.steer("Too late");
      agent.respond(prompts[0], { stopReason: "end_turn" });
      await turn;
      agent.respond(steers[0], { outcome: "promptRequired" });
      await expect(sent).resolves.toBe("queued");
      await vi.waitFor(() => expect(sentPrompts()).toHaveLength(2));
      expect(userTexts(subject)).toEqual(["First", "Too late"]);
      expect(subject.transcript.at(-1)).not.toHaveProperty("midTurn");
      expect(subject.getSnapshot().queued).toEqual([]);
    });

    it("holds it in the queue after a cancelled turn", async () => {
      const { subject, turn, prompts, steers } = await running();
      const sent = subject.steer("Too late");
      await subject.cancel();
      agent.respond(prompts[0], { stopReason: "cancelled" });
      await turn;
      agent.respond(steers[0], { outcome: "promptRequired" });
      await sent;
      await settle();
      expect(subject.status).toBe("ready");
      expect(subject.getSnapshot().queued.map((entry) => entry.text)).toEqual(["Too late"]);
      expect(sentPrompts()).toHaveLength(1);
    });

    it("waits for the end of a newer turn, whose unfinished calls are still its own", async () => {
      const { subject, turn, prompts, steers } = await running();
      const first = subject.steer("Sent");
      const second = subject.steer("Not sent");
      await vi.waitFor(() => expect(steers).toHaveLength(2));
      agent.respond(prompts[0], { stopReason: "end_turn" });
      await turn;
      const next = subject.prompt("Second");
      agent.update("sess_1", { sessionUpdate: "tool_call", toolCallId: "c1", title: "Run" });
      await vi.waitFor(() => expect(subject.transcript.at(-1)?.kind).toBe("tool_call"));
      agent.respond(steers[1], { outcome: "promptRequired" });
      await expect(second).resolves.toBe("queued");
      agent.respond(steers[0], { outcome: "injected" });
      await expect(first).resolves.toBe("sent");
      expect(userTexts(subject)).toEqual(["First", "Sent", "Second"]);
      expect(sentPrompts()).toHaveLength(2);
      await subject.cancel();
      agent.respond(prompts[1], { stopReason: "cancelled" });
      await next;
      expect(subject.transcript.find((item) => item.kind === "tool_call")).toMatchObject({
        call: { status: "cancelled" },
      });
    });

    it("queues the message when the agent answers with an error", async () => {
      const { subject, steers } = await running();
      const sent = subject.steer("Refused");
      agent.fail(steers[0], -32603, "No");
      await expect(sent).resolves.toBe("queued");
      expect(subject.getSnapshot().queued.map((entry) => entry.text)).toEqual(["Refused"]);
    });

    it("does not throw when the run ends before the answer", async () => {
      const { subject } = await running();
      const sent = subject.steer("Gone");
      agent.exit();
      await expect(sent).resolves.toBe("sent");
      expect(subject.getSnapshot().queued).toEqual([]);
    });

    it.each([
      ["m1", ["agent_message", "user"], ["Hello"]],
      [undefined, ["agent_message", "user", "agent_message"], ["Hel", "lo"]],
    ])(
      "keeps an agent message with id %s around a message sent mid-stream",
      async (messageId, kinds, texts) => {
        const { subject, steers } = await running();
        const chunk = (text: string) => ({
          ...agentChunk(text),
          ...(messageId ? { messageId } : {}),
        });
        agent.update("sess_1", chunk("Hel"));
        await vi.waitFor(() => expect(subject.transcript).toHaveLength(2));
        void subject.steer("Hey");
        await vi.waitFor(() => expect(steers).toHaveLength(1));
        agent.update("sess_1", chunk("lo"));
        await vi.waitFor(() => expect(JSON.stringify(subject.transcript)).toContain("lo"));
        expect(subject.transcript.slice(1).map((item) => item.kind)).toEqual(kinds);
        expect(
          subject.transcript.flatMap((item) =>
            item.kind === "agent_message"
              ? item.content.map((block) => (block.type === "text" ? block.text : ""))
              : [],
          ),
        ).toEqual(texts);
      },
    );

    it("sends one queued message and leaves the rest", async () => {
      const { subject, steers } = await running();
      subject.enqueue("a");
      subject.enqueue("b");
      const own = subject.steer("typed");
      agent.respond(steers[0], { outcome: "injected" });
      await own;
      expect(subject.getSnapshot().queued.map((entry) => entry.text)).toEqual(["a", "b"]);
      const sent = subject.steerQueued(subject.getSnapshot().queued[1].id);
      await vi.waitFor(() => expect(steers).toHaveLength(2));
      agent.respond(steers[1], { outcome: "injected" });
      await sent;
      expect(subject.getSnapshot().queued.map((entry) => entry.text)).toEqual(["a"]);
      expect(userTexts(subject)).toEqual(["First", "typed", "b"]);
    });
  });

  describe("the agent's settings", () => {
    /** A select config option as an agent sends it. */
    function wireOption(id: string, category: string | null, current: string, values: string[]) {
      return {
        id,
        name: id === "model" ? "Model" : "Effort",
        ...(category !== null ? { category } : {}),
        type: "select",
        currentValue: current,
        options: values.map((value) => ({ value, name: value.toUpperCase() })),
      };
    }

    function scriptOptions(model = "sonnet") {
      agent
        .on("initialize", () => helloAnswer())
        .on("session/new", () => ({
          sessionId: "sess_1",
          modes: { currentModeId: "ask", availableModes: [{ id: "ask", name: "Ask" }] },
          configOptions: [
            wireOption("effort", null, "high", ["low", "high"]),
            wireOption("model", "model", model, ["sonnet", "opus"]),
          ],
        }))
        .on("session/set_config_option", (params) => {
          const { configId, value } = params as { configId: string; value: string };
          return {
            configOptions: [
              wireOption("effort", null, configId === "effort" ? value : "high", ["low", "high"]),
              wireOption("model", "model", configId === "model" ? value : model, [
                "sonnet",
                "opus",
              ]),
            ],
          };
        });
    }

    const current = (subject: AgentSession, id: string) =>
      subject.getSnapshot().configOptions.find((option) => option.id === id)?.currentValue;

    it("keeps the config options in the agent's order and sets one between turns", async () => {
      scriptOptions();
      const subject = session();
      await subject.start({ profile: PROFILE, cwd: "/p" });
      expect(subject.getSnapshot().configOptions.map((option) => option.id)).toEqual([
        "effort",
        "model",
      ]);
      await expect(subject.setConfigOption("model", "opus")).resolves.toBe(true);
      expect(agent.requests("session/set_config_option")[0].params).toEqual({
        sessionId: "sess_1",
        configId: "model",
        value: "opus",
      });
      expect(current(subject, "model")).toBe("opus");
      await expect(subject.setConfigOption("model", "gpt")).rejects.toThrow(
        "The agent has no such setting.",
      );
    });

    it("follows the agent's own changes of its config options", async () => {
      scriptOptions();
      const subject = session();
      await subject.start({ profile: PROFILE, cwd: "/p" });
      agent.update("sess_1", {
        sessionUpdate: "config_option_update",
        configOptions: [wireOption("model", "model", "opus", ["sonnet", "opus"])],
      });
      expect(subject.getSnapshot().configOptions.map((option) => option.id)).toEqual(["model"]);
      expect(current(subject, "model")).toBe("opus");
    });

    it("says in the transcript when the agent refuses a setting", async () => {
      scriptOptions();
      agent.on("session/set_config_option", (_params, id) => {
        queueMicrotask(() => agent.fail(id, -32602, "Unknown model"));
        return undefined;
      });
      const subject = session();
      await subject.start({ profile: PROFILE, cwd: "/p" });
      await expect(subject.setConfigOption("model", "opus")).resolves.toBe(false);
      expect(current(subject, "model")).toBe("sonnet");
      expect(subject.transcript[subject.transcript.length - 1]).toMatchObject({
        kind: "notice",
        tone: "error",
        text: "Model did not change: Unknown model",
      });
    });

    it("takes no setting while a turn runs", async () => {
      scriptOptions();
      agent.on("session/prompt", () => undefined);
      const subject = session();
      await subject.start({ profile: PROFILE, cwd: "/p" });
      void subject.prompt("Go");
      await expect(subject.setConfigOption("model", "opus")).rejects.toThrow(
        "The agent's settings can change only between turns.",
      );
      expect(agent.requests("session/set_config_option")).toHaveLength(0);
    });

    it("switches to the remembered model before the first prompt when the agent offers it", async () => {
      scriptOptions();
      const subject = session();
      const seen = statuses(subject);
      await subject.start({
        profile: { ...PROFILE, preferredModel: { configId: "model", value: "opus" } },
        cwd: "/p",
      });
      expect(agent.requests("session/set_config_option")[0].params).toEqual({
        sessionId: "sess_1",
        configId: "model",
        value: "opus",
      });
      expect(current(subject, "model")).toBe("opus");
      expect(seen).toEqual(["starting", "ready"]);
    });

    it("keeps the agent's default when it does not offer the remembered model", async () => {
      scriptOptions();
      const subject = session();
      await subject.start({
        profile: { ...PROFILE, preferredModel: { configId: "model", value: "gpt-9" } },
        cwd: "/p",
      });
      expect(agent.requests("session/set_config_option")).toHaveLength(0);
      expect(current(subject, "model")).toBe("sonnet");
      expect(subject.transcript).toEqual([]);
      expect(subject.status).toBe("ready");
    });

    it("does not set the remembered model in a session it opens again", async () => {
      scriptOptions();
      agent.on("session/load", () => ({
        configOptions: [wireOption("model", "model", "sonnet", ["sonnet", "opus"])],
      }));
      const subject = session();
      await subject.start({
        profile: { ...PROFILE, preferredModel: { configId: "model", value: "opus" } },
        cwd: "/p",
        reopen: "sess_old",
      });
      expect(current(subject, "model")).toBe("sonnet");
      expect(agent.requests("session/set_config_option")).toHaveLength(0);
    });

    it("uses a project's model instead of the remembered one", async () => {
      scriptOptions();
      const subject = session();
      await subject.start({
        profile: { ...PROFILE, preferredModel: { configId: "model", value: "sonnet" } },
        cwd: "/p",
        model: { configId: "model", value: "opus" },
      });
      expect(agent.requests("session/set_config_option")).toHaveLength(1);
      expect(current(subject, "model")).toBe("opus");
      expect(subject.transcript).toEqual([]);
    });

    it("says so when the agent no longer offers a project's model", async () => {
      scriptOptions();
      const subject = session();
      await subject.start({
        profile: { ...PROFILE, preferredModel: { configId: "model", value: "opus" } },
        cwd: "/p",
        model: { configId: "model", value: "gpt-9" },
      });
      expect(agent.requests("session/set_config_option")).toHaveLength(0);
      expect(current(subject, "model")).toBe("sonnet");
      expect(subject.transcript).toMatchObject([
        {
          kind: "notice",
          tone: "info",
          text: "gpt-9 isn't offered any more, so the session uses Fake Agent's default.",
        },
      ]);
      expect(subject.status).toBe("ready");
    });

    it("reports the models a session offers, from the option or the older list", async () => {
      scriptOptions();
      const offered = vi.fn();
      const first = session(BRIDGE_ON, { modelsOffered: offered });
      await first.start({ profile: PROFILE, cwd: "/p" });
      expect(offered).toHaveBeenCalledWith(
        PROFILE.id,
        "model",
        [
          { value: "sonnet", name: "SONNET", description: null },
          { value: "opus", name: "OPUS", description: null },
        ],
        "sonnet",
      );

      agent.reset();
      agent
        .on("initialize", () => helloAnswer())
        .on("session/new", () => ({
          sessionId: "sess_1",
          models: {
            currentModelId: "m1",
            availableModels: [{ modelId: "m1", name: "One", description: "The first" }],
          },
        }));
      offered.mockClear();
      const second = session(BRIDGE_ON, { modelsOffered: offered });
      await second.start({ profile: PROFILE, cwd: "/p" });
      expect(offered).toHaveBeenCalledWith(
        PROFILE.id,
        null,
        [{ value: "m1", name: "One", description: "The first" }],
        "m1",
      );
    });

    it("uses the older model list of an agent without config options", async () => {
      agent
        .on("initialize", () => helloAnswer())
        .on("session/new", () => ({
          sessionId: "sess_1",
          models: {
            currentModelId: "m1",
            availableModels: [
              { modelId: "m1", name: "One" },
              { modelId: "m2", name: "Two" },
            ],
          },
        }))
        .on("session/set_model", () => ({}));
      const subject = session();
      await subject.start({
        profile: { ...PROFILE, preferredModel: { configId: null, value: "m2" } },
        cwd: "/p",
      });
      expect(agent.requests("session/set_model")[0].params).toEqual({
        sessionId: "sess_1",
        modelId: "m2",
      });
      expect(subject.getSnapshot().models?.currentModelId).toBe("m2");
      await expect(subject.setModel("m1")).resolves.toBe(true);
      expect(subject.getSnapshot().models?.currentModelId).toBe("m1");
      await expect(subject.setModel("m3")).rejects.toThrow("The agent has no such model.");
    });
  });

  it("ends when stopped and fails when the program dies", async () => {
    scriptAgent();
    const stopped = session();
    await stopped.start({ profile: PROFILE, cwd: "/p" });
    await stopped.stop();
    expect(stopped.status).toBe("ended");
    expect(stopped.getSnapshot().error).toBeNull();

    agent.reset();
    scriptAgent();
    const died = session();
    await died.start({ profile: PROFILE, cwd: "/p" });
    agent.exit({ code: 2, stderrTail: ["panic: out of tokens"] });
    expect(died.status).toBe("failed");
    expect(died.getSnapshot().error).toBe("The agent program ended with exit code 2.");
    expect(died.getSnapshot().stderrTail).toEqual(["panic: out of tokens"]);
  });

  it("ends, not fails, when the runner stops the program, as it does when the app quits", async () => {
    scriptAgent();
    const subject = session();
    await subject.start({ profile: PROFILE, cwd: "/p" });
    agent.exit({ code: null, signal: 15, reason: "stopped" });
    expect(subject.status).toBe("ended");
    expect(subject.getSnapshot().error).toBeNull();
  });

  it("takes the session's title from the agent", async () => {
    scriptAgent();
    const subject = session();
    await subject.start({ profile: PROFILE, cwd: "/p" });
    expect(subject.getSnapshot().title).toBeNull();
    agent.update("sess_1", { sessionUpdate: "session_info_update", title: "Fix the flaky test" });
    expect(subject.getSnapshot().title).toBe("Fix the flaky test");
    agent.update("sess_1", { sessionUpdate: "session_info_update", title: "  " });
    expect(subject.getSnapshot().title).toBe("Fix the flaky test");
  });

  it("reopens an earlier session with session/load, and the agent replays it", async () => {
    agent
      .on("initialize", () => helloAnswer())
      .on("session/load", (_params, id) => {
        queueMicrotask(() => {
          agent.update("sess_old", {
            sessionUpdate: "user_message_chunk",
            content: { type: "text", text: "Check the logs" },
          });
          agent.update("sess_old", {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "They look fine." },
          });
          agent.respond(id, {
            modes: { currentModeId: "ask", availableModes: [{ id: "ask", name: "Ask" }] },
          });
        });
        return undefined;
      });
    const subject = session();
    const seen = statuses(subject);
    await subject.start({ profile: PROFILE, cwd: "/home/a/project", reopen: "sess_old" });
    expect(seen).toEqual(["starting", "ready"]);
    expect(agent.requests("session/new")).toHaveLength(0);
    expect(agent.requests("session/load")[0].params).toEqual({
      sessionId: "sess_old",
      cwd: "/home/a/project",
      mcpServers: [
        {
          type: "http",
          name: "rim-session",
          url: "http://127.0.0.1:47821/mcp",
          headers: [{ name: "Authorization", value: `Bearer ${TOKEN}` }],
        },
      ],
    });
    expect(subject.getSnapshot().sessionId).toBe("sess_old");
    expect(subject.currentModeId).toBe("ask");
    expect(subject.transcript.map(({ id: _id, ...item }) => item)).toEqual([
      { kind: "user", text: "Check the logs" },
      {
        kind: "agent_message",
        messageId: null,
        content: [{ type: "text", text: "They look fine." }],
      },
    ]);
  });

  describe("a replayed prompt", () => {
    const words = "Read the channel and summarise what was asked.";
    const [, hint] = askContext(BACKEND).blocks;
    const hintText = hint.type === "text" ? hint.text : "";
    const linkWire = {
      type: "resource_link",
      uri: rimReference(BACKEND),
      name: "#backend in Acme",
    };
    const aboutReference = {
      workspaceId: BACKEND.workspaceId,
      conversationId: BACKEND.conversationId,
      messageId: null,
    };

    it("shows the words and the link's name as the chip when the link comes back as a link", async () => {
      expect(
        await replayed([
          userChunk({ type: "text", text: words }),
          userChunk(linkWire),
          userChunk({ type: "text", text: hintText }),
          agentChunk("Three messages."),
        ]),
      ).toEqual([
        { kind: "user", text: words, about: "About: #backend in Acme", aboutReference },
        {
          kind: "agent_message",
          messageId: null,
          content: [{ type: "text", text: "Three messages." }],
        },
      ]);
    });

    it("shows the words and a generic chip when every block comes back as text", async () => {
      expect(
        await replayed([
          userChunk({ type: "text", text: words }),
          userChunk({ type: "text", text: rimReference(BACKEND) }),
          userChunk({ type: "text", text: hintText }),
          agentChunk("Three messages."),
        ]),
      ).toEqual([
        { kind: "user", text: words, about: ABOUT_A_CHANNEL, aboutReference },
        {
          kind: "agent_message",
          messageId: null,
          content: [{ type: "text", text: "Three messages." }],
        },
      ]);
    });

    it("puts context that comes before the words on the prompt they belong to", async () => {
      expect(
        await replayed([
          userChunk({ type: "text", text: "Hello" }),
          agentChunk("Hi."),
          userChunk({ type: "text", text: hintText }),
          userChunk(linkWire),
          userChunk({ type: "text", text: words }),
        ]),
      ).toEqual([
        { kind: "user", text: "Hello" },
        { kind: "agent_message", messageId: null, content: [{ type: "text", text: "Hi." }] },
        { kind: "user", text: words, about: "About: #backend in Acme", aboutReference },
      ]);
    });

    it("keeps two prompts with different message ids apart", async () => {
      expect(
        await replayed([
          userChunk({ type: "text", text: "First" }, "u1"),
          userChunk({ type: "text", text: hintText }, "u1"),
          userChunk({ type: "text", text: "Second" }, "u2"),
          userChunk({ type: "text", text: "and more" }, "u2"),
        ]),
      ).toEqual([
        {
          kind: "user",
          text: "First",
          about: ABOUT_A_CHANNEL,
          aboutReference,
          messageId: "u1",
        },
        { kind: "user", text: "Second\nand more", messageId: "u2" },
      ]);
    });

    it("puts RIM's context on the prompt before it when each block has its own message id", async () => {
      expect(
        await replayed([
          userChunk({ type: "text", text: "Summarise it" }, "b1"),
          userChunk({ type: "text", text: rimReference(BACKEND) }, "b2"),
          userChunk({ type: "text", text: hintText }, "b3"),
          userChunk({ type: "text", text: "Next" }, "b4"),
        ]),
      ).toEqual([
        {
          kind: "user",
          text: "Summarise it",
          about: ABOUT_A_CHANNEL,
          aboutReference,
          messageId: "b1",
        },
        { kind: "user", text: "Next", messageId: "b4" },
      ]);
    });

    it("keeps the ids of a message the hint names", async () => {
      const message = { ...BACKEND, messageId: "01a232f4-2222-7263-93a9-501ef0f87aad" };
      const [, messageHint] = askContext(message).blocks;
      expect(
        await replayed([
          userChunk({ type: "text", text: "What does it mean?" }),
          userChunk({ type: "text", text: messageHint.type === "text" ? messageHint.text : "" }),
        ]),
      ).toEqual([
        {
          kind: "user",
          text: "What does it mean?",
          about: ABOUT_A_MESSAGE,
          aboutReference: { ...aboutReference, messageId: message.messageId },
        },
      ]);
    });

    it("keeps the ids of the first context of a prompt", async () => {
      const other = { ...BACKEND, conversationId: "01a232f4-3333-7263-93a9-501ef0f87aad" };
      expect(
        await replayed([
          userChunk({ type: "text", text: words }),
          userChunk({ type: "text", text: hintText }),
          userChunk({ type: "resource_link", uri: rimReference(other), name: "#ops in Acme" }),
        ]),
      ).toEqual([{ kind: "user", text: words, about: "About: #ops in Acme", aboutReference }]);
    });

    it("puts each block of a prompt on its own line, and a note for one that isn't text", async () => {
      expect(
        await replayed([
          userChunk({ type: "text", text: "[Request interrupted by user]" }),
          userChunk({ type: "text", text: "Reply with the single word: ready" }),
          userChunk({ type: "image", mimeType: "image/png", data: "AAAA" }),
          userChunk({ type: "text", text: `Also see ${rimReference(BACKEND)}` }),
        ]),
      ).toEqual([
        {
          kind: "user",
          text: `[Request interrupted by user]\nReply with the single word: ready\n[An image]\nAlso see ${rimReference(BACKEND)}`,
        },
      ]);
    });
  });

  it("fails to reopen with a sentence when the agent can't load sessions", async () => {
    agent.on("initialize", () => helloAnswer(true, { loadSession: false }));
    const subject = session();
    await subject.start({ profile: PROFILE, cwd: "/p", reopen: "sess_old" });
    expect(subject.status).toBe("failed");
    expect(subject.getSnapshot().error).toBe(cannotReopenSentence("Fake Agent"));
    expect(cannotReopenSentence("Fake Agent")).toBe(
      "Fake Agent can't reopen past sessions. Start a new one.",
    );
    expect(agent.requests("session/load")).toHaveLength(0);
    expect(agent.stopAgentRun).toHaveBeenCalled();
  });
});

describe("combineQueued", () => {
  it("joins the words with a blank line and adds no context when none has one", () => {
    expect(
      combineQueued([
        { id: "q0", text: "a" },
        { id: "q1", text: "b\nc" },
      ]),
    ).toEqual({ text: "a\n\nb\nc" });
  });

  it("joins distinct chips, keeps every block in order and the first subject", () => {
    const backend = askContext(BACKEND);
    const message = askContext({ ...BACKEND, messageId: "m1" });
    const plain: PromptContext = {
      label: "About: #backend",
      blocks: [{ type: "text", text: "x" }],
    };
    expect(
      combineQueued([
        { id: "q0", text: "a" },
        { id: "q1", text: "b", context: plain },
        { id: "q2", text: "c", context: message },
        { id: "q3", text: "d", context: backend },
      ]),
    ).toEqual({
      text: "a\n\nb\n\nc\n\nd",
      context: {
        label: "About: #backend · About: a message in #backend",
        blocks: [...plain.blocks, ...message.blocks, ...backend.blocks],
        subject: { ...BACKEND, messageId: "m1" },
      },
    });
  });
});
