import { useMemo } from "react";

import { useStatuses } from "../../agents/components/sessions/useSessionStatuses";
import { useAgentProgramsStore } from "../../agents/state/useAgentProgramsStore";
import {
  isLiveStatus,
  shownTitle,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../../agents/state/useAgentSessionsStore";
import { useProjectsStore } from "../state/useProjectsStore";
import type { PastWorker } from "../state/useWorkerHistoryStore";
import { useEndedLeads } from "./useEndedWorkers";

/** An ended lead as the project's page lists it. */
export interface EndedLead {
  /** Its session key. */
  key: string;
  teamId: string;
  /** Its team's name, or `null` when the team is gone and no entry names it. */
  teamName: string | null;
  /** Its recent session's title when it has one, else the name in its past entry. */
  name: string;
  /** The agent program's name. */
  program: string;
  /** When it started, ISO 8601. */
  startedAt: string;
  /** Its past entry under {@link EndedLead.name}, or `null` for a lead without a folder. */
  entry: PastWorker | null;
  /** Whether it is still with the recent sessions, so its page can be opened. */
  openable: boolean;
  /** Whether it can be reopened. */
  reopenable: boolean;
}

/**
 * The project's ended leads, newest first: those with a folder of their own from the past entries,
 * and those that worked in the project's folder from the recent sessions.
 *
 * @returns The leads of every team, removed ones too.
 */
export function useEndedLeadRows(projectId: string): EndedLead[] {
  const entries = useEndedLeads(projectId);
  const recent = useAgentSessionsStore((s) => s.recent);
  const profiles = useAgentProgramsStore((s) => s.profiles);
  const teams = useProjectsStore(
    (s) => s.projects.find((item) => item.id === projectId)?.local.teams.teams,
  );
  const statuses = useStatuses(useRunningAgentSessionsStore((s) => s.sessions));

  return useMemo(() => {
    const programs = new Map(profiles.map((profile) => [profile.id, profile.name]));
    const kept = entries.map((entry): EndedLead => {
      const session = recent.find((item) => item.key === entry.id);
      const title = session ? shownTitle(session) : null;
      const name = title !== null && title.trim() !== "" ? title : entry.name;
      return {
        key: entry.id,
        teamId: entry.teamId,
        teamName: entry.teamName,
        name,
        program: entry.program,
        startedAt: entry.startedAt,
        entry: { ...entry, name },
        openable: session !== undefined,
        reopenable:
          session?.canReopen === true && programs.has(session.profileId) && entry.cleaned === null,
      };
    });
    const folderless = recent.flatMap((session): EndedLead[] => {
      const { key, team } = session;
      if (session.projectId !== projectId || team?.role !== "lead" || team.folder !== null) {
        return [];
      }
      if (statuses[key] !== undefined && isLiveStatus(statuses[key])) return [];
      const teamName = teams?.find((item) => item.id === team.teamId)?.name ?? null;
      const title = shownTitle(session);
      return [
        {
          key,
          teamId: team.teamId,
          teamName,
          name:
            title !== null && title.trim() !== ""
              ? title
              : teamName !== null
                ? `${teamName} lead`
                : "Lead",
          program: programs.get(session.profileId) ?? session.agentName,
          startedAt: session.startedAt,
          entry: null,
          openable: true,
          reopenable: session.canReopen && programs.has(session.profileId),
        },
      ];
    });
    return [...kept, ...folderless].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }, [entries, recent, profiles, teams, statuses, projectId]);
}
