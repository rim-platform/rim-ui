import { useQueries } from "@tanstack/react-query";

import { queryKeys } from "../../../core/query/keys";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import {
  BROWSE_FILTER,
  fetchChannels,
  joinedChannelsQueryOptions,
} from "../../conversations/api/useChannels";
import type { FailedWorkspace } from "../../home/api/useHomeMentions";
import { useHomeWorkspaces } from "../../home/api/useHomeWorkspaces";
import { useMyServers } from "../../workspaces/api/useMyServers";
import { workspaceIdsOf } from "../state/projectPlaces";
import type { Project } from "../state/useProjectsStore";

/** What is known of the channels of one workspace. */
export interface WorkspaceChannels {
  /** The channels the person joined. */
  joined: ReadonlySet<string>;
  /** Each known channel's title, as it is shown. */
  titles: ReadonlyMap<string, string>;
  /** Whether every channel the person can see is in `titles`. */
  complete: boolean;
}

/** The channels of the workspaces some projects cover, with how to name each place. */
export interface ProjectChannels {
  /** By workspace id; a workspace the person is not in has no entry. */
  channels: Readonly<Record<string, WorkspaceChannels>>;
  /** The workspaces whose channels could not be loaded. */
  failed: FailedWorkspace[];
  isPending: boolean;
  /** A workspace's name as it is shown. */
  labelOf: (workspaceId: string) => string;
  /** A channel's title as it is shown, or `null` when it is not known. */
  titleOf: (workspaceId: string, channelId: string) => string | null;
}

/** What stands for a workspace the person is no longer in. */
export const WORKSPACE_GONE = "A workspace you can't see any more";

/** What stands for a channel the person can no longer see. */
export const CHANNEL_GONE = "A channel you can't see any more";

/**
 * The channels of every workspace `projects` cover: the joined ones, and all the person can see
 * where a project lists a channel they have not joined.
 */
export function useProjectChannels(projects: readonly Project[]): ProjectChannels {
  const { workspaces } = useHomeWorkspaces();
  const workspacesPending = useMyServers().data === undefined;
  const covered = new Set(projects.flatMap((project) => workspaceIdsOf(project.about.places)));
  const shown = workspaces.filter((workspace) => covered.has(workspace.id));
  const joined = useQueries({
    queries: shown.map((workspace) => joinedChannelsQueryOptions(workspace.id)),
  });
  const browsed = useQueries({
    queries: shown.map((workspace, index) => {
      const page = joined[index]?.data;
      const known = new Set(page?.items.map((channel) => channel.id));
      const listed = projects.flatMap(
        (project) => project.about.places[workspace.id]?.channelIds ?? [],
      );
      return {
        queryKey: queryKeys.channels(workspace.id),
        staleTime: 30_000,
        enabled: page !== undefined && listed.some((id) => !known.has(id)),
        queryFn: () => fetchChannels(workspace.id, BROWSE_FILTER),
      };
    }),
  });

  const channels: Record<string, WorkspaceChannels> = {};
  const failed: FailedWorkspace[] = [];
  shown.forEach((workspace, index) => {
    const mine = joined[index];
    const all = browsed[index];
    const items = [...(all.data?.items ?? []), ...(mine.data?.items ?? [])];
    channels[workspace.id] = {
      joined: new Set(mine.data?.items.map((channel) => channel.id)),
      titles: new Map(
        items.map((channel) => [channel.id, showInvisibleCharacters(channel.title ?? "channel")]),
      ),
      complete: all.data?.pageInfo.hasNext === false && mine.data?.pageInfo.hasNext === false,
    };
    if (mine.isError || all.isError) {
      failed.push({
        workspace,
        retry: () => {
          if (mine.isError) void mine.refetch();
          if (all.isError) void all.refetch();
        },
      });
    }
  });

  return {
    channels,
    failed,
    isPending: workspacesPending || joined.some((result) => result.isPending),
    labelOf: (workspaceId) => {
      const label = workspaces.find((workspace) => workspace.id === workspaceId)?.label;
      if (label !== undefined) return showInvisibleCharacters(label);
      return workspacesPending ? "…" : "a workspace you can't see any more";
    },
    titleOf: (workspaceId, channelId) => channels[workspaceId]?.titles.get(channelId) ?? null,
  };
}
