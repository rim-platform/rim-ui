/**
 * Which agent teams and running leads a message box offers, and what a `/lead` line or a line that
 * starts with `@` and one of their names says.
 */

import { placeCovers } from "../../projects/state/projectPlaces";
import type { Project } from "../../projects/state/useProjectsStore";
import type { AgentSessionStatus } from "../acp/agentSession";
import { cannotAskAbout, NOT_FOR_ENCRYPTED, type AskableConversation } from "../runtime/askContext";
import { NOTIFYING_WORDS } from "../runtime/posting";
import { isLiveStatus } from "../state/useAgentSessionsStore";
import type { LeadOrigin } from "./useLeadOriginsStore";

/** An agent team a new lead can be started in from a message box. */
export interface OfferedTeam {
  projectId: string;
  projectName: string;
  teamId: string;
  teamName: string;
}

/** A lead whose session is in memory, as a message box names it. */
export interface OfferedLead {
  sessionKey: string;
  /** Its session's title, else that it is its team's lead. */
  title: string;
  projectId: string;
  projectName: string;
  teamId: string;
  teamName: string;
  status: AgentSessionStatus;
}

/** What a `/lead` line says: the text after the command, and the teams it can mean. */
export interface LeadLine {
  /** What follows `/lead`, trimmed. */
  query: string;
  /** The teams it can mean, each with the task written after its name. */
  matches: { team: OfferedTeam; task: string }[];
}

/** What a line that starts with `@` says of agent teams and running leads. */
export interface AtLine {
  /** What follows the `@`. */
  query: string;
  /** Whether the line starts with a whole name, and not only with the start of some. */
  complete: boolean;
  /** That whole name as it is typed, or `null` without one. */
  name: string | null;
  /** The teams it can mean, each with the task written after its name. */
  teams: { team: OfferedTeam; task: string }[];
  /** The running leads it can mean, each with what is written for it after its title. */
  leads: { lead: OfferedLead; task: string }[];
}

/** A team or a running lead the `@` list offers, with what is written for it so far. */
export type AtRow =
  | { kind: "lead"; lead: OfferedLead; task: string }
  | { kind: "team"; team: OfferedTeam; task: string };

/** The most teams and running leads the `@` list shows under the people. */
export const MAX_AT_ROWS = 3;

/** Why no lead starts from a message box in a browser. */
export const LEADS_DESKTOP_ONLY = "Leads start in the desktop app.";

/** Why no lead starts from a direct message or a group. */
export const NO_LEADS_IN_DIRECT = "Leads can't start from direct messages or groups.";

/** Why no lead starts from an encrypted conversation. */
export const NO_LEADS_IN_ENCRYPTED = "Leads can't start from encrypted conversations.";

/** What `/lead` says when no project has an agent team. */
export const NO_LEAD_TEAMS = "You have no agent teams yet. Add one in a project's settings.";

const LEAD_LINE = /^\/lead(?:\s+([\s\S]*))?$/iu;

/** What ends a name after `/lead`. */
const LEAD_NAME_END = /^(?:\s|$)/u;

/** What ends a name after `@`. */
const AT_NAME_END = /^(?:[\s,.:;!?]|$)/u;

/** The punctuation between a name after `@` and the task. */
const AFTER_AT_NAME = /^[,.:;!?]+/u;

/**
 * The teams of every project whose agent teams are on: first those of the projects that hold the
 * channel, then the others, each by the project's name, with a project's teams in the person's
 * order.
 */
export function offeredTeams(
  projects: readonly Project[],
  workspaceId: string,
  conversationId: string,
): OfferedTeam[] {
  return projects
    .filter((project) => project.local.teams.on)
    .map((project) => ({
      project,
      holds: placeCovers(project.about.places, workspaceId, conversationId),
    }))
    .sort(
      (a, b) =>
        Number(b.holds) - Number(a.holds) ||
        a.project.about.name.localeCompare(b.project.about.name),
    )
    .flatMap(({ project }) =>
      project.local.teams.teams.map((team) => ({
        projectId: project.id,
        projectName: project.about.name,
        teamId: team.id,
        teamName: team.name,
      })),
    );
}

/** Whether `text` starts with `start`, in any case. */
function startsWith(text: string, start: string): boolean {
  return text.slice(0, start.length).toLowerCase() === start.toLowerCase();
}

/**
 * How long the longest of `names` is that `text` starts with, in any case, and that ends there.
 *
 * @param end - What may follow a whole name.
 * @returns Its length, or 0 when `text` starts with none.
 */
function longestName(text: string, names: readonly string[], end: RegExp): number {
  return names
    .filter((name) => startsWith(text, name) && end.test(text.slice(name.length)))
    .reduce((longest, name) => Math.max(longest, name.length), 0);
}

/** Whether `name` is the whole name of `length` characters that `text` starts with. */
function isNamed(text: string, length: number, name: string): boolean {
  return name.length === length && startsWith(text, name);
}

/**
 * Reads a `/lead` line. A team's whole name after the command, in any case, picks that team and
 * leaves the rest as the task; the longest such name wins, and several projects can have a team of
 * it. Else the text is the start of the names to pick from.
 *
 * @param text - What the message box holds.
 * @param teams - The teams offered there.
 * @returns What it says, or `null` when the text is no `/lead` line.
 */
export function readLeadLine(text: string, teams: readonly OfferedTeam[]): LeadLine | null {
  const line = LEAD_LINE.exec(text);
  if (!line) return null;
  const query = (line[1] ?? "").trim();
  const length = longestName(
    query,
    teams.map(({ teamName }) => teamName),
    LEAD_NAME_END,
  );
  if (length > 0) {
    const task = query.slice(length).trim();
    const matches = teams
      .filter(({ teamName }) => isNamed(query, length, teamName))
      .map((team) => ({ team, task }));
    return { query, matches };
  }
  const matches = teams
    .filter(({ teamName }) => startsWith(teamName, query))
    .map((team) => ({ team, task: "" }));
  return { query, matches };
}

/** Whether writing `name` after an `@` notifies everyone in the channel. */
function notifies(name: string): boolean {
  return NOTIFYING_WORDS.includes(name.toLowerCase());
}

/**
 * Reads a line that starts with `@`. The whole name of a team or the whole title of a running lead,
 * in any case, picks every one of exactly that name, the longest such name winning, and leaves the
 * rest as the task. Else the line is the start of the names to pick from. A name that notifies
 * everyone in a channel picks nothing and is never offered.
 *
 * @param text - What the message box holds.
 * @param teams - The teams offered there.
 * @param leads - The running leads offered there.
 * @returns What it says, or `null` when the text does not start with `@`.
 */
export function readAtLine(
  text: string,
  teams: readonly OfferedTeam[],
  leads: readonly OfferedLead[],
): AtLine | null {
  if (!text.startsWith("@")) return null;
  const query = text.slice(1);
  const namedTeams = teams.filter(({ teamName }) => !notifies(teamName));
  const namedLeads = leads.filter(({ title }) => !notifies(title));
  const names = [...namedTeams.map((team) => team.teamName), ...namedLeads.map((l) => l.title)];
  const length = longestName(query, names, AT_NAME_END);
  const complete = length > 0;
  const task = complete ? query.slice(length).replace(AFTER_AT_NAME, "").trim() : "";
  const meant = (name: string): boolean =>
    complete ? isNamed(query, length, name) : !notifies(query) && startsWith(name, query);
  return {
    query,
    complete,
    name: complete ? query.slice(0, length) : null,
    teams: namedTeams.filter((team) => meant(team.teamName)).map((team) => ({ team, task })),
    leads: namedLeads.filter((lead) => meant(lead.title)).map((lead) => ({ lead, task })),
  };
}

/**
 * The teams and running leads the `@` list shows: those the name at the start of the text can mean
 * while the caret is in that name, the leads first, at most {@link MAX_AT_ROWS}.
 *
 * @param text - What the message box holds.
 * @param caret - Where the caret is in it.
 * @returns Each with the text after the name as its task; none once the name has ended.
 */
export function atRows(
  text: string,
  caret: number,
  teams: readonly OfferedTeam[],
  leads: readonly OfferedLead[],
): AtRow[] {
  const typed = readAtLine(text.slice(0, caret), teams, leads);
  if (!typed || (typed.name !== null && typed.query !== typed.name)) return [];
  const whole = readAtLine(text, teams, leads);
  const rest = text.slice(caret).trim();
  const named = whole?.complete ? whole : null;
  return [
    ...typed.leads.map(({ lead }): AtRow => {
      const match = named?.leads.find((item) => item.lead === lead);
      return { kind: "lead", lead, task: match?.task ?? rest };
    }),
    ...typed.teams.map(({ team }): AtRow => {
      const match = named?.teams.find((item) => item.team === team);
      return { kind: "team", team, task: match?.task ?? rest };
    }),
  ].slice(0, MAX_AT_ROWS);
}

/**
 * The leads a message box offers to write to: those whose session is live, first the ones started
 * from its channel or a thread of it, then the others, each by title.
 *
 * @param leads - Every lead in memory.
 * @param origins - Where the leads started from a message box were started, by session key.
 */
export function offeredLeads(
  leads: readonly OfferedLead[],
  origins: Readonly<Record<string, LeadOrigin>>,
  workspaceId: string,
  conversationId: string,
): OfferedLead[] {
  const fromHere = ({ sessionKey }: OfferedLead): number => {
    const origin = origins[sessionKey];
    return origin?.workspaceId === workspaceId && origin.conversationId === conversationId ? 1 : 0;
  };
  return leads
    .filter(({ status }) => isLiveStatus(status))
    .sort((a, b) => fromHere(b) - fromHere(a) || a.title.localeCompare(b.title));
}

/**
 * Why no lead can start from a message box.
 *
 * @param desktop - Whether this is the desktop app.
 * @param conversation - The conversation the box writes to, when it is known.
 * @param inDirectSpace - Whether its workspace is a direct space.
 * @param hasTeams - Whether any team is offered.
 * @returns The sentence that says why, or `null` when one can.
 */
export function leadBoxRefusal({
  desktop,
  conversation,
  inDirectSpace,
  hasTeams,
}: {
  desktop: boolean;
  conversation: AskableConversation | null | undefined;
  inDirectSpace: boolean;
  hasTeams: boolean;
}): string | null {
  if (!desktop) return LEADS_DESKTOP_ONLY;
  if (!conversation) return NO_LEADS_IN_DIRECT;
  const refusal = cannotAskAbout(conversation, inDirectSpace);
  if (refusal !== null) {
    return refusal === NOT_FOR_ENCRYPTED ? NO_LEADS_IN_ENCRYPTED : NO_LEADS_IN_DIRECT;
  }
  return hasTeams ? null : NO_LEAD_TEAMS;
}
