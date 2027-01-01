/**
 * The client side of the Agent Client Protocol, version 1, over an {@link AcpConnection}: it
 * initializes the agent, opens sessions, sends prompts and turns the agent's `session/update`
 * notifications and `session/request_permission` requests into typed values. RIM offers the
 * agent no file system and no terminal: the agent works with its own tools and RIM shows what
 * it does. RIM can run the agent's own sign-in in a terminal, so it says so, and asks the agent
 * to sign in itself with `authenticate`. Everything parsed here came from the agent and is
 * untrusted; fields that are missing or of the wrong type are left out or given their protocol
 * default.
 */

import { logger } from "../../../core/logger";
import type { AcpConnection, JsonValue } from "./acpConnection";

/** The protocol version RIM speaks. */
export const ACP_PROTOCOL_VERSION = 1;

/** How long `initialize`, `session/new`, `session/load` and `session/resume` may take. */
export const SETUP_TIMEOUT_MS = 60_000;

/** How long `authenticate` may take, while the person signs in in their browser. */
export const AUTHENTICATE_TIMEOUT_MS = 10 * 60_000;

/** How long the agent may take to answer that a background task was stopped. */
export const STOP_TASK_TIMEOUT_MS = 15_000;

/** The version this bundle was built as. */
const CLIENT_VERSION = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0";

/** A content block in a message, a prompt or a tool call. */
export type ContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; mimeType: string; uri: string | null }
  | { type: "audio"; mimeType: string }
  | {
      type: "resource_link";
      uri: string;
      name: string;
      title: string | null;
      mimeType: string | null;
    }
  | { type: "resource"; uri: string; mimeType: string | null; text: string | null }
  | { type: "unknown" };

/** The plain text of a content block, or a short note of what it is. */
export function blockText(block: ContentBlock): string {
  switch (block.type) {
    case "text":
      return block.text;
    case "resource_link":
      return `${block.title ?? block.name} (${block.uri})`;
    case "resource":
      return block.text ?? block.uri;
    case "image":
      return "[An image]";
    case "audio":
      return "[Audio]";
    case "unknown":
      return "[Content RIM can't show]";
  }
}

/** What kind of work a tool call does. */
export type ToolKind =
  | "read"
  | "edit"
  | "delete"
  | "move"
  | "search"
  | "execute"
  | "think"
  | "fetch"
  | "switch_mode"
  | "other";

/**
 * Where a tool call is. `cancelled` is RIM's own: a call that had not finished when the person
 * cancelled the turn.
 */
export type ToolCallStatus = "pending" | "in_progress" | "completed" | "failed" | "cancelled";

/** What a tool call shows. */
export type ToolCallContent =
  | { type: "content"; content: ContentBlock }
  | { type: "diff"; path: string; oldText: string | null; newText: string }
  | { type: "terminal"; terminalId: string };

/** A file a tool call works on. */
export interface ToolCallLocation {
  path: string;
  /** The line, from 1, or `null`. */
  line: number | null;
}

/** A tool call, as the agent reported it so far. */
export interface ToolCall {
  toolCallId: string;
  title: string;
  kind: ToolKind;
  status: ToolCallStatus;
  content: ToolCallContent[];
  locations: ToolCallLocation[];
  /** What the tool was called with, as the agent sent it. */
  rawInput?: JsonValue;
  /** What the tool returned, as the agent sent it. */
  rawOutput?: JsonValue;
  /**
   * RIM's own: `running` while what the call started runs in the background, `stopped` once that
   * was stopped. Without it the call's `status` says where it is.
   */
  background?: "running" | "stopped";
}

/** The fields of a tool call an update changes; the others keep their value. */
export type ToolCallPatch = Pick<ToolCall, "toolCallId"> &
  Partial<Omit<ToolCall, "toolCallId" | "background">>;

/** How important a plan entry is. */
export type PlanPriority = "high" | "medium" | "low";
/** Where a plan entry is. */
export type PlanEntryStatus = "pending" | "in_progress" | "completed";

/** One step of the agent's plan. */
export interface PlanEntry {
  content: string;
  priority: PlanPriority;
  status: PlanEntryStatus;
}

/** A mode the agent can work in. */
export interface SessionMode {
  id: string;
  name: string;
  description: string | null;
}

/** The modes of a session and the one it is in. */
export interface SessionModes {
  currentModeId: string;
  availableModes: SessionMode[];
}

/** One value a config option can take. */
export interface ConfigChoice {
  value: string;
  name: string;
  description: string | null;
}

/** A run of a config option's values, under a group name or none. */
export interface ConfigChoiceGroup {
  /** The group's name, or `null` for values the agent did not group. */
  name: string | null;
  choices: ConfigChoice[];
}

/**
 * A setting of a session the agent offers as a choice of values, such as its model, reasoning
 * effort or mode. Only `select` options are read; RIM does not advertise boolean ones.
 */
export interface SessionConfigOption {
  id: string;
  name: string;
  description: string | null;
  /** `mode`, `model`, `model_config`, `thought_level`, another the agent names, or `null`. */
  category: string | null;
  currentValue: string;
  /** The values, in the agent's order; the current value is always among them. */
  groups: ConfigChoiceGroup[];
}

/** A model of the agent's older model list. */
export interface SessionModel {
  modelId: string;
  name: string;
  description: string | null;
}

/** The agent's older model list of a session and the model it uses. */
export interface SessionModels {
  currentModelId: string;
  availableModels: SessionModel[];
}

/** What the agent says a session can be set to when it opens. */
export interface SessionSettings {
  modes: SessionModes | null;
  /** The agent's config options, in its order, or `null` when it sent none. */
  configOptions: SessionConfigOption[] | null;
  models: SessionModels | null;
}

/** A slash command the agent offers. */
export interface AgentCommand {
  name: string;
  description: string;
  /** What to write after the command, or `null`. */
  hint: string | null;
}

/** What the agent says a session has cost so far. */
export interface SessionCost {
  amount: number;
  /** An ISO 4217 code, or another unit such as `credits`. */
  currency: string;
}

/** A window of the agent's plan limits. */
export type PlanLimitWindow = "five_hour" | "seven_day";

/** How much of one plan-limit window is used, and when it resets. */
export interface PlanLimit {
  /** The used share of the window as a fraction, from 0; it can exceed 1. */
  share: number;
  /** When the window resets, in milliseconds since the epoch, or `null` when not reported. */
  resetsAt: number | null;
  /** Whether the agent says the limit is reached. */
  reached: boolean;
}

/** The plan limits an agent reported, by window; a window it did not report is absent. */
export type PlanLimits = Partial<Record<PlanLimitWindow, PlanLimit>>;

/** Work the agent started apart from its turn, as it reported it. */
export interface StartedTask {
  id: string;
  /** What the agent calls it, empty when it gave no name. */
  name: string;
  /** `shell` for a command, `turn` for the agent working by itself, or another kind it names. */
  taskType: string;
  canStop: boolean;
  /** The tool call that started it, or `null`. */
  toolCallId: string | null;
}

/** The fields of a background task an update changes; the others keep their value. */
export type TaskPatch = Partial<Pick<StartedTask, "name" | "canStop">> & { toolCallId?: string };

/** How a background task ended. */
export type TaskEnd = "completed" | "failed" | "stopped";

/** One `session/update`, by kind. A kind RIM does not know is kept as `unknown`. */
export type SessionUpdate =
  | { kind: "user_message_chunk"; content: ContentBlock; messageId: string | null }
  | { kind: "agent_message_chunk"; content: ContentBlock; messageId: string | null }
  | { kind: "agent_thought_chunk"; content: ContentBlock; messageId: string | null }
  | { kind: "tool_call"; toolCall: ToolCall }
  | { kind: "tool_call_update"; patch: ToolCallPatch }
  | { kind: "plan"; entries: PlanEntry[] }
  | { kind: "available_commands_update"; commands: AgentCommand[] }
  | { kind: "current_mode_update"; currentModeId: string }
  | { kind: "config_option_update"; configOptions: SessionConfigOption[] }
  | { kind: "session_info_update"; title: string | null }
  | {
      kind: "usage_update";
      used: number;
      size: number;
      cost: SessionCost | null;
      limits: PlanLimits | null;
    }
  | { kind: "background_started"; task: StartedTask }
  | { kind: "background_changed"; id: string; patch: TaskPatch }
  | { kind: "background_ended"; id: string; state: TaskEnd }
  | { kind: "unknown" };

/** Why a turn ended. */
export type StopReason = "end_turn" | "max_tokens" | "max_turn_requests" | "refusal" | "cancelled";

/** What one permission option means; only a hint for how to show it. */
export type PermissionOptionKind = "allow_once" | "allow_always" | "reject_once" | "reject_always";

/** One answer the agent offers to a permission request. */
export interface PermissionOption {
  optionId: string;
  name: string;
  kind: PermissionOptionKind;
}

/** A permission request from the agent. */
export interface PermissionRequest {
  sessionId: string;
  /** What the agent wants to do: the fields of the tool call it sent with the request. */
  toolCall: ToolCallPatch;
  options: PermissionOption[];
  /** Aborts when the request no longer needs an answer: the turn was cancelled or the agent withdrew it. */
  signal: AbortSignal;
}

/** The answer to a permission request. */
export type PermissionOutcome =
  { outcome: "selected"; optionId: string } | { outcome: "cancelled" };

/** A way the agent offers to sign in. */
export interface AuthMethod {
  id: string;
  name: string;
  description: string | null;
  /** `agent`, `terminal`, `env_var` or another kind the agent names. */
  type: string;
  /** For `terminal`: the arguments to add to the agent's own, empty when none. */
  args: string[];
  /** For `terminal`: the environment variables to set, empty when none. */
  env: Record<string, string>;
  /** For `env_var`: the names of the variables the agent reads, empty when it names none. */
  vars: string[];
}

/** What the agent said about itself in `initialize`. */
export interface AgentHello {
  protocolVersion: number;
  /** The agent's capabilities, as it sent them. */
  agentCapabilities: AgentCapabilities;
  /** Whether the agent takes a message into a running turn. */
  steering: boolean;
  /** Whether the agent reports its background tasks and can stop them. */
  backgroundTasks: boolean;
  agentInfo: { name: string; title: string | null; version: string | null } | null;
  authMethods: AuthMethod[];
}

/** The capabilities RIM reads, from the agent's own object. */
export interface AgentCapabilities {
  loadSession: boolean;
  /** Whether the agent can resume a session without replaying it. */
  resumeSession: boolean;
  mcpCapabilities: { http: boolean; sse: boolean };
  promptCapabilities: { image: boolean; audio: boolean; embeddedContext: boolean };
  /** The whole object as the agent sent it. */
  raw: JsonValue;
}

/** An MCP server reached over HTTP, handed to the agent for one session. */
export interface AcpHttpMcpServer {
  type: "http";
  name: string;
  url: string;
  headers: { name: string; value: string }[];
}

/** Whether a message reached the running turn. */
export type SteerOutcome = "sent" | "not_sent";

/** What opening or resuming a session needs. */
export interface SessionSetup {
  /** The session's working folder, a full path. */
  cwd: string;
  mcpServers: AcpHttpMcpServer[];
  /** Options for the agent itself, sent as the request's `_meta`; none when absent. */
  meta?: { [key: string]: JsonValue };
}

/** What an opened session has. */
export interface OpenedSession extends SessionSettings {
  sessionId: string;
}

/** What the client hands its owner. */
export interface AcpClientHandlers {
  /** Hears each `session/update`. */
  onUpdate: (sessionId: string, update: SessionUpdate) => void;
  /**
   * Answers a permission request. Whatever it resolves, a request whose signal aborted is
   * answered `cancelled`, and so is an option the agent did not offer.
   */
  onPermission: (request: PermissionRequest) => Promise<PermissionOutcome>;
}

type JsonObject = { [key: string]: JsonValue };

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function field(object: JsonObject, key: string): JsonValue | undefined {
  return Object.prototype.hasOwnProperty.call(object, key) ? object[key] : undefined;
}

function text(object: JsonObject, key: string): string | null {
  const value = field(object, key);
  return typeof value === "string" ? value : null;
}

function flag(object: JsonValue | undefined, key: string): boolean {
  return isObject(object) && field(object, key) === true;
}

function oneOf<T extends string>(value: JsonValue | undefined, allowed: readonly T[]): T | null {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

const TOOL_KINDS: readonly ToolKind[] = [
  "read",
  "edit",
  "delete",
  "move",
  "search",
  "execute",
  "think",
  "fetch",
  "switch_mode",
  "other",
];
const WIRE_TOOL_STATUSES: readonly ToolCallStatus[] = [
  "pending",
  "in_progress",
  "completed",
  "failed",
];
const PRIORITIES: readonly PlanPriority[] = ["high", "medium", "low"];
const ENTRY_STATUSES: readonly PlanEntryStatus[] = ["pending", "in_progress", "completed"];
const STOP_REASONS: readonly StopReason[] = [
  "end_turn",
  "max_tokens",
  "max_turn_requests",
  "refusal",
  "cancelled",
];
const TASK_ENDS: readonly TaskEnd[] = ["completed", "failed", "stopped"];
const OPTION_KINDS: readonly PermissionOptionKind[] = [
  "allow_once",
  "allow_always",
  "reject_once",
  "reject_always",
];

/**
 * Reads a content block.
 *
 * @returns The block, or `unknown` when it is not one RIM knows or lacks what it needs.
 */
export function parseContentBlock(value: JsonValue | undefined): ContentBlock {
  if (!isObject(value)) return { type: "unknown" };
  switch (field(value, "type")) {
    case "text": {
      const body = text(value, "text");
      return body === null ? { type: "unknown" } : { type: "text", text: body };
    }
    case "image": {
      const mimeType = text(value, "mimeType");
      return mimeType === null
        ? { type: "unknown" }
        : { type: "image", mimeType, uri: text(value, "uri") };
    }
    case "audio": {
      const mimeType = text(value, "mimeType");
      return mimeType === null ? { type: "unknown" } : { type: "audio", mimeType };
    }
    case "resource_link": {
      const uri = text(value, "uri");
      const name = text(value, "name");
      if (uri === null || name === null) return { type: "unknown" };
      return {
        type: "resource_link",
        uri,
        name,
        title: text(value, "title"),
        mimeType: text(value, "mimeType"),
      };
    }
    case "resource": {
      const resource = field(value, "resource");
      if (!isObject(resource)) return { type: "unknown" };
      const uri = text(resource, "uri");
      if (uri === null) return { type: "unknown" };
      return {
        type: "resource",
        uri,
        mimeType: text(resource, "mimeType"),
        text: text(resource, "text"),
      };
    }
    default:
      return { type: "unknown" };
  }
}

function parseToolContent(value: JsonValue): ToolCallContent | null {
  if (!isObject(value)) return null;
  switch (field(value, "type")) {
    case "content":
      return { type: "content", content: parseContentBlock(field(value, "content")) };
    case "diff": {
      const path = text(value, "path");
      const newText = text(value, "newText");
      if (path === null || newText === null) return null;
      return { type: "diff", path, oldText: text(value, "oldText"), newText };
    }
    case "terminal": {
      const terminalId = text(value, "terminalId");
      return terminalId === null ? null : { type: "terminal", terminalId };
    }
    default:
      return null;
  }
}

function parseLocation(value: JsonValue): ToolCallLocation | null {
  if (!isObject(value)) return null;
  const path = text(value, "path");
  if (path === null) return null;
  const line = field(value, "line");
  return {
    path,
    line: typeof line === "number" && Number.isInteger(line) && line >= 0 ? line : null,
  };
}

function list<T>(value: JsonValue | undefined, parse: (item: JsonValue) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const items: T[] = [];
  for (const item of value) {
    const parsed = parse(item);
    if (parsed !== null) items.push(parsed);
  }
  return items;
}

/**
 * Reads the fields of a tool call that are present. Missing and `null` fields are left out, so
 * they keep their value when merged.
 *
 * @returns The patch, or `null` when there is no `toolCallId`.
 */
export function parseToolCallPatch(value: JsonValue | undefined): ToolCallPatch | null {
  if (!isObject(value)) return null;
  const toolCallId = text(value, "toolCallId");
  if (toolCallId === null || toolCallId === "") return null;
  const patch: ToolCallPatch = { toolCallId };
  const title = text(value, "title");
  if (title !== null) patch.title = title;
  const kind = field(value, "kind");
  if (kind !== undefined && kind !== null) patch.kind = oneOf(kind, TOOL_KINDS) ?? "other";
  const status = oneOf(field(value, "status"), WIRE_TOOL_STATUSES);
  if (status !== null) patch.status = status;
  const content = list(field(value, "content"), parseToolContent);
  if (content !== null) patch.content = content;
  const locations = list(field(value, "locations"), parseLocation);
  if (locations !== null) patch.locations = locations;
  const rawInput = field(value, "rawInput");
  if (rawInput !== undefined && rawInput !== null) patch.rawInput = rawInput;
  const rawOutput = field(value, "rawOutput");
  if (rawOutput !== undefined && rawOutput !== null) patch.rawOutput = rawOutput;
  return patch;
}

/**
 * Applies a tool call update: the fields it has replace the call's, `content` and `locations`
 * as whole lists, and the rest stay.
 *
 * @param call - The call so far, or `undefined` when the update is the first RIM hears of it.
 * @param patch - The update.
 * @returns The merged call.
 */
export function mergeToolCall(call: ToolCall | undefined, patch: ToolCallPatch): ToolCall {
  const base: ToolCall = call ?? {
    toolCallId: patch.toolCallId,
    title: "",
    kind: "other",
    status: "pending",
    content: [],
    locations: [],
  };
  const merged: ToolCall = { ...base };
  if (patch.title !== undefined) merged.title = patch.title;
  if (patch.kind !== undefined) merged.kind = patch.kind;
  if (patch.status !== undefined) merged.status = patch.status;
  if (patch.content !== undefined) merged.content = patch.content;
  if (patch.locations !== undefined) merged.locations = patch.locations;
  if (patch.rawInput !== undefined) merged.rawInput = patch.rawInput;
  if (patch.rawOutput !== undefined) merged.rawOutput = patch.rawOutput;
  return merged;
}

function parsePlanEntry(value: JsonValue): PlanEntry | null {
  if (!isObject(value)) return null;
  const content = text(value, "content");
  if (content === null) return null;
  return {
    content,
    priority: oneOf(field(value, "priority"), PRIORITIES) ?? "medium",
    status: oneOf(field(value, "status"), ENTRY_STATUSES) ?? "pending",
  };
}

function parseMode(value: JsonValue): SessionMode | null {
  if (!isObject(value)) return null;
  const id = text(value, "id");
  const name = text(value, "name");
  if (id === null || name === null) return null;
  return { id, name, description: text(value, "description") };
}

/**
 * Reads a session's modes.
 *
 * @returns The modes, or `null` when there are none or they are not well formed.
 */
export function parseModes(value: JsonValue | undefined): SessionModes | null {
  if (!isObject(value)) return null;
  const currentModeId = text(value, "currentModeId");
  const availableModes = list(field(value, "availableModes"), parseMode);
  if (currentModeId === null || availableModes === null || availableModes.length === 0) {
    return null;
  }
  return { currentModeId, availableModes };
}

function parseChoice(value: JsonValue): ConfigChoice | null {
  if (!isObject(value)) return null;
  const choice = text(value, "value");
  const name = text(value, "name");
  if (choice === null || name === null) return null;
  return { value: choice, name, description: text(value, "description") };
}

/** Reads a select option's values, flat or in groups, into groups in the agent's order. */
function parseChoiceGroups(value: JsonValue | undefined): ConfigChoiceGroup[] {
  if (!Array.isArray(value)) return [];
  const groups: ConfigChoiceGroup[] = [];
  for (const item of value) {
    if (isObject(item) && Array.isArray(field(item, "options"))) {
      const choices = list(field(item, "options"), parseChoice) ?? [];
      if (choices.length > 0) groups.push({ name: text(item, "name") ?? "", choices });
      continue;
    }
    const choice = parseChoice(item);
    if (choice === null) continue;
    const last = groups[groups.length - 1];
    if (last && last.name === null) last.choices.push(choice);
    else groups.push({ name: null, choices: [choice] });
  }
  return groups;
}

function parseConfigOption(value: JsonValue): SessionConfigOption | null {
  if (!isObject(value) || field(value, "type") !== "select") return null;
  const id = text(value, "id");
  const name = text(value, "name");
  const currentValue = text(value, "currentValue");
  if (id === null || id === "" || name === null || currentValue === null) return null;
  const groups = parseChoiceGroups(field(value, "options"));
  const offered = groups.some((group) =>
    group.choices.some((choice) => choice.value === currentValue),
  );
  if (!offered)
    groups.unshift({
      name: null,
      choices: [{ value: currentValue, name: currentValue, description: null }],
    });
  return {
    id,
    name,
    description: text(value, "description"),
    category: text(value, "category"),
    currentValue,
    groups,
  };
}

/**
 * Reads a session's config options, keeping the `select` ones in the agent's order.
 *
 * @returns The options, or `null` when the value is not a list.
 */
export function parseConfigOptions(value: JsonValue | undefined): SessionConfigOption[] | null {
  return list(value, parseConfigOption);
}

function parseModel(value: JsonValue): SessionModel | null {
  if (!isObject(value)) return null;
  const modelId = text(value, "modelId");
  const name = text(value, "name");
  if (modelId === null || modelId === "" || name === null) return null;
  return { modelId, name, description: text(value, "description") };
}

/**
 * Reads the agent's older model list of a session.
 *
 * @returns The models, or `null` when there are none or they are not well formed.
 */
export function parseModels(value: JsonValue | undefined): SessionModels | null {
  if (!isObject(value)) return null;
  const currentModelId = text(value, "currentModelId");
  const availableModels = list(field(value, "availableModels"), parseModel);
  if (currentModelId === null || availableModels === null || availableModels.length === 0) {
    return null;
  }
  return { currentModelId, availableModels };
}

/** Reads what a `session/new`, `session/load` or `session/resume` answer says of the session. */
function parseSettings(answer: JsonValue | undefined): SessionSettings {
  const object = isObject(answer) ? answer : {};
  return {
    modes: parseModes(field(object, "modes")),
    configOptions: parseConfigOptions(field(object, "configOptions")),
    models: parseModels(field(object, "models")),
  };
}

function parseCommand(value: JsonValue): AgentCommand | null {
  if (!isObject(value)) return null;
  const name = text(value, "name");
  if (name === null) return null;
  const input = field(value, "input");
  return {
    name,
    description: text(value, "description") ?? "",
    hint: isObject(input) ? text(input, "hint") : null,
  };
}

function chunk(
  kind: "user_message_chunk" | "agent_message_chunk" | "agent_thought_chunk",
  update: JsonObject,
): SessionUpdate {
  return {
    kind,
    content: parseContentBlock(field(update, "content")),
    messageId: text(update, "messageId"),
  };
}

/**
 * Reads the `update` of a `session/update` notification.
 *
 * @returns The update, `unknown` for a kind RIM does not know or one missing what it needs.
 */
export function parseSessionUpdate(value: JsonValue | undefined): SessionUpdate {
  if (!isObject(value)) return { kind: "unknown" };
  const kind = field(value, "sessionUpdate");
  switch (kind) {
    case "user_message_chunk":
    case "agent_message_chunk":
    case "agent_thought_chunk":
      return chunk(kind, value);
    case "tool_call": {
      const patch = parseToolCallPatch(value);
      return patch ? { kind: "tool_call", toolCall: mergeToolCall(undefined, patch) } : UNKNOWN;
    }
    case "tool_call_update": {
      const patch = parseToolCallPatch(value);
      return patch ? { kind: "tool_call_update", patch } : UNKNOWN;
    }
    case "plan": {
      const entries = list(field(value, "entries"), parsePlanEntry);
      return entries ? { kind: "plan", entries } : UNKNOWN;
    }
    case "available_commands_update": {
      const commands = list(field(value, "availableCommands"), parseCommand);
      return commands ? { kind: "available_commands_update", commands } : UNKNOWN;
    }
    case "current_mode_update": {
      const currentModeId = text(value, "currentModeId");
      return currentModeId === null ? UNKNOWN : { kind: "current_mode_update", currentModeId };
    }
    case "config_option_update": {
      const configOptions = parseConfigOptions(field(value, "configOptions"));
      return configOptions ? { kind: "config_option_update", configOptions } : UNKNOWN;
    }
    case "session_info_update":
      return { kind: "session_info_update", title: text(value, "title") };
    case "usage_update": {
      const used = field(value, "used");
      const size = field(value, "size");
      if (!isTokenCount(used) || !isTokenCount(size)) return UNKNOWN;
      return {
        kind: "usage_update",
        used,
        size,
        cost: parseCost(field(value, "cost")),
        limits: parsePlanLimits(value),
      };
    }
    case "async_task_spawned": {
      const task = parseStartedTask(value);
      return task ? { kind: "background_started", task } : UNKNOWN;
    }
    case "async_task_progress": {
      const id = taskId(value);
      if (id === null) return UNKNOWN;
      const name = text(value, "name");
      const toolCallId = text(value, "toolCallId");
      const canStop = field(value, "canStop");
      const patch: TaskPatch = {
        ...(name ? { name } : {}),
        ...(toolCallId ? { toolCallId } : {}),
        ...(typeof canStop === "boolean" ? { canStop } : {}),
      };
      return { kind: "background_changed", id, patch };
    }
    case "async_task_state_update": {
      const id = taskId(value);
      const state = oneOf(field(value, "state"), TASK_ENDS);
      return id === null || state === null ? UNKNOWN : { kind: "background_ended", id, state };
    }
    default:
      return UNKNOWN;
  }
}

/** @returns The id of the background task an update is about, or `null` without one. */
function taskId(update: JsonObject): string | null {
  return text(update, "asyncTaskId") || null;
}

/** @returns The background task an update says has started, or `null` without an id. */
function parseStartedTask(update: JsonObject): StartedTask | null {
  const id = taskId(update);
  if (id === null) return null;
  return {
    id,
    name: text(update, "name") || text(update, "description") || "",
    taskType: text(update, "taskType") ?? "",
    canStop: field(update, "canStop") === true,
    toolCallId: text(update, "toolCallId") || null,
  };
}

/** @returns Whether `value` is a non-negative whole number of tokens. */
function isTokenCount(value: JsonValue | undefined): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/** @returns The cost the agent reported, or `null` when it is absent or malformed. */
function parseCost(value: JsonValue | undefined): SessionCost | null {
  if (!isObject(value)) return null;
  const amount = field(value, "amount");
  const currency = text(value, "currency");
  if (typeof amount !== "number" || !Number.isFinite(amount)) return null;
  return currency ? { amount, currency } : null;
}

const PLAN_LIMIT_WINDOWS: readonly PlanLimitWindow[] = ["five_hour", "seven_day"];

/** @returns One window's limit from `share`, `resetsAt` (seconds) and `status`, or `null`. */
function parsePlanLimit(
  share: JsonValue | undefined,
  resetsAt: JsonValue | undefined,
  status: JsonValue | undefined,
): PlanLimit | null {
  if (typeof share !== "number" || !Number.isFinite(share) || share < 0) return null;
  const reset =
    typeof resetsAt === "number" && Number.isFinite(resetsAt) && resetsAt > 0
      ? resetsAt * 1000
      : null;
  return { share, resetsAt: reset, reached: status === "rejected" };
}

/**
 * @returns The plan limits in the `_meta["_claude/rateLimit"]` of a usage update, or `null` when
 * it carries none or they are malformed.
 */
function parsePlanLimits(update: JsonObject): PlanLimits | null {
  const meta = field(update, "_meta");
  const info = isObject(meta) ? field(meta, "_claude/rateLimit") : undefined;
  if (!isObject(info)) return null;
  const limits: PlanLimits = {};
  const windows = field(info, "unifiedWindows");
  if (isObject(windows)) {
    for (const name of PLAN_LIMIT_WINDOWS) {
      const window = field(windows, name);
      if (!isObject(window)) continue;
      const limit = parsePlanLimit(
        field(window, "utilization"),
        field(window, "resetsAt"),
        field(window, "status"),
      );
      if (limit) limits[name] = limit;
    }
  }
  if (Object.keys(limits).length === 0) {
    const name = oneOf(field(info, "rateLimitType"), PLAN_LIMIT_WINDOWS);
    const limit = parsePlanLimit(
      field(info, "utilization"),
      field(info, "resetsAt"),
      field(info, "status"),
    );
    if (name && limit) limits[name] = limit;
  }
  return Object.keys(limits).length === 0 ? null : limits;
}

const UNKNOWN: SessionUpdate = { kind: "unknown" };

function parseOption(value: JsonValue): PermissionOption | null {
  if (!isObject(value)) return null;
  const optionId = text(value, "optionId");
  const name = text(value, "name");
  const kind = oneOf(field(value, "kind"), OPTION_KINDS);
  if (optionId === null || name === null || kind === null) return null;
  return { optionId, name, kind };
}

function parseEnv(value: JsonValue | undefined): Record<string, string> {
  const env: Record<string, string> = {};
  if (!isObject(value)) return env;
  for (const [key, item] of Object.entries(value)) {
    if (key !== "" && typeof item === "string") env[key] = item;
  }
  return env;
}

function parseVarNames(method: JsonObject): string[] {
  const names = list(field(method, "vars"), (item) =>
    isObject(item) ? text(item, "name") : typeof item === "string" ? item : null,
  );
  const single = text(method, "varName");
  return [...(names ?? []), ...(single !== null ? [single] : [])].filter((name) => name !== "");
}

function parseAuthMethod(value: JsonValue): AuthMethod | null {
  if (!isObject(value)) return null;
  const id = text(value, "id");
  const name = text(value, "name");
  if (id === null || name === null) return null;
  return {
    id,
    name,
    description: text(value, "description"),
    type: text(value, "type") ?? "agent",
    args: list(field(value, "args"), (item) => (typeof item === "string" ? item : null)) ?? [],
    env: parseEnv(field(value, "env")),
    vars: parseVarNames(value),
  };
}

function parseCapabilities(value: JsonValue | undefined): AgentCapabilities {
  const caps = isObject(value) ? value : {};
  const mcp = field(caps, "mcpCapabilities");
  const prompt = field(caps, "promptCapabilities");
  const sessionCaps = field(caps, "sessionCapabilities");
  const resume = isObject(sessionCaps) ? field(sessionCaps, "resume") : undefined;
  return {
    loadSession: field(caps, "loadSession") === true,
    resumeSession: isObject(resume),
    mcpCapabilities: { http: flag(mcp, "http"), sse: flag(mcp, "sse") },
    promptCapabilities: {
      image: flag(prompt, "image"),
      audio: flag(prompt, "audio"),
      embeddedContext: flag(prompt, "embeddedContext"),
    },
    raw: value ?? null,
  };
}

/** Whether the `_meta` of an `initialize` answer says the agent takes `_session/steering`. */
function parseSteering(meta: JsonValue | undefined): boolean {
  const steering = isObject(meta) ? field(meta, "steering") : undefined;
  return isObject(steering) && field(steering, "supported") === true;
}

/** Whether the `_meta` of an `initialize` answer lists the agent's background tasks. */
function parseBackgroundTasks(meta: JsonValue | undefined): boolean {
  const vendor = isObject(meta) ? field(meta, "jetbrains") : undefined;
  const air = isObject(vendor) ? field(vendor, "air") : undefined;
  const capabilities = isObject(air) ? field(air, "capabilities") : undefined;
  return Array.isArray(capabilities) && capabilities.includes(ASYNC_TASKS);
}

function parseAgentInfo(value: JsonValue | undefined): AgentHello["agentInfo"] {
  if (!isObject(value)) return null;
  const name = text(value, "name");
  if (name === null) return null;
  return { name, title: text(value, "title"), version: text(value, "version") };
}

function mcpServersParam(servers: AcpHttpMcpServer[]): JsonValue {
  return servers.map((server) => ({
    type: server.type,
    name: server.name,
    url: server.url,
    headers: server.headers.map((header) => ({ name: header.name, value: header.value })),
  }));
}

/** The capability of reporting background tasks, as both sides name it in `initialize`. */
const ASYNC_TASKS = "asyncTasks";

/** The `_meta` of a session request, when the setup has one. */
function metaParam(setup: SessionSetup): { _meta?: JsonValue } {
  return setup.meta === undefined ? {} : { _meta: setup.meta };
}

/** An ACP client over one connection. */
export class AcpClient {
  private hello: AgentHello | null = null;
  private readonly permissions = new Map<string, Set<AbortController>>();

  constructor(
    private readonly connection: AcpConnection,
    private readonly handlers: AcpClientHandlers,
  ) {
    connection.onNotification((method, params) => {
      if (method !== "session/update" || !isObject(params)) return;
      const sessionId = text(params, "sessionId");
      if (sessionId === null) return;
      handlers.onUpdate(sessionId, parseSessionUpdate(field(params, "update")));
    });
    connection.handle("session/request_permission", (params, signal) =>
      this.askPermission(params, signal),
    );
  }

  /** What the agent said in `initialize`, once it has. */
  get agent(): AgentHello | null {
    return this.hello;
  }

  /**
   * Introduces RIM to the agent and learns what it can do.
   *
   * @param background - Whether to ask the agent to report its background tasks.
   * @returns What the agent said. Rejects with a plain sentence when the agent speaks another
   *   protocol version, or with the connection's error.
   */
  async initialize({ background = false }: { background?: boolean } = {}): Promise<AgentHello> {
    const result = await this.connection.request(
      "initialize",
      {
        protocolVersion: ACP_PROTOCOL_VERSION,
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
          auth: { terminal: true },
          ...(background
            ? { _meta: { jetbrains: { air: { version: 1, capabilities: [ASYNC_TASKS] } } } }
            : {}),
        },
        clientInfo: { name: "rim", title: "RIM", version: CLIENT_VERSION },
      },
      { timeoutMs: SETUP_TIMEOUT_MS },
    );
    const answer = isObject(result) ? result : {};
    const version = field(answer, "protocolVersion");
    if (version !== ACP_PROTOCOL_VERSION) {
      throw new Error(
        typeof version === "number" && Number.isInteger(version)
          ? `This agent speaks version ${version} of the Agent Client Protocol, and RIM speaks only version ${ACP_PROTOCOL_VERSION}.`
          : "This agent did not say which version of the Agent Client Protocol it speaks.",
      );
    }
    this.hello = {
      protocolVersion: version,
      agentCapabilities: parseCapabilities(field(answer, "agentCapabilities")),
      steering: parseSteering(field(answer, "_meta")),
      backgroundTasks: parseBackgroundTasks(field(answer, "_meta")),
      agentInfo: parseAgentInfo(field(answer, "agentInfo")),
      authMethods: list(field(answer, "authMethods"), parseAuthMethod) ?? [],
    };
    return this.hello;
  }

  /**
   * Asks the agent to sign in with one of the ways it offered, which it does itself, often by
   * opening the browser. Never for a `terminal` method, which runs outside this connection.
   *
   * @param methodId - The method's id, as the agent sent it.
   */
  async authenticate(methodId: string): Promise<void> {
    const method = this.hello?.authMethods.find((item) => item.id === methodId);
    if (!method) throw new Error("This agent did not offer that way of signing in.");
    if (method.type === "terminal") throw new Error("That way of signing in runs in a terminal.");
    await this.connection.request(
      "authenticate",
      { methodId },
      { timeoutMs: AUTHENTICATE_TIMEOUT_MS },
    );
  }

  /**
   * Opens a session. The params carry the MCP servers' headers, so they are never logged.
   *
   * @returns The session's id, and its modes, config options and models.
   */
  async newSession(setup: SessionSetup): Promise<OpenedSession> {
    const result = await this.connection.request(
      "session/new",
      { cwd: setup.cwd, mcpServers: mcpServersParam(setup.mcpServers), ...metaParam(setup) },
      { timeoutMs: SETUP_TIMEOUT_MS },
    );
    const answer = isObject(result) ? result : {};
    const sessionId = text(answer, "sessionId");
    if (sessionId === null || sessionId === "") {
      throw new Error("The agent did not open a session.");
    }
    return { sessionId, ...parseSettings(answer) };
  }

  /**
   * Opens an earlier session again; the agent replays it as updates first. Only for an agent
   * that offers `loadSession`.
   *
   * @returns The session's modes, config options and models.
   */
  async loadSession(sessionId: string, setup: SessionSetup): Promise<SessionSettings> {
    if (!this.hello?.agentCapabilities.loadSession) {
      throw new Error("This agent can't open earlier sessions.");
    }
    const result = await this.connection.request(
      "session/load",
      {
        sessionId,
        cwd: setup.cwd,
        mcpServers: mcpServersParam(setup.mcpServers),
        ...metaParam(setup),
      },
      { timeoutMs: SETUP_TIMEOUT_MS },
    );
    return parseSettings(result);
  }

  /**
   * Continues an earlier session without replaying it. Only for an agent that offers it.
   *
   * @returns The session's modes, config options and models.
   */
  async resumeSession(sessionId: string, setup: SessionSetup): Promise<SessionSettings> {
    if (!this.hello?.agentCapabilities.resumeSession) {
      throw new Error("This agent can't continue earlier sessions.");
    }
    const result = await this.connection.request(
      "session/resume",
      {
        sessionId,
        cwd: setup.cwd,
        mcpServers: mcpServersParam(setup.mcpServers),
        ...metaParam(setup),
      },
      { timeoutMs: SETUP_TIMEOUT_MS },
    );
    return parseSettings(result);
  }

  /**
   * Sends a prompt and waits for the turn to end, however long it takes.
   *
   * @param blocks - What the person wrote.
   * @returns Why the turn ended.
   */
  async prompt(sessionId: string, blocks: ContentBlock[]): Promise<StopReason> {
    const result = await this.connection.request("session/prompt", {
      sessionId,
      prompt: blocks.map(promptBlock),
    });
    const reason = isObject(result) ? oneOf(field(result, "stopReason"), STOP_REASONS) : null;
    return reason ?? "end_turn";
  }

  /**
   * Sends a message into the session's running turn. Only for an agent that offers it. It has no
   * time limit, so a late answer never leads to the message being sent twice.
   *
   * @param blocks - What the person wrote.
   * @returns `not_sent` when no turn ran or the agent says it failed, else `sent`.
   */
  async steer(sessionId: string, blocks: ContentBlock[]): Promise<SteerOutcome> {
    const result = await this.connection.request("_session/steering", {
      sessionId,
      prompt: blocks.map(promptBlock),
      _meta: { steering: { idleBehavior: "promptRequired" } },
    });
    const outcome = isObject(result) ? text(result, "outcome") : null;
    if (outcome === "promptRequired" || outcome === "failed") return "not_sent";
    if (outcome !== "injected") {
      logger.warn("[RIM:agents] unexpected outcome of a message sent into a turn", outcome);
    }
    return "sent";
  }

  /**
   * Cancels the session's turn. Every permission request of the session still waiting is
   * answered `cancelled` first, as the protocol asks.
   */
  async cancel(sessionId: string): Promise<void> {
    for (const controller of this.permissions.get(sessionId) ?? []) controller.abort();
    await this.connection.notify("session/cancel", { sessionId });
  }

  /**
   * Stops one of the session's background tasks. Only for an agent that reports them.
   *
   * @param taskId - The task's id, as the agent sent it.
   * @returns Whether the agent says it stopped.
   */
  async stopBackgroundTask(sessionId: string, taskId: string): Promise<boolean> {
    const result = await this.connection.request(
      "_session/async_task/stop",
      { sessionId, asyncTaskId: taskId },
      { timeoutMs: STOP_TASK_TIMEOUT_MS },
    );
    return flag(result, "stopped");
  }

  /** Switches the session to another of its modes. */
  async setMode(sessionId: string, modeId: string): Promise<void> {
    await this.connection.request("session/set_mode", { sessionId, modeId });
  }

  /**
   * Sets one of the session's `select` config options.
   *
   * @param configId - The option's id.
   * @param value - One of the option's values.
   * @returns Every config option as the agent now has them, or `null` when its answer has none.
   */
  async setConfigOption(
    sessionId: string,
    configId: string,
    value: string,
  ): Promise<SessionConfigOption[] | null> {
    const result = await this.connection.request(
      "session/set_config_option",
      { sessionId, configId, value },
      { timeoutMs: SETUP_TIMEOUT_MS },
    );
    return parseConfigOptions(isObject(result) ? field(result, "configOptions") : undefined);
  }

  /** Switches the session to another model of the agent's older model list. */
  async setModel(sessionId: string, modelId: string): Promise<void> {
    await this.connection.request(
      "session/set_model",
      { sessionId, modelId },
      { timeoutMs: SETUP_TIMEOUT_MS },
    );
  }

  private async askPermission(
    params: JsonValue | undefined,
    signal: AbortSignal,
  ): Promise<JsonValue> {
    const request = isObject(params) ? params : {};
    const sessionId = text(request, "sessionId");
    const toolCall = parseToolCallPatch(field(request, "toolCall"));
    const options = list(field(request, "options"), parseOption) ?? [];
    if (sessionId === null || toolCall === null || options.length === 0) {
      return { outcome: { outcome: "cancelled" } };
    }
    const controller = new AbortController();
    const forward = () => controller.abort();
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", forward, { once: true });
    const waiting = this.permissions.get(sessionId) ?? new Set<AbortController>();
    waiting.add(controller);
    this.permissions.set(sessionId, waiting);
    try {
      const cancelled = new Promise<PermissionOutcome>((resolve) => {
        if (controller.signal.aborted) resolve({ outcome: "cancelled" });
        controller.signal.addEventListener("abort", () => resolve({ outcome: "cancelled" }), {
          once: true,
        });
      });
      const answer = await Promise.race([
        this.handlers
          .onPermission({ sessionId, toolCall, options, signal: controller.signal })
          .catch((): PermissionOutcome => ({ outcome: "cancelled" })),
        cancelled,
      ]);
      if (
        controller.signal.aborted ||
        answer.outcome !== "selected" ||
        !options.some((option) => option.optionId === answer.optionId)
      ) {
        return { outcome: { outcome: "cancelled" } };
      }
      return { outcome: { outcome: "selected", optionId: answer.optionId } };
    } finally {
      signal.removeEventListener("abort", forward);
      waiting.delete(controller);
      if (waiting.size === 0) this.permissions.delete(sessionId);
    }
  }
}

/** A content block as a prompt sends it. */
function promptBlock(block: ContentBlock): JsonValue {
  switch (block.type) {
    case "text":
      return { type: "text", text: block.text };
    case "resource_link":
      return {
        type: "resource_link",
        uri: block.uri,
        name: block.name,
        ...(block.title !== null ? { title: block.title } : {}),
        ...(block.mimeType !== null ? { mimeType: block.mimeType } : {}),
      };
    default:
      throw new Error("A prompt can only hold text and links.");
  }
}
