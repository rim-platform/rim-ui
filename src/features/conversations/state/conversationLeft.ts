import type { QueryClient } from "@tanstack/react-query";

import { queryKeys } from "../../../core/query/keys";
import type { MessagesPage } from "../../messages/api/useMessages";
import { isDirectSpace } from "../../relay/state/useRelayStore";
import { useUnreadStore } from "./useUnreadStore";

/**
 * Keeps the newest message of a workspace's conversation as the one seen last and clears its
 * unread count locally. A conversation its host still counts as unread stays so: there the read
 * marker is the line, and only reading to the end or marking it read moves it.
 */
export function markLeftRead(qc: QueryClient, workspaceId: string, conversationId: string): void {
  const unread = useUnreadStore.getState();
  const space = unread.spaceOf[conversationId] ?? workspaceId;
  if (unread.countSources[space] === "markers" && (unread.counts[conversationId] ?? 0) > 0) {
    unread.clearWatermark(conversationId);
    return;
  }

  const cached = qc.getQueryData<{ pages: MessagesPage[] }>(
    queryKeys.messages(workspaceId, conversationId),
  );
  // The first page holds the newest messages, and its last item is the newest of them.
  const newest = cached?.pages?.[0]?.items;
  const lastItem = newest?.[newest.length - 1];
  if (lastItem?.sentAt) unread.setWatermark(conversationId, lastItem.sentAt);
  unread.markRead(conversationId);
}

/**
 * What leaving a conversation does, for one whose own window closes or shows another: it ends the
 * hold on its automatic marking, and marks a workspace's conversation as {@link markLeftRead}.
 */
export function leaveConversationView(
  qc: QueryClient,
  workspaceId: string,
  conversationId: string,
): void {
  useUnreadStore.getState().clearHeld(conversationId);
  if (!isDirectSpace(workspaceId)) markLeftRead(qc, workspaceId, conversationId);
}
