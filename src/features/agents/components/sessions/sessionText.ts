/** The sentences, labels and small helpers of the agent session screens. */

import { useShellStore } from "../../../../shell/state/useShellStore";
import type { ToolKind } from "../../acp/acpClient";
import type { JsonValue } from "../../acp/acpConnection";
import type { AgentSessionStatus } from "../../acp/agentSession";
import { showInvisibleCharacters } from "../../runtime/invisibleCharacters";
import { focusSessionWindow } from "../../runtime/sessionWindow";
import type { ConnectedAgent } from "../../state/useConnectedAgentsStore";

/** What the sessions say about where they run. */
export function sandboxSentence(folder: string): string {
  return `RIM doesn't sandbox this agent. It runs as you in ${folder}, with its own tools and permission settings.`;
}

/** What the start dialog says of a lead, whose folder RIM makes. */
export const LEAD_SANDBOX =
  "RIM doesn't sandbox this agent. It runs as you, with its own tools and permission settings.";

/** How many agents already run in a project, said before one more starts there. */
export function runningInProjectSentence(count: number): string {
  return `${count === 1 ? "1 agent already runs" : `${count} agents already run`} in this project.`;
}

/** The classes of a field's label in the start dialog. */
export const LABEL_CLASS =
  "mb-1 block text-xs font-medium uppercase tracking-wider text-rim-text-faint";

/** The label of each session status. */
export const STATUS_LABELS: Record<AgentSessionStatus, string> = {
  starting: "Starting",
  ready: "Ready",
  working: "Working",
  waiting: "Needs you",
  ended: "Ended",
  failed: "Failed",
};

/** What a session's work in the background is called. */
export const BACKGROUND_TITLE = "Running in the background";

/**
 * How long something has run: "42 s", "1 min 42 s", without seconds from ten minutes on ("12 min")
 * and with hours from sixty ("1 h 5 min").
 *
 * @param ms - The time in milliseconds; a negative one counts as none.
 */
export function formatRunningTime(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) return `${seconds} s`;
  if (minutes < 10) return `${minutes} min ${seconds % 60} s`;
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** The last part of a folder's path. */
export function folderName(path: string): string {
  const parts = path.split(/[\\/]+/u).filter((part) => part !== "");
  return parts[parts.length - 1] ?? path;
}

/** The title shown for a session without one yet. */
export const UNTITLED_SESSION = "New session";

/** What the list says with no agent added. */
export const ADD_PROGRAM_FIRST = "Add an agent program in Settings > Agents first";

/**
 * Why no session can start while no agent program is added.
 *
 * @param agents - The agents added so far, which the person then runs themselves.
 */
export function noProgramText(agents: readonly Pick<ConnectedAgent, "name">[]): string {
  if (agents.length === 0) return ADD_PROGRAM_FIRST;
  const yours =
    agents.length === 1
      ? `You run ${showInvisibleCharacters(agents[0].name)} yourself, so ask it where you use it.`
      : "You run your agents yourself, so ask them where you use them.";
  return `${yours} To start sessions here, add an agent in Settings > Agents and choose “RIM starts it”.`;
}

/** Opens one session's page, and brings its own window forward when it has one. */
export function openAgentSession(key: string): void {
  useShellStore.getState().setMainSurface({ kind: "agent-session", key });
  focusSessionWindow(key);
}

/** Opens Settings > Agents. */
export function openAgentsSettings(): void {
  useShellStore.getState().setMainSurface({ kind: "settings", tab: "agents" });
}

/** What the banner says when agents may not connect to RIM. */
export function bridgeOffSentence(agentName: string): string {
  return `RIM's tools are off. Turn on Let agents on this computer connect in Settings > Agents to let ${agentName} read and post in RIM.`;
}

/** What the banner says when the agent can't reach RIM's tools. */
export function agentCannotSentence(agentName: string): string {
  return `${agentName} can't use RIM's tools.`;
}

/**
 * What the session chooser of "Ask agent…" says of a session without RIM's tools.
 *
 * @param state - Why RIM's tools are not in the session.
 */
export function cannotReadRimSentence(
  agentName: string,
  state: "bridge_off" | "agent_cannot" | "no_identity",
): string {
  const reason =
    state === "bridge_off"
      ? "RIM's tools are off in Settings > Agents."
      : state === "agent_cannot"
        ? "it can't use RIM's tools."
        : NO_IDENTITY_REASON;
  return `${agentName} can't read RIM in this session: ${reason}`;
}

/** Why a project session has no RIM tools: its project was deleted. */
export const NO_IDENTITY_REASON = "the project it belongs to was deleted.";

/** What the session says when the program for it was removed. */
export const PROFILE_GONE =
  "The agent program for this session was removed from Settings > Agents.";

/** The most diff lines shown before "Show all". */
export const DIFF_LINE_LIMIT = 400;

/** The most characters of a tool call's input shown. */
export const RAW_INPUT_LIMIT = 2000;

/** What each kind of tool call is called. */
export const KIND_LABELS: Record<ToolKind, string> = {
  read: "Read",
  edit: "Edit",
  delete: "Delete",
  move: "Move",
  search: "Search",
  execute: "Run",
  think: "Think",
  fetch: "Fetch",
  switch_mode: "Switch mode",
  other: "Other",
};

/** A tool call's input as compact JSON, cut at {@link RAW_INPUT_LIMIT} characters. */
export function rawInputPreview(value: JsonValue | undefined): string | null {
  if (value === undefined) return null;
  let text: string;
  try {
    text = JSON.stringify(value) ?? "";
  } catch {
    return null;
  }
  return text.length > RAW_INPUT_LIMIT ? `${text.slice(0, RAW_INPUT_LIMIT)}…` : text;
}

/** What the dialog says of a folder that is not a full path. */
export const FOLDER_NEEDED = "Write the folder's full path.";

/** The classes of a text field in a lead's forms. */
export const FIELD_CLASS =
  "rounded-lg border border-rim-line bg-rim-void text-sm text-rim-text outline-none transition placeholder:text-rim-text-faint focus:border-rim-accent/40";
