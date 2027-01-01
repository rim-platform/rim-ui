import { ExternalLink } from "lucide-react";

import { queryClient } from "../../../core/query/queryClient";
import type { DropdownMenuItem } from "../../../shared/ui/DropdownMenu";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { mainChatView } from "../../chat-view/mainChatView";
import { knownConversation } from "../../conversations/api/useConversation";
import { isInvited } from "../../conversations/utils";
import { chatWindowOf } from "./chatWindow";
import { openSmallWindow } from "./smallWindows";
import { canOpenWindows, OPEN_IN_NEW_WINDOW, SHOW_WINDOW } from "./windowWords";

/**
 * Whether a chat can have a window of its own: in the desktop app, once the person has accepted
 * an invitation to it.
 */
export function canOpenChatWindow(workspaceId: string, conversationId: string): boolean {
  if (!canOpenWindows()) return false;
  const conversation = knownConversation(queryClient, workspaceId, conversationId);
  return !conversation || !isInvited(conversation, useAuthStore.getState().session?.userId);
}

/**
 * Moves a chat into a small window of its own, or brings forward the window it is in. The panels
 * the main window has open beside the chat close.
 */
export function openChatWindow(workspaceId: string, conversationId: string): void {
  if (!canOpenChatWindow(workspaceId, conversationId)) return;
  if (!openSmallWindow({ kind: "chat", workspaceId, conversationId })) return;
  const main = mainChatView.getState();
  if (main.workspaceId !== workspaceId || main.conversationId !== conversationId) return;
  if (main.isThreadOpen) mainChatView.closeThread();
  mainChatView.setEditingMessageId(null);
  mainChatView.setMembersOpen(false);
}

/** The right-click items of a chat's row that open its window, none where it cannot have one. */
export function chatWindowItems(workspaceId: string, conversationId: string): DropdownMenuItem[] {
  if (!canOpenChatWindow(workspaceId, conversationId)) return [];
  return [
    {
      id: "chat-window",
      label: chatWindowOf(workspaceId, conversationId) === null ? OPEN_IN_NEW_WINDOW : SHOW_WINDOW,
      icon: <ExternalLink aria-hidden className="h-4 w-4" />,
      onSelect: () => openChatWindow(workspaceId, conversationId),
    },
  ];
}
