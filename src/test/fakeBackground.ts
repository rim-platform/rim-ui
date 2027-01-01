/** What Claude Code's and Codex's ACP adapters send of their background tasks, for tests. */

import { helloAnswer, type FakeMessage } from "./fakeAcpAgent";

/** An `initialize` answer of an agent that reports its background tasks and can be steered. */
export function backgroundHello(): FakeMessage {
  return {
    ...helloAnswer(),
    _meta: {
      steering: { supported: true },
      jetbrains: { air: { version: 1, capabilities: ["sessionFailure", "asyncTasks"] } },
    },
  };
}

/** The tool call `toolCallId` of a command, as Codex reports it. */
export function commandCall(toolCallId: string, title: string, status = "in_progress") {
  return {
    sessionUpdate: "tool_call",
    toolCallId,
    name: "exec_command",
    kind: "execute",
    title,
    status,
    content: [],
  };
}

/** A change of the tool call `toolCallId`'s status. */
export function callStatus(toolCallId: string, status: string) {
  return { sessionUpdate: "tool_call_update", toolCallId, status };
}

/** A command that went on in the background, started by the tool call `toolCallId`. */
export function taskSpawned(
  asyncTaskId: string,
  toolCallId: string | null = null,
  extra: FakeMessage = {},
) {
  return {
    sessionUpdate: "async_task_spawned",
    asyncTaskId,
    name: `Run ${asyncTaskId}`,
    taskType: "shell",
    showInTranscript: false,
    canStop: true,
    ...(toolCallId !== null ? { toolCallId } : {}),
    ...extra,
  };
}

/** A turn Claude Code starts by itself. */
export function ownTurnSpawned(asyncTaskId: string) {
  return taskSpawned(asyncTaskId, null, {
    name: "Claude is working",
    taskType: "turn",
    description: 'Background command "Run the build" completed (exit code 0)',
  });
}

/** The end of a background task or of a turn of the agent's own. */
export function taskEnded(asyncTaskId: string, state = "completed") {
  return { sessionUpdate: "async_task_state_update", asyncTaskId, state };
}
