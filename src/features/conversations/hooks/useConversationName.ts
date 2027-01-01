import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { notificationConversationLabel } from "../../notifications/labels";
import { useMemberLookup } from "../../workspaces/hooks/useMemberLookup";
import { useConversation } from "../api/useConversation";

/**
 * What a conversation is called outside its own page: `#name` for a channel, the other person of
 * a DM, a group's title or its members; `null` while it is not known.
 */
export function useConversationName(
  workspaceId: string | null,
  conversationId: string | null,
): string | null {
  const currentUserId = useAuthStore((s) => s.session?.userId);
  const memberLookup = useMemberLookup(workspaceId ?? undefined);
  const { data: conversation } = useConversation(workspaceId, conversationId);
  if (!conversation) return null;
  return showInvisibleCharacters(
    notificationConversationLabel(
      conversation,
      (id) => memberLookup.resolve(id).displayName,
      currentUserId,
    ),
  );
}
