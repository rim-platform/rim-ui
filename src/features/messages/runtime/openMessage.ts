import { useShellStore } from "../../../shell/state/useShellStore";
import { viewOfChat } from "../../chat-view/chatView";
import { continueInMainWindow } from "../../windows/runtime/showMainWindow";
import { focusSmallWindow } from "../../windows/runtime/smallWindows";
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
 * the message's workspace and comes forward.
 */
export function openMessage(place: MessagePlace): void {
  const { workspaceId, conversationId, messageId, rootMessageId } = place;
  const view = viewOfChat(place);
  if (view.windowId !== null) {
    focusSmallWindow(view.windowId);
  } else {
    const workspaces = useWorkspaceStore.getState();
    if (workspaceId && workspaces.workspaceId !== workspaceId) {
      workspaces.setWorkspaceId(workspaceId);
    }
    view.showChat();
    useShellStore.getState().setSelectedConversationId(conversationId);
    continueInMainWindow();
  }
  if (rootMessageId) view.openThreadForMessage(rootMessageId);
  view.setHighlightedMessageId(messageId);
}
