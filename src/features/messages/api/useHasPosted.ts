import { useQuery } from "@tanstack/react-query";

import { queryKeys } from "../../../core/query/keys";
import { fetchMessageSearchPage } from "./useSearchMessages";

/**
 * Whether `authorId` has a message in the workspace that the viewer can read, encrypted ones
 * aside. Asked once and kept, so the answer does not change when the person posts afterwards.
 *
 * @param workspaceId - The workspace searched.
 * @param authorId - The person's user id on the workspace's own server.
 * @param enabled - Whether to ask at all.
 * @returns `undefined` until the server answers.
 */
export function useHasPosted(
  workspaceId: string,
  authorId: string,
  enabled: boolean,
): boolean | undefined {
  const { data } = useQuery({
    queryKey: queryKeys.hasPosted(workspaceId, authorId),
    enabled,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const page = await fetchMessageSearchPage(workspaceId, `from:${authorId}`, 1, signal);
      return page.items.length > 0;
    },
  });
  return data;
}
