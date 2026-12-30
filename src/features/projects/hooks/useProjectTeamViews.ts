import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { useAgentProgramsStore } from "../../agents/state/useAgentProgramsStore";
import {
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../../agents/state/useAgentSessionsStore";
import {
  leadStartsVersion,
  onLeadStartsChange,
  projectTeamViews,
  type TeamView,
} from "../runtime/agentTeam";
import { useProjectsStore } from "../state/useProjectsStore";

/**
 * The project's teams as its page shows them, kept current as sessions start, change and stop,
 * as recent sessions and pending lead starts change, and as the project's teams change.
 *
 * @returns One view per team, in the person's order.
 */
export function useProjectTeamViews(projectId: string): TeamView[] {
  const sessions = useRunningAgentSessionsStore((s) => s.sessions);
  const teams = useRunningAgentSessionsStore((s) => s.teams);
  const projectIds = useRunningAgentSessionsStore((s) => s.projectIds);
  const recent = useAgentSessionsStore((s) => s.recent);
  const project = useProjectsStore((s) => s.projects.find((item) => item.id === projectId));
  const profiles = useAgentProgramsStore((s) => s.profiles);
  const leadStarts = useSyncExternalStore(onLeadStartsChange, leadStartsVersion);
  const [changes, setChanges] = useState(0);

  // Each change of a member's session, such as its status or context use, shows at once.
  useEffect(() => {
    const unsubscribes = Object.entries(sessions)
      .filter(([key]) => teams[key] !== undefined && projectIds[key] === projectId)
      .map(([, session]) => session.subscribe(() => setChanges((count) => count + 1)));
    return () => {
      for (const unsubscribe of unsubscribes) unsubscribe();
    };
  }, [sessions, teams, projectIds, projectId]);

  return useMemo(
    () => projectTeamViews(projectId),
    // Every value read here changes what the views hold.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projectId, sessions, teams, projectIds, recent, project, profiles, leadStarts, changes],
  );
}
