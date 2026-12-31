/** Which agent teams a message box offers, and what a `/lead` line typed there says. */

import { placeCovers } from "../../projects/state/projectPlaces";
import type { Project } from "../../projects/state/useProjectsStore";
import { cannotAskAbout, NOT_FOR_ENCRYPTED, type AskableConversation } from "../runtime/askContext";

/** An agent team a new lead can be started in from a message box. */
export interface OfferedTeam {
  projectId: string;
  projectName: string;
  teamId: string;
  teamName: string;
}

/** What a `/lead` line says: the text after the command, and the teams it can mean. */
export interface LeadLine {
  /** What follows `/lead`, trimmed. */
  query: string;
  /** The teams it can mean, each with the task written after its name. */
  matches: { team: OfferedTeam; task: string }[];
}

/** Why no lead starts from a message box in a browser. */
export const LEADS_DESKTOP_ONLY = "Leads start in the desktop app.";

/** Why no lead starts from a direct message or a group. */
export const NO_LEADS_IN_DIRECT = "Leads can't start from direct messages or groups.";

/** Why no lead starts from an encrypted conversation. */
export const NO_LEADS_IN_ENCRYPTED = "Leads can't start from encrypted conversations.";

/** What `/lead` says when no project has an agent team. */
export const NO_LEAD_TEAMS = "You have no agent teams yet. Add one in a project's settings.";

const LEAD_LINE = /^\/lead(?:\s+([\s\S]*))?$/iu;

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
  const named = teams.filter(
    ({ teamName }) =>
      startsWith(query, teamName) && /^(?:\s|$)/u.test(query.slice(teamName.length)),
  );
  if (named.length > 0) {
    const longest = Math.max(...named.map(({ teamName }) => teamName.length));
    const matches = named
      .filter(({ teamName }) => teamName.length === longest)
      .map((team) => ({ team, task: query.slice(longest).trim() }));
    return { query, matches };
  }
  const matches = teams
    .filter(({ teamName }) => startsWith(teamName, query))
    .map((team) => ({ team, task: "" }));
  return { query, matches };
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
