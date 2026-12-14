import { useQueries } from "@tanstack/react-query";

import { queryKeys } from "../../../core/query/keys";
import { fetchUnreadCounts } from "../../conversations/api/useUnreadCounts";
import { useUnreadStore } from "../../conversations/state/useUnreadStore";
import { useHomeMentions, type FailedWorkspace } from "../../home/api/useHomeMentions";
import { useHomeWorkspaces } from "../../home/api/useHomeWorkspaces";
import { projectNews, type ProjectNews } from "../state/projectNews";
import { workspaceIdsOf } from "../state/projectPlaces";
import type { Project } from "../state/useProjectsStore";
import { useProjectChannels, type ProjectChannels } from "./useProjectChannels";

const COUNTS_POLL_MS = 60_000;

/** What is unread in a project's places, and what of it could not be loaded. */
export interface LoadedProjectNews extends ProjectNews {
  /** The project's workspaces that could not be read. */
  failed: FailedWorkspace[];
  isPending: boolean;
}

/** Several projects' news, with the names of their places. */
export interface ProjectsNews {
  newsOf: (project: Project) => LoadedProjectNews;
  places: ProjectChannels;
}

/** `failures` with one entry per workspace, whose retry runs all of its retries. */
function byWorkspace(failures: readonly FailedWorkspace[]): FailedWorkspace[] {
  const merged = new Map<string, FailedWorkspace>();
  for (const { workspace, retry } of failures) {
    const earlier = merged.get(workspace.id);
    merged.set(workspace.id, {
      workspace,
      retry: () => {
        earlier?.retry();
        retry();
      },
    });
  }
  return [...merged.values()];
}

/**
 * What is unread in each of `projects`, from one read of the mentions and the unread counts.
 * Reading it marks nothing read. The shell keeps the counts of this server's workspaces current;
 * those of workspaces on other servers are read here every minute.
 */
export function useProjectsNews(projects: readonly Project[]): ProjectsNews {
  const { workspaces } = useHomeWorkspaces();
  const home = useHomeMentions();
  const places = useProjectChannels(projects);
  const counts = useUnreadStore((s) => s.counts);
  const spaceOf = useUnreadStore((s) => s.spaceOf);
  const covered = new Set(projects.flatMap((project) => workspaceIdsOf(project.about.places)));
  const shown = workspaces.filter((workspace) => covered.has(workspace.id));
  const countResults = useQueries({
    queries: shown.map((workspace) => ({
      queryKey: queryKeys.unreadCounts(workspace.id),
      staleTime: COUNTS_POLL_MS,
      refetchInterval: workspace.local ? (false as const) : COUNTS_POLL_MS,
      queryFn: () => fetchUnreadCounts(workspace.id),
    })),
  });
  const failedCounts = shown.flatMap((workspace, index) => {
    const result = countResults[index];
    return result.isError ? [{ workspace, retry: () => void result.refetch() }] : [];
  });
  const failed = byWorkspace([...home.failed, ...places.failed, ...failedCounts]);
  const isPending =
    home.isPending || places.isPending || countResults.some((result) => result.isPending);

  return {
    places,
    newsOf: (project) => {
      const ids = new Set(workspaceIdsOf(project.about.places));
      return {
        ...projectNews(project, home.items, counts, spaceOf, (id) => places.channels[id]?.joined),
        failed: failed.filter(({ workspace }) => ids.has(workspace.id)),
        isPending,
      };
    },
  };
}

/** What is unread in `project`, with the names of its places. */
export function useProjectNews(project: Project): LoadedProjectNews & { places: ProjectChannels } {
  const { newsOf, places } = useProjectsNews([project]);
  return { ...newsOf(project), places };
}
