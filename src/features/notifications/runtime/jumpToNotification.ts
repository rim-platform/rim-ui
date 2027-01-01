import type { QueryClient } from "@tanstack/react-query";
import { gql } from "graphql-request";

import { graphqlClient } from "../../../core/graphql/client";
import { logger } from "../../../core/logger";
import { useShellStore } from "../../../shell/state/useShellStore";
import { viewOfChat } from "../../chat-view/chatView";
import { focusChatWindow, goToChosenChat } from "../../windows/runtime/chatWindow";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";

const THREAD_ROOT = gql`
  query NotificationThreadRoot($serverId: ID!, $conversationId: ID!, $threadId: ID!) {
    thread(serverId: $serverId, conversationId: $conversationId, threadId: $threadId) {
      id
      rootMessageId
    }
  }
`;

interface JumpTarget {
  serverId: string;
  conversationId: string;
  messageId: string;
  /** Set for a thread reply: the thread opens on its root and the reply is highlighted. */
  threadId: string | null;
}

async function threadRootMessageId(
  qc: QueryClient,
  { serverId, conversationId, threadId }: JumpTarget & { threadId: string },
): Promise<string | null> {
  try {
    const thread = await qc.fetchQuery({
      queryKey: ["notificationThreadRoot", serverId, conversationId, threadId],
      staleTime: Infinity,
      queryFn: async () => {
        const res = await graphqlClient.request<{
          thread: { id: string; rootMessageId: string | null };
        }>(THREAD_ROOT, { serverId, conversationId, threadId });
        return res.thread;
      },
    });
    return thread.rootMessageId;
  } catch (err) {
    logger.warn("[RIM:notifications] Could not resolve the thread root:", err);
    return null;
  }
}

/** Selects the conversation in the main window, whose workspace is opened first. */
function selectInMainWindow({ serverId, conversationId }: JumpTarget): void {
  const workspaces = useWorkspaceStore.getState();
  if (workspaces.workspaceId !== serverId) workspaces.setWorkspaceId(serverId);
  const shell = useShellStore.getState();
  shell.setMainSurface({ kind: "conversation" });
  shell.setSelectedConversationId(conversationId);
}

/**
 * Opens the notification's message the way a search result does: select the conversation and
 * highlight the message, opening the thread first for a thread reply. Another workspace than the
 * open one is opened first. A conversation in a window of its own shows the message there.
 *
 * @param clickedOutside - Whether it was the system's notification that was clicked, which leaves
 *   the main window as it is when the conversation has its own.
 */
export async function jumpToNotification(
  qc: QueryClient,
  target: JumpTarget,
  clickedOutside = false,
): Promise<void> {
  const { serverId, conversationId } = target;
  const inItsWindow = clickedOutside
    ? focusChatWindow(serverId, conversationId)
    : goToChosenChat(serverId, conversationId);
  if (!inItsWindow) selectInMainWindow(target);
  const view = () => viewOfChat({ workspaceId: serverId, conversationId });

  if (target.threadId) {
    const rootMessageId = await threadRootMessageId(qc, { ...target, threadId: target.threadId });
    // The viewer may have moved on while the root was loading.
    if (view().getState().conversationId !== conversationId) return;
    if (rootMessageId) view().openThreadForMessage(rootMessageId);
  }
  view().setHighlightedMessageId(target.messageId);
}
