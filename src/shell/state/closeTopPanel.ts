import { sessionWindowOf } from "../../features/agents/runtime/sessionWindow";
import { useAgentSessionsMenuStore } from "../../features/agents/state/useAgentSessionsMenuStore";
import type { ChatView } from "../../features/chat-view/chatView";
import { useMembersPanelStore } from "../../features/conversations/state/useMembersPanelStore";
import { useNotificationsPanelStore } from "../../features/notifications/state/useNotificationsPanelStore";
import { showWrapUp, useWrapUpStore } from "../../features/projects/state/useWrapUpStore";
import { chatWindowOf } from "../../features/windows/runtime/chatWindow";
import { useMemberDirectoryStore } from "../../features/workspaces/state/useMemberDirectoryStore";
import { useWorkspaceStore } from "../../features/workspaces/state/useWorkspaceStore";
import { useShellStore } from "./useShellStore";

/** The close action of the panel in front in a small window's chat, `null` when none is open. */
function topChatPanelClose(view: ChatView): (() => void) | null {
  const chat = view.getState();
  if (chat.searchOpen) return view.closeSearch;
  if (chat.membersOpen) return () => view.setMembersOpen(false);
  if (chat.isThreadOpen) return view.closeThread;
  if (chat.pinnedPanelOpen) return () => view.setPinnedPanelOpen(false);
  if (chat.botsPanelOpen) return () => view.setBotsPanelOpen(false);
  return null;
}

/** Leaves the page shown in place of the conversation. */
const leavePage = () => useShellStore.getState().setMainSurface({ kind: "conversation" });

/**
 * The close action of the panel in front, {@link leavePage} when that is the page itself, or
 * `null` when no panel is open.
 */
function topPanelClose(): (() => void) | null {
  const shell = useShellStore.getState();
  const { workspaceId } = useWorkspaceStore.getState();
  const onConversation = shell.mainSurface.kind === "conversation";
  // The navigation drawer of a narrow window sits in front of everything else.
  if (shell.navDrawerOpen && !shell.zenMode) return () => shell.setNavDrawerOpen(false);
  // The menu of agent sessions opens under the top bar, over every page.
  const sessionsMenu = useAgentSessionsMenuStore.getState();
  if (sessionsMenu.open && !shell.zenMode) return () => sessionsMenu.setOpen(false);
  // The notification inbox opens under the top bar, over every page.
  const notifications = useNotificationsPanelStore.getState();
  if (notifications.open && workspaceId) return () => notifications.setOpen(false);
  if (!shell.zenMode && shell.pluginDiscoveryOpen) return shell.closePluginDiscovery;
  if (!shell.zenMode && shell.activePluginPanel?.besidePage) return shell.closePluginPanel;
  // A main-area plugin panel takes the page's place, and covers the thread beside it.
  if (shell.activePluginPanel?.slot === "main_area" && !shell.activePluginPanel.besidePage)
    return shell.closePluginPanel;
  // Over a session's page in a narrower window, its handoff note panel closes first, unless the
  // session is in a window of its own.
  const sessionKey = shell.mainSurface.kind === "agent-session" ? shell.mainSurface.key : null;
  if (
    sessionKey !== null &&
    shell.shellWidth !== "wide" &&
    sessionWindowOf(sessionKey) === null &&
    useWrapUpStore.getState().wrapUps[sessionKey]?.shown
  ) {
    return () => showWrapUp(sessionKey, false);
  }
  // A chat's panels are drawn over it, so neither here while it is in a window of its own, nor is
  // the thread over an agent session's page.
  const chatHere =
    !workspaceId ||
    !shell.selectedConversationId ||
    chatWindowOf(workspaceId, shell.selectedConversationId) === null;
  if (shell.isThreadOpen && sessionKey === null && chatHere) return shell.closeThread;
  // Beside the conversation the pinned panel has no Escape; over it, it closes like the thread.
  const overChat = onConversation && chatHere && shell.shellWidth !== "wide";
  if (overChat && shell.pinnedPanelOpen) {
    return () => shell.setPinnedPanelOpen(false);
  }
  if (overChat && shell.botsPanelOpen) {
    return () => shell.setBotsPanelOpen(false);
  }
  if (!onConversation) return leavePage;
  if (shell.activePluginPanel) return shell.closePluginPanel;
  const members = useMembersPanelStore.getState();
  if (members.open && workspaceId && shell.selectedConversationId && chatHere) {
    return () => members.setOpen(false);
  }
  const directory = useMemberDirectoryStore.getState();
  if (directory.open && workspaceId) return () => directory.setOpen(false);
  return null;
}

/** The close action of the panel in front in `view`, as {@link topPanelClose} names it. */
function panelCloseIn(view: ChatView | undefined): (() => void) | null {
  return view && view.windowId !== null ? topChatPanelClose(view) : topPanelClose();
}

/** Whether closing would leave the page itself, with nothing in front of it. */
export function pageInFront(): boolean {
  return topPanelClose() === leavePage;
}

/**
 * Whether Escape has a panel to close: the menu of agent sessions, the notification inbox, a
 * plugin panel, the thread, a page in place of the conversation, or a members list in the tool
 * panel. In a small window's chat it is the search, the members list, the thread, the pinned
 * messages or Bots in this channel.
 *
 * @param view - The view Escape is pressed in; the main window's when left out.
 */
export function hasPanelToClose(view?: ChatView): boolean {
  return panelCloseIn(view) !== null;
}

/**
 * Closes the panel in front and returns whether one closed.
 *
 * @param view - The view to close it in; the main window's when left out.
 * @returns `false` when no panel was open.
 */
export function closeTopPanel(view?: ChatView): boolean {
  const close = panelCloseIn(view);
  close?.();
  return close !== null;
}
