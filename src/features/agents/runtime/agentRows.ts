/** The rows of Settings › Agents: each agent once, whether RIM starts it or not. */

import type { Project } from "../../projects/state/useProjectsStore";
import type { AgentProgramProfile } from "../state/useAgentProgramsStore";
import type { RecordEntry } from "../state/useAgentRecordStore";
import type { ConnectedAgent } from "../state/useConnectedAgentsStore";

/** A project an agent program reads for, through the identity RIM made for it there. */
export interface AgentRowProject {
  projectId: string;
  projectName: string;
  /** The id of the project identity's connected agent. */
  agentId: string;
}

/** One agent in the list: its connected agent, the program RIM starts for it, or both. */
export interface AgentRow {
  /** The connected agent, or `null` for a program whose agent is missing. */
  agent: ConnectedAgent | null;
  /** The program RIM starts for the agent, or `null` for one started outside RIM. */
  profile: AgentProgramProfile | null;
  startedBy: "rim" | "outside";
  /** The later of its newest record entry and when the bridge last saw it, ISO 8601, or `null`. */
  lastUsedAt: string | null;
  /** Whether a session RIM started of its program is running now. */
  sessionRunning: boolean;
  /** The projects its program reads for, in the order of the projects. */
  projects: AgentRowProject[];
}

/** What the rows are made from. */
export interface AgentRowsInput {
  agents: readonly ConnectedAgent[];
  profiles: readonly AgentProgramProfile[];
  projects: readonly Project[];
  recordEntries: readonly RecordEntry[];
  /** The ids of the profiles that have a running session. */
  liveSessionProfileIds: ReadonlySet<string>;
}

/** The later of two ISO 8601 times, either of which may be missing or unreadable. */
function later(a: string | null, b: string | null): string | null {
  const at = a === null ? Number.NaN : Date.parse(a);
  const bt = b === null ? Number.NaN : Date.parse(b);
  if (Number.isNaN(at)) return Number.isNaN(bt) ? null : b;
  if (Number.isNaN(bt)) return a;
  return bt > at ? b : a;
}

/** The time of each agent's newest record entry, by agent id. */
function newestEntries(entries: readonly RecordEntry[]): Map<string, string> {
  const newest = new Map<string, string>();
  for (const entry of entries) {
    const next = later(newest.get(entry.agentId) ?? null, entry.at);
    if (next !== null) newest.set(entry.agentId, next);
  }
  return newest;
}

/** The name a row is sorted by. */
function rowName(row: AgentRow): string {
  return row.agent?.name ?? row.profile?.name ?? "";
}

/**
 * Orders rows: a running session first, then the most recently used, then the never used, and
 * by name within each.
 */
function compareRows(a: AgentRow, b: AgentRow): number {
  if (a.sessionRunning !== b.sessionRunning) return a.sessionRunning ? -1 : 1;
  const at = a.lastUsedAt === null ? null : Date.parse(a.lastUsedAt);
  const bt = b.lastUsedAt === null ? null : Date.parse(b.lastUsedAt);
  if (at !== bt) {
    if (at === null) return 1;
    if (bt === null) return -1;
    return bt - at;
  }
  return rowName(a).localeCompare(rowName(b));
}

/**
 * Joins the connected agents, the programs RIM starts and the project identities into one row
 * per agent. An agent of its own (no project) is joined to the profile made for it; a profile
 * whose agent is missing still gets a row; a project identity goes under its profile's row.
 *
 * @param input - The agents, profiles, projects, record and running sessions to join.
 * @returns The rows, sorted for the list.
 */
export function agentRows(input: AgentRowsInput): AgentRow[] {
  const { agents, profiles, projects, recordEntries, liveSessionProfileIds } = input;
  const newest = newestEntries(recordEntries);

  const projectsOf = (profile: AgentProgramProfile): AgentRowProject[] =>
    projects.flatMap((project) => {
      const identity = project.local.identities[profile.id];
      if (!identity) return [];
      const known = agents.some(
        (agent) => agent.id === identity.agentId && agent.projectId === project.id,
      );
      return known
        ? [{ projectId: project.id, projectName: project.about.name, agentId: identity.agentId }]
        : [];
    });

  const row = (agent: ConnectedAgent | null, profile: AgentProgramProfile | null): AgentRow => ({
    agent,
    profile,
    startedBy: profile ? "rim" : "outside",
    lastUsedAt: agent ? later(newest.get(agent.id) ?? null, agent.lastSeenAt ?? null) : null,
    sessionRunning: profile !== null && liveSessionProfileIds.has(profile.id),
    projects: profile ? projectsOf(profile) : [],
  });

  const own = agents.filter((agent) => typeof agent.projectId !== "string");
  const rows = own.map((agent) =>
    row(agent, profiles.find((profile) => profile.agentId === agent.id) ?? null),
  );
  for (const profile of profiles) {
    if (!own.some((agent) => agent.id === profile.agentId)) rows.push(row(null, profile));
  }
  return rows.sort(compareRows);
}
