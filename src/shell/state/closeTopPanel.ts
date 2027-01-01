import { sessionWindowOf } from "../../features/agents/runtime/sessionWindow";
import { useAgentSessionsMenuStore } from "../../features/agents/state/useAgentSessionsMenuStore";
import { useMembersPanelStore } from "../../features/conversations/state/useMembersPanelStore";
import { useNotificationsPanelStore } from "../../features/notifications/state/useNotificationsPanelStore";
import { showWrapUp, useWrapUpStore } from "../../features/projects/state/useWrapUpStore";
import { useMemberDirectoryStore } from "../../features/workspaces/state/useMemberDirectoryStore";
import { useWorkspaceStore } from "../../features/workspaces/state/useWorkspaceStore";
import { useShellStore } from "./useShellStore";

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
  // A thread is not drawn over an agent session's page.
  if (shell.isThreadOpen && sessionKey === null) return shell.closeThread;
  // Beside the conversation the pinned panel has no Escape; over it, it closes like the thread.
  if (onConversation && shell.shellWidth !== "wide" && shell.pinnedPanelOpen) {
    return () => shell.setPinnedPanelOpen(false);
  }
  if (onConversation && shell.shellWidth !== "wide" && shell.botsPanelOpen) {
    return () => shell.setBotsPanelOpen(false);
  }
  if (!onConversation) return leavePage;
  if (shell.activePluginPanel) return shell.closePluginPanel;
  const members = useMembersPanelStore.getState();
  if (members.open && workspaceId && shell.selectedConversationId) {
    return () => members.setOpen(false);
  }
  const directory = useMemberDirectoryStore.getState();
  if (directory.open && workspaceId) return () => directory.setOpen(false);
  return null;
}

/** Whether closing would leave the page itself, with nothing in front of it. */
export function pageInFront(): boolean {
  return topPanelClose() === leavePage;
}

/**
 * Whether Escape has a panel to close: the menu of agent sessions, the notification inbox, a
 * plugin panel, the thread, a page in place of the conversation, or a members list in the tool
 * panel.
 */
export function hasPanelToClose(): boolean {
  return topPanelClose() !== null;
}

/**
 * Closes the panel in front and returns whether one closed.
 *
 * @returns `false` when no panel was open.
 */
export function closeTopPanel(): boolean {
  const close = topPanelClose();
  close?.();
  return close !== null;
}
