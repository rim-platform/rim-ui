/**
 * The viewer's own user id in a space. This server knows the viewer under the signed-in user
 * id; another server knows them under an id of its own, which is the entry of that space's
 * member list with the viewer's key identity. It stays `undefined` until that list is read:
 * whether something is the viewer's own is then not known, and nothing falls back to the
 * signed-in id.
 */

import { useMemo } from "react";
import { useQueries, type QueryClient } from "@tanstack/react-query";

import { queryClient } from "../../../core/query/queryClient";
import { queryKeys } from "../../../core/query/keys";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { useRelayStore, type RelayAccount } from "../../relay/state/useRelayStore";
import {
  fetchServerMembers,
  serverMembersQuery,
  useServerMembers,
  type ServerMember,
} from "../api/useServerMembers";

type SpaceId = string | null | undefined;
type ListedMember = Pick<ServerMember, "userId" | "principalId">;

/** How long a member list that does not name the viewer is trusted before it is read again. */
const MISSING_VIEWER_STALE_MS = 5_000;

/** Ids found so far, by account and space: a list being read again does not take one back. */
const found = new Map<string, string>();

useAuthStore.subscribe((state, previous) => {
  if (state.session?.userId !== previous.session?.userId) found.clear();
});

/** Whether `member` is the person signed in as `userId` with the key identity `principalId`. */
export function isOwnEntry(
  member: ListedMember,
  own: { userId?: string; principalId?: string },
): boolean {
  return (
    (own.userId !== undefined && member.userId === own.userId) ||
    (own.principalId !== undefined && member.principalId === own.principalId)
  );
}

/** The viewer's id in the space `spaceId` of another server, by its member list. */
function remoteViewerId(
  spaceId: string,
  members: readonly ListedMember[] | undefined,
  account: RelayAccount | null,
  sessionUserId: string,
): string | undefined {
  // The relay of an account that signed out says nothing about the one signed in.
  if (!account || account.userId !== sessionUserId) return undefined;
  const key = JSON.stringify([account.endpoint, account.principalId, spaceId]);
  const own = members?.find((m) => isOwnEntry(m, { principalId: account.principalId }))?.userId;
  if (own) found.set(key, own);
  return own ?? found.get(key);
}

/**
 * The viewer's user id in the space, outside React: the signed-in user id for a space of this
 * server or no space, and for a space of another server the id it gave the viewer, `undefined`
 * until its member list is cached. Components use {@link useViewerId}.
 */
export function viewerIdIn(spaceId: SpaceId, qc: QueryClient = queryClient): string | undefined {
  const sessionUserId = useAuthStore.getState().session?.userId;
  const { spaces, account } = useRelayStore.getState();
  if (!sessionUserId || !spaceId || !spaces[spaceId]) return sessionUserId;
  const members = qc.getQueryData<ServerMember[]>(queryKeys.serverMembers(spaceId));
  return remoteViewerId(spaceId, members, account, sessionUserId);
}

/** Whether the space is on another server, kept current as the spaces load. */
export function useIsRemoteSpace(spaceId: SpaceId): boolean {
  return useRelayStore((s) => Boolean(spaceId && s.spaces[spaceId]));
}

/**
 * The viewer's user id in the space, as {@link viewerIdIn}, and whether it is still being
 * looked up. For a space of another server it loads the member list and follows it.
 */
export function useViewerIdentity(spaceId: SpaceId): {
  viewerId: string | undefined;
  isLoading: boolean;
} {
  const sessionUserId = useAuthStore((s) => s.session?.userId);
  const remote = useIsRemoteSpace(spaceId);
  const account = useRelayStore((s) => s.account);
  const { data: members, isLoading } = useServerMembers(remote && spaceId ? spaceId : undefined);
  if (!sessionUserId || !spaceId || !remote) return { viewerId: sessionUserId, isLoading: false };
  const viewerId = remoteViewerId(spaceId, members, account, sessionUserId);
  return { viewerId, isLoading: viewerId === undefined && isLoading };
}

/** The viewer's user id in the space: {@link useViewerIdentity} for the id alone. */
export function useViewerId(spaceId: SpaceId): string | undefined {
  return useViewerIdentity(spaceId).viewerId;
}

/** The member lists of `useQueries`, kept the same array while none changed. */
function listsOf(results: { data?: ServerMember[] }[]): (ServerMember[] | undefined)[] {
  return results.map((r) => r.data);
}

/**
 * {@link useViewerId} for a list over several spaces: a function from a space's id to the
 * viewer's user id there. It changes when one of those ids may have.
 */
export function useViewerIds(
  spaceIds: readonly string[],
): (spaceId: SpaceId) => string | undefined {
  const sessionUserId = useAuthStore((s) => s.session?.userId);
  const spaces = useRelayStore((s) => s.spaces);
  const account = useRelayStore((s) => s.account);
  const remote = [...new Set(spaceIds)].filter((id) => spaces[id]).sort();
  const remoteKey = JSON.stringify(remote);
  const lists = useQueries({
    queries: remote.map((id) => serverMembersQuery(id)),
    combine: listsOf,
  });
  return useMemo(() => {
    const ids = JSON.parse(remoteKey) as string[];
    const members = new Map(ids.map((id, index) => [id, lists[index]]));
    return (spaceId) => {
      if (!sessionUserId || !spaceId || !spaces[spaceId]) return sessionUserId;
      return remoteViewerId(spaceId, members.get(spaceId), account, sessionUserId);
    };
  }, [sessionUserId, spaces, account, remoteKey, lists]);
}

/**
 * {@link viewerIdIn}, after reading the member list of a space of another server when the id is
 * not known yet. `undefined` when the list cannot be read or does not name the viewer.
 */
export async function loadViewerId(
  spaceId: SpaceId,
  qc: QueryClient = queryClient,
): Promise<string | undefined> {
  const known = viewerIdIn(spaceId, qc);
  if (known || !spaceId || !useRelayStore.getState().spaces[spaceId]) return known;
  await qc
    .fetchQuery({
      queryKey: queryKeys.serverMembers(spaceId),
      queryFn: () => fetchServerMembers(spaceId),
      staleTime: MISSING_VIEWER_STALE_MS,
      networkMode: "offlineFirst",
    })
    .catch(() => undefined);
  return viewerIdIn(spaceId, qc);
}

/**
 * Hands `handle` the viewer's user id in the space an event came from: at once when it is known,
 * as it always is for a space of this server, else once the space's member list was read, with
 * `undefined` if that did not tell. Nothing is called when the account changed meanwhile.
 */
export function whenViewerKnown(
  spaceId: SpaceId,
  qc: QueryClient,
  handle: (viewerId: string | undefined) => void,
): void {
  const account = useAuthStore.getState().session?.userId;
  const known = viewerIdIn(spaceId, qc);
  if (known || !account) {
    handle(known ?? qc.getQueryData<{ id: string }>(queryKeys.me)?.id);
    return;
  }
  void loadViewerId(spaceId, qc).then((viewerId) => {
    if (useAuthStore.getState().session?.userId === account) handle(viewerId);
  });
}
