import { useQuery } from "@tanstack/react-query";
import { gql } from "graphql-request";
import { useEffect } from "react";

import { graphqlClient } from "../../../core/graphql/client";
import { queryKeys } from "../../../core/query/keys";
import { localDirectSpaceId } from "../../relay/runtime/useDirectSpaceRuntime";
import { liveWorkspaces } from "../../workspaces/state/liveWorkspaces";
import { usePresenceStore, type PresenceStatus } from "../state/usePresenceStore";

const WORKSPACE_PRESENCE_QUERY = gql`
  query WorkspacePresence($workspaceId: ID!) {
    workspacePresence(workspaceId: $workspaceId) {
      userId
      status
      lastSeenAt
    }
  }
`;

interface PresenceEntry {
  userId: string;
  status: PresenceStatus;
  lastSeenAt: string;
}

/**
 * Fetches a live workspace's presence list and takes it as the truth for the people in it. The
 * people another live workspace or the direct space reported, whose events arrive too, keep their
 * status.
 */
export function useWorkspacePresence(workspaceId: string) {
  const query = useQuery({
    queryKey: queryKeys.workspacePresence(workspaceId),
    staleTime: 30_000,
    queryFn: async () => {
      const res = await graphqlClient.request<{
        workspacePresence: PresenceEntry[];
      }>(WORKSPACE_PRESENCE_QUERY, { workspaceId });
      return res.workspacePresence;
    },
  });

  useEffect(() => {
    if (!query.data) return;
    // Read here and not a reason to run again: a list applied twice would undo newer events.
    const directSpaceId = localDirectSpaceId();
    usePresenceStore.getState().setFromList(
      workspaceId,
      query.data.map((e) => ({ userId: e.userId, status: e.status })),
      directSpaceId ? [...liveWorkspaces(), directSpaceId] : liveWorkspaces(),
    );
  }, [query.data, workspaceId]);

  return query;
}
