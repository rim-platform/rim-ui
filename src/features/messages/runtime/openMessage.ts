import { useShellStore } from "../../../shell/state/useShellStore";
import { viewOfChat } from "../../chat-view/chatView";
import { mainChatView } from "../../chat-view/mainChatView";
import { goToChosenChat } from "../../windows/runtime/chatWindow";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";

/** A message to open, in the workspace open now when it names none. */
export interface MessagePlace {
  workspaceId?: string | null;
  conversationId: string;
  messageId: string;
  /** The root message of the thread it is a reply in. */
  rootMessageId?: string | null;
}

/**
 * Opens a message's conversation with the message highlighted there, or in its thread for a
 * reply: in the small window that shows the conversation, else in the main window, which opens
 * the message's workspace and comes forward. Chosen in the main window, a conversation in a
 * window of its own is selected there too.
 */
export function openMessage(place: MessagePlace): void {
  const { conversationId, messageId, rootMessageId } = place;
  const workspaces = useWorkspaceStore.getState();
  const workspaceId = place.workspaceId ?? workspaces.workspaceId;
  if (!goToChosenChat(workspaceId, conversationId)) {
    if (workspaceId && workspaces.workspaceId !== workspaceId) {
      workspaces.setWorkspaceId(workspaceId);
    }
    mainChatView.showChat();
    useShellStore.getState().setSelectedConversationId(conversationId);
  }
  const view = viewOfChat({ workspaceId, conversationId });
  if (rootMessageId) view.openThreadForMessage(rootMessageId);
  view.setHighlightedMessageId(messageId);
}
