import { useAccountVault } from "../../../core/accountVault/accountVault";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { useServerMembers, type ServerMember } from "./useServerMembers";

/**
 * The viewer's own entry in the workspace's member list, `undefined` until it is known. A
 * workspace on another server knows the viewer under an id of its own, so the entry is matched by
 * key identity as well as by the signed-in user id.
 */
export function useMyMembership(workspaceId?: string): ServerMember | undefined {
  const userId = useAuthStore((s) => s.session?.userId);
  const principalId = useAccountVault().account?.principalId;
  const { data: members } = useServerMembers(workspaceId);
  return members?.find(
    (member) =>
      (userId !== undefined && member.userId === userId) ||
      (principalId !== undefined && member.principalId === principalId),
  );
}
