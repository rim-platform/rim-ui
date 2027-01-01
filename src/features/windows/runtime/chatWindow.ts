/** Which chats have a small window of their own, and going to it. */

import { activeWindowId } from "../../../shared/utils/appWindows";
import { useSmallWindowsStore, type SmallWindowContent } from "../state/useSmallWindowsStore";
import { continueInMainWindow } from "./showMainWindow";
import { closeSmallWindow, focusSmallWindow, smallWindowOf, windowShowing } from "./smallWindows";

type ChatContent = Extract<SmallWindowContent, { kind: "chat" }>;

/** The id of the small window `conversationId` of `workspaceId` is in, or `null`. */
export function chatWindowOf(workspaceId: string, conversationId: string): string | null {
  return smallWindowOf({ kind: "chat", workspaceId, conversationId })?.id ?? null;
}

/** {@link chatWindowOf}, rendering again when it changes; `null` while either id is. */
export function useChatWindow(
  workspaceId: string | null,
  conversationId: string | null,
): string | null {
  return useSmallWindowsStore((s) =>
    workspaceId && conversationId
      ? (windowShowing(s.windows, { kind: "chat", workspaceId, conversationId })?.id ?? null)
      : null,
  );
}

/** The chats that have a small window, in the order the windows opened. */
export function chatsInWindows(): { windowId: string; chat: ChatContent }[] {
  return useSmallWindowsStore
    .getState()
    .windows.flatMap(({ id, content }) =>
      content.kind === "chat" ? [{ windowId: id, chat: content }] : [],
    );
}

/**
 * Brings a chat's own window forward.
 *
 * @returns Whether it has one.
 */
export function focusChatWindow(workspaceId: string, conversationId: string): boolean {
  const id = chatWindowOf(workspaceId, conversationId);
  if (id === null) return false;
  focusSmallWindow(id);
  return true;
}

/**
 * Goes to a chat the person chose: its own window comes forward when it has one, else the main
 * window, where it is then to be selected. A chat chosen in the main window is selected there
 * too, which shows that it is in its own window.
 *
 * @returns Whether its window is all there is to show, as it was chosen in a small window.
 */
export function goToChosenChat(workspaceId: string | null, conversationId: string): boolean {
  const inSmallWindow = activeWindowId() !== null;
  if (workspaceId && focusChatWindow(workspaceId, conversationId)) return inSmallWindow;
  continueInMainWindow();
  return false;
}

/** The chats {@link closeChatWindows} closes: one, or every one of a workspace. */
export type ClosedChats =
  | { workspaceId?: string; conversationId: string }
  | { workspaceId: string; conversationId?: undefined };

/**
 * Closes the windows of chats the person can no longer open.
 *
 * @returns Whether there was one.
 */
export function closeChatWindows({ workspaceId, conversationId }: ClosedChats): boolean {
  const closed = chatsInWindows().filter(
    ({ chat }) =>
      (conversationId === undefined || chat.conversationId === conversationId) &&
      (workspaceId === undefined || chat.workspaceId === workspaceId),
  );
  for (const { windowId } of closed) closeSmallWindow(windowId);
  return closed.length > 0;
}

/**
 * Shows another chat in the small window `windowId`, such as the one that continues its own. A
 * chat that has a window already comes forward there, and this window closes.
 */
export function showInChatWindow(
  windowId: string,
  workspaceId: string,
  conversationId: string,
): void {
  const open = chatWindowOf(workspaceId, conversationId);
  if (open === windowId) return;
  if (open !== null) {
    focusSmallWindow(open);
    closeSmallWindow(windowId);
    return;
  }
  const content: ChatContent = { kind: "chat", workspaceId, conversationId };
  useSmallWindowsStore.setState(({ windows }) => ({
    windows: windows.map((item) => (item.id === windowId ? { ...item, content } : item)),
  }));
}
