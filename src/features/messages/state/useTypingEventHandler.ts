import { useEffect } from "react";
import { eventBus } from "../../../core/events/eventBus";
import { BUS_EVENTS } from "../../../core/events/busEvents";
import type { TypingStartedEvent, TypingStoppedEvent } from "../../../core/events/busEvents";
import { hostOf } from "../../relay/state/useRelayStore";
import { loadViewerId, viewerIdIn } from "../../workspaces/state/viewerId";
import { useTypingStore } from "./useTypingStore";

/**
 * Registers the event bus handlers for typing indicator starts and stops.
 * Call once at app startup (in LiveWorkspacesRuntime).
 */
export function useTypingEventHandler() {
  useEffect(() => {
    const offStarted = eventBus.on<TypingStartedEvent>(BUS_EVENTS.TYPING_STARTED, (payload) => {
      const viewerId = viewerIdIn(payload.workspaceId);
      if (viewerId === undefined && hostOf(payload.workspaceId)) {
        // Who types is not known yet; the next keystrokes show once it is.
        void loadViewerId(payload.workspaceId);
        return;
      }
      if (payload.userId !== viewerId) {
        useTypingStore
          .getState()
          .addTyping(payload.conversationId, payload.userId, payload.username);
      }
    });
    const offStopped = eventBus.on<TypingStoppedEvent>(BUS_EVENTS.TYPING_STOPPED, (payload) => {
      useTypingStore.getState().removeTyping(payload.conversationId, payload.userId);
    });

    return () => {
      offStarted();
      offStopped();
    };
  }, []);
}
