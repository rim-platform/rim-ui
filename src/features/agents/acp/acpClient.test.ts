import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./agentRunner", async () =>
  (await import("../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
);

import { logger } from "../../../core/logger";
import { fakeAcpAgent as agent, helloAnswer } from "../../../test/fakeAcpAgent";
import { backgroundHello, taskEnded, taskSpawned } from "../../../test/fakeBackground";
import {
  AcpClient,
  mergeToolCall,
  parseSessionUpdate,
  type PermissionOutcome,
  type PermissionRequest,
  type SessionUpdate,
} from "./acpClient";
import { openAcpConnection } from "./acpConnection";

const RIM_SERVER = {
  type: "http" as const,
  name: "rim",
  url: "http://127.0.0.1:47821/mcp",
  headers: [{ name: "Authorization", value: "Bearer rimagent_secret" }],
};

async function client(onPermission?: (request: PermissionRequest) => Promise<PermissionOutcome>) {
  const updates: [string, SessionUpdate][] = [];
  const connection = await openAcpConnection({ program: "fake", args: [], cwd: "/p" });
  const acp = new AcpClient(connection, {
    onUpdate: (sessionId, update) => updates.push([sessionId, update]),
    onPermission: onPermission ?? (() => new Promise(() => {})),
  });
  return { acp, updates };
}

describe("AcpClient", () => {
  beforeEach(() => {
    agent.reset();
  });

  it("initializes with version 1, no file system or terminal, terminal sign-in, and RIM's name", async () => {
    agent.on("initialize", () => helloAnswer(true, { sessionCapabilities: { resume: {} } }));
    const { acp } = await client();
    const hello = await acp.initialize();
    const params = agent.requests("initialize")[0].params as Record<string, unknown>;
    expect(params.protocolVersion).toBe(1);
    expect(params.clientCapabilities).toEqual({
      fs: { readTextFile: false, writeTextFile: false },
      terminal: false,
      auth: { terminal: true },
    });
    expect(params.clientInfo).toMatchObject({ name: "rim", title: "RIM" });
    expect(typeof (params.clientInfo as { version: unknown }).version).toBe("string");
    expect(hello.agentCapabilities).toMatchObject({
      loadSession: true,
      resumeSession: true,
      mcpCapabilities: { http: true, sse: false },
    });
    expect(hello.agentInfo).toEqual({ name: "fake-agent", title: "Fake Agent", version: "1.0.0" });
    expect(hello.authMethods).toEqual([]);
    expect(hello.backgroundTasks).toBe(false);
  });

  it("asks for background tasks only when told to, and reads whether the agent has them", async () => {
    agent.on("initialize", () => backgroundHello());
    const { acp } = await client();
    expect((await acp.initialize({ background: true })).backgroundTasks).toBe(true);
    expect(agent.requests("initialize")[0].params).toMatchObject({
      clientCapabilities: {
        terminal: false,
        _meta: { jetbrains: { air: { version: 1, capabilities: ["asyncTasks"] } } },
      },
    });
    for (const meta of [
      { jetbrains: { air: { version: 1, capabilities: ["sessionFailure"] } } },
      { jetbrains: { air: { version: 1, capabilities: "asyncTasks" } } },
      { jetbrains: null },
      "asyncTasks",
    ]) {
      agent.on("initialize", () => ({ ...helloAnswer(), _meta: meta }));
      expect((await acp.initialize({ background: true })).backgroundTasks).toBe(false);
    }
  });

  it("asks the agent to stop a background task and returns whether it did", async () => {
    agent.on("initialize", () => backgroundHello());
    const { acp } = await client();
    agent.on("_session/async_task/stop", () => ({ stopped: true }));
    expect(await acp.stopBackgroundTask("sess_1", "t1")).toBe(true);
    expect(agent.requests("_session/async_task/stop")[0].params).toEqual({
      sessionId: "sess_1",
      asyncTaskId: "t1",
    });
    agent.on("_session/async_task/stop", () => ({ stopped: false }));
    expect(await acp.stopBackgroundTask("sess_1", "t1")).toBe(false);
    agent.on("_session/async_task/stop", () => ({}));
    expect(await acp.stopBackgroundTask("sess_1", "t1")).toBe(false);
  });

  it("reads each sign-in method with its kind, terminal arguments and variables", async () => {
    agent.on("initialize", () => ({
      ...helloAnswer(),
      authMethods: [
        { id: "browser", name: "Log in", description: "Opens the browser" },
        {
          id: "claude-ai-login",
          name: "Claude account",
          type: "terminal",
          args: ["--cli", "auth", "login", 7],
          env: { ACP_LOGIN: "1", BAD: 2 },
        },
        { id: "plain-terminal", name: "Terminal", type: "terminal" },
        { id: "key", name: "API key", type: "env_var", vars: [{ name: "CODEX_API_KEY" }] },
        { id: "old-key", name: "Old key", type: "env_var", varName: "GEMINI_API_KEY" },
        { id: "no-name" },
      ],
    }));
    const { acp } = await client();
    const hello = await acp.initialize();
    expect(hello.authMethods).toEqual([
      {
        id: "browser",
        name: "Log in",
        description: "Opens the browser",
        type: "agent",
        args: [],
        env: {},
        vars: [],
      },
      {
        id: "claude-ai-login",
        name: "Claude account",
        description: null,
        type: "terminal",
        args: ["--cli", "auth", "login"],
        env: { ACP_LOGIN: "1" },
        vars: [],
      },
      {
        id: "plain-terminal",
        name: "Terminal",
        description: null,
        type: "terminal",
        args: [],
        env: {},
        vars: [],
      },
      {
        id: "key",
        name: "API key",
        description: null,
        type: "env_var",
        args: [],
        env: {},
        vars: ["CODEX_API_KEY"],
      },
      {
        id: "old-key",
        name: "Old key",
        description: null,
        type: "env_var",
        args: [],
        env: {},
        vars: ["GEMINI_API_KEY"],
      },
    ]);
  });

  it("asks the agent to sign in with a method it offered, never a terminal one", async () => {
    agent
      .on("initialize", () => ({
        ...helloAnswer(),
        authMethods: [
          { id: "browser", name: "Log in" },
          { id: "tty", name: "Terminal", type: "terminal" },
        ],
      }))
      .on("authenticate", () => ({}));
    const { acp } = await client();
    await acp.initialize();
    await acp.authenticate("browser");
    expect(agent.requests("authenticate")[0].params).toEqual({ methodId: "browser" });
    await expect(acp.authenticate("tty")).rejects.toThrow("runs in a terminal");
    await expect(acp.authenticate("other")).rejects.toThrow("did not offer");
    expect(agent.requests("authenticate")).toHaveLength(1);
  });

  it.each([
    ["says it takes a message mid-turn", { _meta: { steering: { supported: true } } }, true],
    ["says nothing of it", {}, false],
    ["says it in another shape", { _meta: { steering: { supported: "yes" } } }, false],
    ["has a malformed _meta", { _meta: "steering" }, false],
    [
      "says it inside its capabilities only",
      { agentCapabilities: { _meta: { steering: { supported: true } } } },
      false,
    ],
  ])("reads steering from an agent that %s", async (_case, extra, steering) => {
    agent.on("initialize", () => ({ ...helloAnswer(), ...extra }));
    const { acp } = await client();
    expect((await acp.initialize()).steering).toBe(steering);
  });

  it.each([
    ["injected", "sent", false],
    ["promptRequired", "not_sent", false],
    ["failed", "not_sent", false],
    ["startedNewTurn", "sent", true],
  ])("sends into a turn and maps the outcome %s", async (outcome, result, warned) => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    agent.on("initialize", () => helloAnswer()).on("_session/steering", () => ({ outcome }));
    const { acp } = await client();
    await acp.initialize();
    await expect(acp.steer("sess_1", [{ type: "text", text: "secret words" }])).resolves.toBe(
      result,
    );
    expect(agent.requests("_session/steering")[0].params).toEqual({
      sessionId: "sess_1",
      prompt: [{ type: "text", text: "secret words" }],
      _meta: { steering: { idleBehavior: "promptRequired" } },
    });
    expect(warn).toHaveBeenCalledTimes(warned ? 1 : 0);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret words");
    warn.mockRestore();
  });

  it("refuses an agent that speaks another protocol version", async () => {
    agent.on("initialize", () => ({ ...helloAnswer(), protocolVersion: 2 }));
    const { acp } = await client();
    await expect(acp.initialize()).rejects.toThrow(
      "This agent speaks version 2 of the Agent Client Protocol, and RIM speaks only version 1.",
    );
    expect(acp.agent).toBeNull();
  });

  it("refuses an agent that names no protocol version", async () => {
    agent.on("initialize", () => ({ agentCapabilities: {} }));
    const { acp } = await client();
    await expect(acp.initialize()).rejects.toThrow(
      "This agent did not say which version of the Agent Client Protocol it speaks.",
    );
  });

  it("opens a session with RIM's server as an http entry with its header", async () => {
    agent
      .on("initialize", () => helloAnswer())
      .on("session/new", () => ({
        sessionId: "sess_1",
        modes: {
          currentModeId: "ask",
          availableModes: [
            { id: "ask", name: "Ask" },
            { id: "code", name: "Code", description: "Edits files" },
            { id: 3 },
          ],
        },
      }));
    const { acp } = await client();
    await acp.initialize();
    const opened = await acp.newSession({ cwd: "/home/a/project", mcpServers: [RIM_SERVER] });
    expect(agent.requests("session/new")[0].params).toEqual({
      cwd: "/home/a/project",
      mcpServers: [RIM_SERVER],
    });
    expect(opened).toEqual({
      sessionId: "sess_1",
      modes: {
        currentModeId: "ask",
        availableModes: [
          { id: "ask", name: "Ask", description: null },
          { id: "code", name: "Code", description: "Edits files" },
        ],
      },
      configOptions: null,
      models: null,
    });
  });

  it("opens a session without servers when given none", async () => {
    agent.on("session/new", () => ({ sessionId: "sess_2" }));
    const { acp } = await client();
    const opened = await acp.newSession({ cwd: "/p", mcpServers: [] });
    expect(agent.requests("session/new")[0].params).toEqual({ cwd: "/p", mcpServers: [] });
    expect(opened).toEqual({ sessionId: "sess_2", modes: null, configOptions: null, models: null });
  });

  it("refuses a session answer without a session id", async () => {
    agent.on("session/new", () => ({}));
    const { acp } = await client();
    await expect(acp.newSession({ cwd: "/p", mcpServers: [] })).rejects.toThrow(
      "The agent did not open a session.",
    );
  });

  it("loads or resumes only when the agent offers it", async () => {
    agent
      .on("initialize", () => helloAnswer(true, { loadSession: false }))
      .on("session/load", () => ({}));
    const { acp } = await client();
    await acp.initialize();
    await expect(acp.loadSession("s", { cwd: "/p", mcpServers: [] })).rejects.toThrow(
      "This agent can't open earlier sessions.",
    );
    await expect(acp.resumeSession("s", { cwd: "/p", mcpServers: [] })).rejects.toThrow(
      "This agent can't continue earlier sessions.",
    );
    expect(agent.requests("session/load")).toHaveLength(0);
    expect(agent.requests("session/resume")).toHaveLength(0);
  });

  it("sends a prompt, hears its updates and returns the stop reason", async () => {
    agent.on("session/prompt", (_params, id) => {
      queueMicrotask(() => {
        agent.update("sess_1", {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "Hel" },
          messageId: "m1",
        });
        agent.update("sess_1", {
          sessionUpdate: "tool_call",
          toolCallId: "call_1",
          title: "Reading config",
          kind: "read",
          status: "pending",
          locations: [{ path: "/p/config.json", line: 3 }],
          rawInput: { path: "/p/config.json" },
        });
        agent.update("sess_1", {
          sessionUpdate: "tool_call_update",
          toolCallId: "call_1",
          status: "completed",
          content: [
            {
              type: "diff",
              path: "/p/config.json",
              oldText: '{"debug":false}',
              newText: '{"debug":true}',
            },
          ],
        });
        agent.update("sess_1", { sessionUpdate: "usage_update", used: 1, size: 2 });
        agent.respond(id, { stopReason: "end_turn" });
      });
      return undefined;
    });
    const { acp, updates } = await client();
    await expect(acp.prompt("sess_1", [{ type: "text", text: "Fix it" }])).resolves.toBe(
      "end_turn",
    );
    expect(agent.requests("session/prompt")[0].params).toEqual({
      sessionId: "sess_1",
      prompt: [{ type: "text", text: "Fix it" }],
    });
    expect(updates.map(([sessionId, update]) => [sessionId, update.kind])).toEqual([
      ["sess_1", "agent_message_chunk"],
      ["sess_1", "tool_call"],
      ["sess_1", "tool_call_update"],
      ["sess_1", "usage_update"],
    ]);
    const [, created] = updates[1];
    const [, patched] = updates[2];
    if (created.kind !== "tool_call" || patched.kind !== "tool_call_update") throw new Error();
    expect(mergeToolCall(created.toolCall, patched.patch)).toEqual({
      toolCallId: "call_1",
      title: "Reading config",
      kind: "read",
      status: "completed",
      locations: [{ path: "/p/config.json", line: 3 }],
      rawInput: { path: "/p/config.json" },
      content: [
        {
          type: "diff",
          path: "/p/config.json",
          oldText: '{"debug":false}',
          newText: '{"debug":true}',
        },
      ],
    });
  });

  it("answers a permission request with the option the person chose", async () => {
    const seen: PermissionRequest[] = [];
    const { acp } = await client((request) => {
      seen.push(request);
      return Promise.resolve({ outcome: "selected", optionId: "allow-once" });
    });
    void acp;
    agent.ask(5, "session/request_permission", {
      sessionId: "sess_1",
      toolCall: { toolCallId: "call_1", title: "Run tests", kind: "execute" },
      options: [
        { optionId: "allow-once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject-once", name: "Reject", kind: "reject_once" },
        { optionId: "weird", name: "Weird", kind: "not_a_kind" },
      ],
    });
    await vi.waitFor(() => expect(agent.received).toHaveLength(1));
    expect(agent.received[0]).toEqual({
      jsonrpc: "2.0",
      id: 5,
      result: { outcome: { outcome: "selected", optionId: "allow-once" } },
    });
    expect(seen[0]).toMatchObject({
      sessionId: "sess_1",
      toolCall: { toolCallId: "call_1", title: "Run tests", kind: "execute" },
      options: [
        { optionId: "allow-once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject-once", name: "Reject", kind: "reject_once" },
      ],
    });
  });

  it("answers cancelled for an option the agent did not offer", async () => {
    await client(() => Promise.resolve({ outcome: "selected", optionId: "made-up" }));
    agent.ask(6, "session/request_permission", {
      sessionId: "sess_1",
      toolCall: { toolCallId: "call_1" },
      options: [{ optionId: "allow-once", name: "Allow once", kind: "allow_once" }],
    });
    await vi.waitFor(() => expect(agent.received).toHaveLength(1));
    expect(agent.received[0].result).toEqual({ outcome: { outcome: "cancelled" } });
  });

  it("answers every waiting permission request cancelled when the turn is cancelled", async () => {
    const signals: AbortSignal[] = [];
    const { acp } = await client((request) => {
      signals.push(request.signal);
      return new Promise(() => {});
    });
    for (const id of [7, 8]) {
      agent.ask(id, "session/request_permission", {
        sessionId: "sess_1",
        toolCall: { toolCallId: `call_${id}` },
        options: [{ optionId: "allow-once", name: "Allow once", kind: "allow_once" }],
      });
    }
    await vi.waitFor(() => expect(signals).toHaveLength(2));
    await acp.cancel("sess_1");
    await vi.waitFor(() => expect(agent.received).toHaveLength(3));
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    expect(agent.requests("session/cancel")).toEqual([
      { jsonrpc: "2.0", method: "session/cancel", params: { sessionId: "sess_1" } },
    ]);
    const answers = agent.received.filter((message) => message.id === 7 || message.id === 8);
    expect(answers.map((message) => message.result)).toEqual([
      { outcome: { outcome: "cancelled" } },
      { outcome: { outcome: "cancelled" } },
    ]);
  });

  it("sets a mode", async () => {
    agent.on("session/set_mode", () => ({}));
    const { acp } = await client();
    await acp.setMode("sess_1", "code");
    expect(agent.requests("session/set_mode")[0].params).toEqual({
      sessionId: "sess_1",
      modeId: "code",
    });
  });

  it("reads the config options and models of a new and a loaded session", async () => {
    const answer = {
      sessionId: "sess_1",
      configOptions: WIRE_OPTIONS,
      models: {
        currentModelId: "m1",
        availableModels: [
          { modelId: "m1", name: "One" },
          { modelId: "", name: "None" },
        ],
      },
    };
    agent
      .on("initialize", () => helloAnswer())
      .on("session/new", () => answer)
      .on("session/load", () => ({ configOptions: WIRE_OPTIONS }));
    const { acp } = await client();
    await acp.initialize();
    const opened = await acp.newSession({ cwd: "/p", mcpServers: [] });
    expect(opened.configOptions).toEqual(PARSED_OPTIONS);
    expect(opened.models).toEqual({
      currentModelId: "m1",
      availableModels: [{ modelId: "m1", name: "One", description: null }],
    });
    const loaded = await acp.loadSession("sess_1", { cwd: "/p", mcpServers: [] });
    expect(loaded).toEqual({ modes: null, configOptions: PARSED_OPTIONS, models: null });
  });

  it("sets a config option and returns every option the agent answers with", async () => {
    agent.on("session/set_config_option", () => ({ configOptions: WIRE_OPTIONS }));
    const { acp } = await client();
    await expect(acp.setConfigOption("sess_1", "model", "opus")).resolves.toEqual(PARSED_OPTIONS);
    expect(agent.requests("session/set_config_option")[0].params).toEqual({
      sessionId: "sess_1",
      configId: "model",
      value: "opus",
    });
    agent.on("session/set_config_option", () => ({}));
    await expect(acp.setConfigOption("sess_1", "model", "opus")).resolves.toBeNull();
  });

  it("sets a model of the older model list", async () => {
    agent.on("session/set_model", () => ({}));
    const { acp } = await client();
    await acp.setModel("sess_1", "m2");
    expect(agent.requests("session/set_model")[0].params).toEqual({
      sessionId: "sess_1",
      modelId: "m2",
    });
  });
});

/** Config options as an agent sends them: a model, an effort in groups, and ones RIM skips. */
const WIRE_OPTIONS = [
  {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: "sonnet",
    options: [
      { value: "sonnet", name: "Sonnet", description: "Fast" },
      { value: "opus", name: "Opus" },
      { name: "no value" },
    ],
  },
  {
    id: "effort",
    name: "Effort",
    type: "select",
    currentValue: "max",
    options: [{ group: "g", name: "Levels", options: [{ value: "low", name: "Low" }] }],
  },
  { id: "brave", name: "Brave", type: "boolean", currentValue: true },
  { id: "broken", type: "select", currentValue: "x", options: [] },
];

/** {@link WIRE_OPTIONS} as RIM reads them. */
const PARSED_OPTIONS = [
  {
    id: "model",
    name: "Model",
    description: null,
    category: "model",
    currentValue: "sonnet",
    groups: [
      {
        name: null,
        choices: [
          { value: "sonnet", name: "Sonnet", description: "Fast" },
          { value: "opus", name: "Opus", description: null },
        ],
      },
    ],
  },
  {
    id: "effort",
    name: "Effort",
    description: null,
    category: null,
    currentValue: "max",
    groups: [
      { name: null, choices: [{ value: "max", name: "max", description: null }] },
      { name: "Levels", choices: [{ value: "low", name: "Low", description: null }] },
    ],
  },
];

describe("parseSessionUpdate", () => {
  it("reads a usage update, with the cost when it is well formed", () => {
    const base = { sessionUpdate: "usage_update", used: 53000, size: 200000 };
    expect(parseSessionUpdate(base)).toEqual({
      kind: "usage_update",
      used: 53000,
      size: 200000,
      cost: null,
      limits: null,
    });
    expect(parseSessionUpdate({ ...base, cost: { amount: 0.045, currency: "USD" } })).toEqual({
      kind: "usage_update",
      used: 53000,
      size: 200000,
      cost: { amount: 0.045, currency: "USD" },
      limits: null,
    });
    for (const cost of [
      "1",
      { amount: "1", currency: "USD" },
      { amount: 1 },
      { amount: 1, currency: "" },
      { amount: 1, currency: 5 },
    ]) {
      expect(parseSessionUpdate({ ...base, cost })).toMatchObject({
        kind: "usage_update",
        cost: null,
      });
    }
  });

  describe("plan limits", () => {
    const base = { sessionUpdate: "usage_update", used: 1, size: 2 };
    const limitsOf = (rateLimit: unknown) => {
      const update = parseSessionUpdate({ ...base, _meta: { "_claude/rateLimit": rateLimit } });
      if (update.kind !== "usage_update") throw new Error("not a usage update");
      return update.limits;
    };

    it("reads the window of a real report", () => {
      expect(
        limitsOf({
          status: "allowed",
          resetsAt: 1797048000,
          rateLimitType: "seven_day",
          overageStatus: "rejected",
          overageDisabledReason: "org_level_disabled",
          isUsingOverage: false,
          unifiedWindows: {
            seven_day: { utilization: 0.03, resetsAt: 1797048000, status: "allowed" },
          },
        }),
      ).toEqual({ seven_day: { share: 0.03, resetsAt: 1797048000000, reached: false } });
    });

    it("reads both windows and a rejected one as reached", () => {
      expect(
        limitsOf({
          unifiedWindows: {
            five_hour: { utilization: 1.2, resetsAt: 1000, status: "rejected" },
            seven_day: { utilization: 0.5, status: "allowed_warning" },
          },
        }),
      ).toEqual({
        five_hour: { share: 1.2, resetsAt: 1000000, reached: true },
        seven_day: { share: 0.5, resetsAt: null, reached: false },
      });
    });

    it("falls back to the top-level window", () => {
      expect(
        limitsOf({
          rateLimitType: "five_hour",
          utilization: 0.4,
          resetsAt: 60,
          status: "rejected",
        }),
      ).toEqual({ five_hour: { share: 0.4, resetsAt: 60000, reached: true } });
    });

    it("ignores other window types and malformed reports without losing the update", () => {
      for (const rateLimit of [
        { rateLimitType: "overage", utilization: 0.4, resetsAt: 60 },
        { unifiedWindows: { five_hour: { utilization: "0.4" } } },
        { unifiedWindows: { five_hour: { utilization: -1 } } },
        { unifiedWindows: { monthly: { utilization: 0.1 } } },
        { unifiedWindows: "x" },
        "x",
        null,
      ]) {
        expect(limitsOf(rateLimit)).toBeNull();
      }
      expect(parseSessionUpdate({ ...base, _meta: "x" })).toMatchObject({
        kind: "usage_update",
        limits: null,
      });
    });
  });

  it("keeps a usage update with a bad count as unknown", () => {
    for (const [used, size] of [
      [-1, 10],
      [1.5, 10],
      ["1", 10],
      [1, -10],
      [1, 0.5],
      [1, "10"],
      [undefined, 10],
      [1, undefined],
    ]) {
      expect(parseSessionUpdate({ sessionUpdate: "usage_update", used, size })).toEqual({
        kind: "unknown",
      });
    }
  });

  it("reads each kind it knows and keeps the rest as unknown", () => {
    expect(
      parseSessionUpdate({
        sessionUpdate: "plan",
        entries: [
          { content: "Read the logs", priority: "high", status: "completed" },
          { content: "Fix", priority: "urgent", status: "later" },
          { priority: "low" },
        ],
      }),
    ).toEqual({
      kind: "plan",
      entries: [
        { content: "Read the logs", priority: "high", status: "completed" },
        { content: "Fix", priority: "medium", status: "pending" },
      ],
    });
    expect(
      parseSessionUpdate({
        sessionUpdate: "available_commands_update",
        availableCommands: [{ name: "web", description: "Search", input: { hint: "query" } }],
      }),
    ).toEqual({
      kind: "available_commands_update",
      commands: [{ name: "web", description: "Search", hint: "query" }],
    });
    expect(
      parseSessionUpdate({ sessionUpdate: "current_mode_update", currentModeId: "x" }),
    ).toEqual({ kind: "current_mode_update", currentModeId: "x" });
    expect(
      parseSessionUpdate({ sessionUpdate: "config_option_update", configOptions: WIRE_OPTIONS }),
    ).toEqual({ kind: "config_option_update", configOptions: PARSED_OPTIONS });
    expect(parseSessionUpdate({ sessionUpdate: "config_option_update" })).toEqual({
      kind: "unknown",
    });
    expect(
      parseSessionUpdate({ sessionUpdate: "agent_thought_chunk", content: { type: "text" } }),
    ).toEqual({ kind: "agent_thought_chunk", content: { type: "unknown" }, messageId: null });
    expect(parseSessionUpdate({ sessionUpdate: "tool_call" })).toEqual({ kind: "unknown" });
    expect(parseSessionUpdate({ sessionUpdate: "compaction_update" })).toEqual({ kind: "unknown" });
    expect(parseSessionUpdate("plan")).toEqual({ kind: "unknown" });
  });

  it("reads a background task that started", () => {
    expect(parseSessionUpdate(taskSpawned("t1", "c1", { name: "make", extra: 1 }))).toEqual({
      kind: "background_started",
      task: { id: "t1", name: "make", taskType: "shell", canStop: true, toolCallId: "c1" },
    });
    expect(
      parseSessionUpdate({
        sessionUpdate: "async_task_spawned",
        asyncTaskId: "t2",
        name: "",
        description: "Look around",
        canStop: "yes",
        toolCallId: 4,
      }),
    ).toEqual({
      kind: "background_started",
      task: { id: "t2", name: "Look around", taskType: "", canStop: false, toolCallId: null },
    });
    for (const asyncTaskId of [undefined, "", 7]) {
      expect(parseSessionUpdate({ sessionUpdate: "async_task_spawned", asyncTaskId })).toEqual({
        kind: "unknown",
      });
    }
  });

  it("reads only the fields a background task's update changes", () => {
    const progress = (fields: Record<string, string | boolean | null>) =>
      parseSessionUpdate({
        sessionUpdate: "async_task_progress",
        asyncTaskId: "t1",
        state: "running",
        ...fields,
      });
    expect(progress({ name: null, toolCallId: null })).toEqual({
      kind: "background_changed",
      id: "t1",
      patch: {},
    });
    expect(progress({ name: "make all", toolCallId: "c1", canStop: false })).toEqual({
      kind: "background_changed",
      id: "t1",
      patch: { name: "make all", toolCallId: "c1", canStop: false },
    });
    expect(parseSessionUpdate({ sessionUpdate: "async_task_progress" })).toEqual({
      kind: "unknown",
    });
  });

  it("reads how a background task ended, and no end it does not know", () => {
    for (const state of ["completed", "failed", "stopped"]) {
      expect(parseSessionUpdate(taskEnded("t1", state))).toEqual({
        kind: "background_ended",
        id: "t1",
        state,
      });
    }
    expect(parseSessionUpdate(taskEnded("t1", "running"))).toEqual({ kind: "unknown" });
    expect(parseSessionUpdate(taskEnded(""))).toEqual({ kind: "unknown" });
  });

  it("keeps an unknown tool kind as other and leaves out null fields of an update", () => {
    const update = parseSessionUpdate({
      sessionUpdate: "tool_call_update",
      toolCallId: "c",
      kind: "teleport",
      title: null,
      rawInput: null,
      content: [{ type: "terminal", terminalId: "t1" }, { type: "html" }],
    });
    expect(update).toEqual({
      kind: "tool_call_update",
      patch: { toolCallId: "c", kind: "other", content: [{ type: "terminal", terminalId: "t1" }] },
    });
  });
});
