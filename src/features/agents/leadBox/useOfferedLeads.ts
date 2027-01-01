import { useMemo } from "react";

import { untitledLead } from "../../projects/runtime/agentTeam";
import { useProjectsStore } from "../../projects/state/useProjectsStore";
import { useLiveTitles, useStatuses } from "../components/sessions/useSessionStatuses";
import {
  shownTitle,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../state/useAgentSessionsStore";
import { offeredLeads, type OfferedLead } from "./leadTeams";
import { useLeadOriginsStore } from "./useLeadOriginsStore";

/**
 * Every lead whose session is in memory, ended ones too, with its title and status kept current.
 * One whose project or team is gone is left out.
 */
export function useLeadsInMemory(): OfferedLead[] {
  const sessions = useRunningAgentSessionsStore((s) => s.sessions);
  const places = useRunningAgentSessionsStore((s) => s.teams);
  const projectIds = useRunningAgentSessionsStore((s) => s.projectIds);
  const recent = useAgentSessionsStore((s) => s.recent);
  const projects = useProjectsStore((s) => s.projects);
  const statuses = useStatuses(sessions);
  const unnamed = useMemo(
    () =>
      Object.keys(sessions).filter(
        (key) => places[key]?.role === "lead" && !recent.some((item) => item.key === key),
      ),
    [sessions, places, recent],
  );
  const liveTitles = useLiveTitles(sessions, unnamed);

  return useMemo(
    () =>
      Object.keys(sessions).flatMap((sessionKey): OfferedLead[] => {
        const place = places[sessionKey];
        const project = projects.find((item) => item.id === projectIds[sessionKey]);
        const team = project?.local.teams.teams.find((item) => item.id === place?.teamId);
        const status = statuses[sessionKey];
        if (place?.role !== "lead" || !project || !team || status === undefined) return [];
        const entry = recent.find((item) => item.key === sessionKey);
        const title = entry ? shownTitle(entry) : liveTitles[sessionKey];
        return [
          {
            sessionKey,
            title: title?.trim() || untitledLead(team.name),
            projectId: project.id,
            projectName: project.about.name,
            teamId: team.id,
            teamName: team.name,
            status,
          },
        ];
      }),
    [sessions, places, projectIds, projects, recent, statuses, liveTitles],
  );
}

/**
 * The leads a message box of the channel offers to write to, kept current.
 *
 * @returns The live leads of every project, those started from the channel first.
 */
export function useOfferedLeads(workspaceId: string, conversationId: string): OfferedLead[] {
  const leads = useLeadsInMemory();
  const origins = useLeadOriginsStore((s) => s.origins);
  return useMemo(
    () => offeredLeads(leads, origins, workspaceId, conversationId),
    [leads, origins, workspaceId, conversationId],
  );
}
