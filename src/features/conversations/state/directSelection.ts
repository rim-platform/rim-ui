import { useShellStore, type SelectConversationOptions } from "../../../shell/state/useShellStore";
import type { ChatView } from "../../chat-view/chatView";
import { mainChatView } from "../../chat-view/mainChatView";
import { goToChosenChat, showInChatWindow } from "../../windows/runtime/chatWindow";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";

/**
 * Opens `conversationId` of the direct space `spaceId`, which the person chose, switching to that
 * space first. One in a window of its own comes forward there, which is all when it was chosen in
 * a small window.
 */
export function selectDirectConversation(
  spaceId: string,
  conversationId: string,
  options?: SelectConversationOptions,
) {
  if (goToChosenChat(spaceId, conversationId)) return;
  selectInMainWindow(spaceId, conversationId, options);
}

/**
 * Shows `conversationId` of the direct space `spaceId` where `view` shows another, as the one that
 * continues it or that it continues: in the same small window, and in the main window when that
 * names the one the small window leaves.
 */
export function showDirectInPlace(view: ChatView, spaceId: string, conversationId: string): void {
  if (view.windowId === null) {
    selectDirectConversation(spaceId, conversationId);
    return;
  }
  const left = view.getState();
  const main = mainChatView.getState();
  showInChatWindow(view.windowId, spaceId, conversationId);
  if (main.workspaceId === left.workspaceId && main.conversationId === left.conversationId) {
    selectInMainWindow(spaceId, conversationId);
  }
}

function selectInMainWindow(
  spaceId: string,
  conversationId: string,
  options?: SelectConversationOptions,
): void {
  if (useWorkspaceStore.getState().workspaceId !== spaceId) {
    useWorkspaceStore.getState().setWorkspaceId(spaceId);
  }
  useShellStore.getState().setSelectedConversationId(conversationId, options);
}
