import { useQuery } from "@tanstack/react-query";
import { gql } from "graphql-request";
import { useEffect } from "react";

import { graphqlClient } from "../../../core/graphql/client";
import { queryKeys } from "../../../core/query/keys";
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
 * Fetches the open workspace's presence list and takes it as the truth for the people in it.
 *
 * @param workspaceId - The open workspace, or `null` for none.
 * @param directSpaceId - This account's direct space, whose events arrive whichever workspace is
 *   open, so the people it reported keep their status.
 */
export function useWorkspacePresence(workspaceId: string | null, directSpaceId: string | null) {
  const query = useQuery({
    queryKey: queryKeys.workspacePresence(workspaceId ?? undefined),
    enabled: Boolean(workspaceId),
    staleTime: 30_000,
    queryFn: async () => {
      const res = await graphqlClient.request<{
        workspacePresence: PresenceEntry[];
      }>(WORKSPACE_PRESENCE_QUERY, { workspaceId: workspaceId! });
      return res.workspacePresence;
    },
  });

  useEffect(() => {
    if (query.data && workspaceId) {
      usePresenceStore.getState().setFromList(
        workspaceId,
        query.data.map((e) => ({ userId: e.userId, status: e.status })),
        directSpaceId,
      );
    }
  }, [query.data, workspaceId, directSpaceId]);

  return query;
}
