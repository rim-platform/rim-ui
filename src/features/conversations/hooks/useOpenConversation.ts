import { useCallback } from "react";

import { useShellStore } from "../../../shell/state/useShellStore";
import { viewOfChat } from "../../chat-view/chatView";
import { goToChosenChat } from "../../windows/runtime/chatWindow";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";

/**
 * Opens a conversation the person chose: selects it and brings the conversation surface forward
 * in compose mode. Given the conversation's `workspaceId`, it switches to that workspace first
 * when another is open. One in a window of its own comes forward there, which is all when it was
 * chosen in a small window.
 */
export function showConversation(conversationId: string, workspaceId?: string): void {
  const workspaces = useWorkspaceStore.getState();
  if (goToChosenChat(workspaceId ?? workspaces.workspaceId, conversationId)) return;
  if (workspaceId && workspaces.workspaceId !== workspaceId) {
    workspaces.setWorkspaceId(workspaceId);
  }
  const shell = useShellStore.getState();
  shell.setMainSurface({ kind: "conversation" });
  shell.setSelectedConversationId(conversationId);
  shell.setNavigationMode(false);
}

/** {@link showConversation}, with an identity that stays across renders. */
export function useOpenConversation() {
  return useCallback(
    (conversationId: string, workspaceId?: string) => showConversation(conversationId, workspaceId),
    [],
  );
}

/** Whether `conversationId` of `workspaceId` is on screen now, in the main window or its own. */
export function isShownConversation(workspaceId: string, conversationId: string): boolean {
  const view = viewOfChat({ workspaceId, conversationId }).getState();
  return view.shown && view.workspaceId === workspaceId && view.conversationId === conversationId;
}
