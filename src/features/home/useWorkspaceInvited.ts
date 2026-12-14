import { useWorkspaceInvites } from "../settings/api/useWorkspaceInvites";
import { usePublicJoinLink } from "../workspaces/api/publicJoinLink";
import { useServerMembers } from "../workspaces/api/useServerMembers";

/**
 * Whether `workspaceId`, a workspace the person owns, has had anyone invited: an invite sent, an
 * enabled join link, or a second member.
 *
 * @param workspaceId - The workspace, or `null` when the person owns none.
 * @param owner - Whether the person owns it; the signals are only read for an owner.
 */
export function useWorkspaceInvited(workspaceId: string | null, owner: boolean): boolean {
  return useInviteSignals(workspaceId, owner).invited;
}

/** The invite signals of an owned workspace and whether they are still loading. */
export function useInviteSignals(workspaceId: string | null, owner: boolean) {
  const invites = useWorkspaceInvites(workspaceId, owner);
  const link = usePublicJoinLink(workspaceId, owner);
  const members = useServerMembers(workspaceId ?? undefined);
  const invited =
    owner &&
    ((invites.data?.pages ?? []).some((page) => page.items.length > 0) ||
      link.data?.enabled === true ||
      (members.data?.length ?? 0) > 1);
  return { invited, pending: owner && (invites.isPending || members.isPending) };
}
