import { useEffect } from "react";
import { queryClient } from "../../../core/query/queryClient";
import { eventBus } from "../../../core/events/eventBus";
import { BUS_EVENTS } from "../../../core/events/busEvents";
import type {
  UnreadIncrementEvent,
  UnreadMarkReadEvent,
  UnreadRewoundEvent,
} from "../../../core/events/busEvents";
import { useUnreadStore } from "./useUnreadStore";
import { focusedAppWindow } from "../../../shared/utils/appWindows";
import { viewOfChat } from "../../chat-view/chatView";
import { whenViewerKnown } from "../../workspaces/state/viewerId";

/**
 * Whether `conversationId` is where the person reads it now: on screen in the main window, or in
 * a window of its own that has focus. A conversation stays selected under Home, Unreads or
 * Settings, where nobody reads it.
 */
export function isConversationShown(conversationId: string): boolean {
  const view = viewOfChat({ conversationId });
  const { shown, conversationId: its } = view.getState();
  if (!shown || its !== conversationId) return false;
  return view.windowId === null || focusedAppWindow()?.id === view.windowId;
}

/**
 * Keeps automatic marking off a conversation just marked unread while it stays open. One that
 * is not open is read as usual when it next opens.
 */
export function holdIfOpen(conversationId: string): void {
  if (viewOfChat({ conversationId }).getState().conversationId === conversationId) {
    useUnreadStore.getState().setHeld(conversationId);
  }
}

/**
 * Registers event bus handlers for unread-related events.
 * Call once at app startup (e.g. in WorkspaceShell).
 */
export function useUnreadEventHandler() {
  useEffect(() => {
    const unsubIncrement = eventBus.on<UnreadIncrementEvent>(
      BUS_EVENTS.UNREAD_INCREMENT,
      (payload) => {
        // One whose author cannot be told from the viewer counts; the server's counts correct it.
        whenViewerKnown(payload.workspaceId, queryClient, (viewerId) => {
          const isOwnMessage = payload.authorId === viewerId;
          const isActiveConversation = isConversationShown(payload.conversationId);

          if (!isOwnMessage && !isActiveConversation) {
            useUnreadStore.getState().increment(payload.conversationId, payload.workspaceId);
          }
        });
      },
    );

    const unsubMarkRead = eventBus.on<UnreadMarkReadEvent>(
      BUS_EVENTS.UNREAD_MARK_READ,
      (payload) => {
        useUnreadStore.getState().markRead(payload.conversationId);
      },
    );

    const unsubRewound = eventBus.on<UnreadRewoundEvent>(BUS_EVENTS.UNREAD_REWOUND, (payload) => {
      holdIfOpen(payload.conversationId);
    });

    return () => {
      unsubIncrement();
      unsubMarkRead();
      unsubRewound();
    };
  }, []);
}
