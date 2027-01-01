import { createContext, useContext, useSyncExternalStore } from "react";

import type { ChatView, ChatViewState } from "./chatView";
import { mainChatView } from "./mainChatView";

/** The view the components inside are drawn in: the main window's unless one is given. */
export const ChatViewContext = createContext<ChatView>(mainChatView);

/** The view this component is drawn in, the same object for as long as the component is there. */
export function useChatViewApi(): ChatView {
  return useContext(ChatViewContext);
}

/**
 * Reads the view this component is drawn in, rendering again when what it read changes.
 *
 * @param selector - Picks from the view's state; it returns a part of it, not a new object.
 */
export function useChatView<T>(selector: (state: ChatViewState) => T): T {
  const view = useChatViewApi();
  return useSyncExternalStore(view.subscribe, () => selector(view.getState()));
}
