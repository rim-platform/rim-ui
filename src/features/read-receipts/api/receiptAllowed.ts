import { DmRequestStatus } from "../../../core/graphql/generated/schema-types";
import { queryKeys } from "../../../core/query/keys";
import { queryClient } from "../../../core/query/queryClient";
import { fetchDmRequests } from "../../relay/api/relayApi";
import { blockedPrincipalsQuery } from "../../relay/api/useBlockedPrincipals";
import { hostOf } from "../../relay/state/useRelayStore";
import { fetchServerMembers } from "../../workspaces/api/useServerMembers";

/** How old the request and blocked lists may be when a receipt is about to go out. */
const FRESH_MS = 10_000;

async function hasRequest(status: DmRequestStatus, conversationId: string): Promise<boolean> {
  const requests = await queryClient.fetchQuery({
    queryKey: queryKeys.dmRequests(status),
    queryFn: () => fetchDmRequests(status),
    staleTime: FRESH_MS,
  });
  return requests.some((request) => request.conversationId === conversationId);
}

async function peerIsBlocked(workspaceId: string, peerUserId: string): Promise<boolean> {
  const members = await queryClient.fetchQuery({
    queryKey: queryKeys.serverMembers(workspaceId),
    queryFn: () => fetchServerMembers(workspaceId),
    staleTime: 60_000,
  });
  const principalId = members.find((member) => member.userId === peerUserId)?.principalId;
  // Someone who cannot be looked up in the blocked list counts as blocked.
  if (!principalId) return true;
  const blocked = await queryClient.fetchQuery({ ...blockedPrincipalsQuery, staleTime: FRESH_MS });
  return blocked.some((entry) => entry.principalId === principalId);
}

/**
 * Whether the person's requests and blocks let a receipt go to the other member of a direct
 * conversation. This server checks both for a conversation it hosts. Another host knows neither,
 * so for its conversations there must be no undecided or ignored request, and the other member
 * must be known and not blocked.
 *
 * @returns `false` also when any of it cannot be read.
 */
export async function receiptAllowed(
  workspaceId: string,
  conversationId: string,
  peerUserId: string | undefined,
): Promise<boolean> {
  if (!hostOf(workspaceId)) return true;
  if (!peerUserId) return false;
  try {
    const held = await Promise.all([
      hasRequest(DmRequestStatus.PENDING, conversationId),
      hasRequest(DmRequestStatus.IGNORED, conversationId),
      peerIsBlocked(workspaceId, peerUserId),
    ]);
    return !held.includes(true);
  } catch {
    return false;
  }
}
