import { useProjectsStore } from "../../../projects/state/useProjectsStore";
import {
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../../state/useAgentSessionsStore";

/** The project a session belongs to, with its name. */
export interface SessionProject {
  id: string;
  name: string;
}

/**
 * The project of the session with `key`, or `null` when it has none or the project was deleted.
 */
export function useSessionProject(key: string): SessionProject | null {
  const id = useRunningAgentSessionsStore((s) => s.projectIds[key] ?? null);
  const recentId = useAgentSessionsStore(
    (s) => s.recent.find((item) => item.key === key)?.projectId ?? null,
  );
  const projectId = id ?? recentId;
  const name = useProjectsStore(
    (s) => s.projects.find((item) => item.id === projectId)?.about.name ?? null,
  );
  return projectId !== null && name !== null ? { id: projectId, name } : null;
}
