import { CLAUDE_CODE_PRESET } from "../../agents/acp/agentSession";
import type { AgentProgramProfile } from "../../agents/state/useAgentProgramsStore";
import type { RecordEntry } from "../../agents/state/useAgentRecordStore";
import type { ConnectedAgent } from "../../agents/state/useConnectedAgentsStore";
import type { Project } from "./useProjectsStore";

/** One identity of a project, as its settings list it. */
export interface ProjectAgentRow {
  profileId: string;
  agentId: string;
  /** What the person calls the program, or the identity's own name when the program is gone. */
  name: string;
  /** When it was last handed messages, ISO 8601, or `null`. */
  lastReadAt: string | null;
}

/** A warning about what agents of a project can read besides the project's identities. */
export type ReadWarning =
  | { kind: "claude_own"; names: string[] }
  | { kind: "claude_unreadable" }
  | { kind: "own_settings" };

/** What the warning says when Claude Code has its own connections to RIM. */
export function claudeOwnSentence(names: readonly string[]): string {
  return `Claude Code also has its own connection to RIM (${names.join(", ")}). RIM turns it off in this project's sessions, but an agent that runs commands on your computer could still use it.`;
}

/** What the warning says when Claude Code's settings could not be read. */
export const CLAUDE_UNREADABLE =
  "RIM couldn't read Claude Code's settings, so it can't tell whether Claude Code has its own connection to RIM.";

/** What the warning says when agents connected by their own settings are there. */
export const OWN_SETTINGS =
  "Agents connected to RIM by their own settings can read what you allowed there, in every session.";

/** The sentence of a warning. */
export function warningSentence(warning: ReadWarning): string {
  switch (warning.kind) {
    case "claude_own":
      return claudeOwnSentence(warning.names);
    case "claude_unreadable":
      return CLAUDE_UNREADABLE;
    case "own_settings":
      return OWN_SETTINGS;
  }
}

/**
 * When the agent was last handed messages.
 *
 * @returns The time of its newest such entry, ISO 8601, or `null`.
 */
export function lastReadAt(entries: readonly RecordEntry[], agentId: string): string | null {
  let last: string | null = null;
  for (const entry of entries) {
    if (entry.agentId !== agentId || entry.refused || entry.messageIds.length === 0) continue;
    if (last === null || Date.parse(entry.at) > Date.parse(last)) last = entry.at;
  }
  return last;
}

/**
 * The project's identities whose connected agent is there, in the order the project keeps them.
 */
export function projectAgentRows(
  project: Project,
  profiles: readonly AgentProgramProfile[],
  agents: readonly ConnectedAgent[],
  entries: readonly RecordEntry[],
): ProjectAgentRow[] {
  const rows: ProjectAgentRow[] = [];
  for (const [profileId, identity] of Object.entries(project.local.identities)) {
    const agent = agents.find(
      (item) => item.id === identity.agentId && item.projectId === project.id,
    );
    if (!agent) continue;
    const profile = profiles.find((item) => item.id === profileId);
    rows.push({
      profileId,
      agentId: agent.id,
      name: profile?.name ?? agent.name,
      lastReadAt: lastReadAt(entries, agent.id),
    });
  }
  return rows;
}

/**
 * Whether a connected agent is there that is neither a program's own nor a project's identity:
 * one a program connected with its own settings.
 */
export function hasOwnSettingsAgent(
  agents: readonly ConnectedAgent[],
  profiles: readonly AgentProgramProfile[],
): boolean {
  const programs = new Set(profiles.map((profile) => profile.agentId));
  return agents.some((agent) => typeof agent.projectId !== "string" && !programs.has(agent.id));
}

/**
 * The warnings a project's settings show for its identities: for a Claude Code program, what its
 * last project session found of Claude Code's own connections to RIM; for other programs, any
 * agent connected by its own settings.
 */
export function projectReadWarnings(
  project: Project,
  rows: readonly ProjectAgentRow[],
  profiles: readonly AgentProgramProfile[],
  agents: readonly ConnectedAgent[],
): ReadWarning[] {
  const warnings: ReadWarning[] = [];
  let others = false;
  for (const row of rows) {
    const profile = profiles.find((item) => item.id === row.profileId);
    if (profile?.presetId !== CLAUDE_CODE_PRESET) {
      others = true;
      continue;
    }
    const found = project.local.ownRimConnections[row.profileId];
    if (!found) continue;
    if (found.names.length > 0) warnings.push({ kind: "claude_own", names: found.names });
    else if (!found.readable) warnings.push({ kind: "claude_unreadable" });
  }
  if (others && hasOwnSettingsAgent(agents, profiles)) warnings.push({ kind: "own_settings" });
  return warnings;
}
