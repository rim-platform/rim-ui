import { useCallback, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";

import { RemovalNotices } from "../../features/workspaces/components/RemovalNotices";
import { JoinDefaultWorkspace } from "../../features/workspaces/components/JoinDefaultWorkspace";
import { useAuthStore } from "../../features/auth/state/useAuthStore";
import { useSessionHydration } from "../../features/auth/api/useSessionHydration";
import { useSessionEndedSignOut } from "../../features/auth/runtime/signOut";
import { RestoringSessionSplash } from "../../features/auth/components/RestoringSession";
import { UnlockScreen } from "../../features/auth/components/UnlockScreen";
import { useUnlockGate } from "../../features/auth/runtime/unlockGate";
import { useWorkspaceStore } from "../../features/workspaces/state/useWorkspaceStore";
import { usePendingPublicLinkReturn } from "../../features/auth/hooks/usePendingPublicLinkReturn";
import { useWorkspaceEvents } from "../../core/events/useWorkspaceEvents";
import { WorkspaceSelector } from "../../features/workspaces/components/WorkspaceSelector";
import { WorkspaceWelcome } from "../../features/workspaces/components/WorkspaceWelcome";
import { MessageTimeline } from "../../features/messages/components/MessageTimeline";
import { InvitationGate } from "../../features/conversations/components/ConversationInvitation";
import { DraftDirectView } from "../../features/conversations/components/DraftDirectView";
import { ThreadPanel } from "../../features/threads/components/ThreadPanel";
import { CommandPalette, KeybindProvider } from "../../features/commands";
import { useAppKeybindMove } from "../../features/commands/runtime/appKeybindMove";
import { useMoveWorkspaceMacros } from "../../features/macros/runtime/macroMove";
import { ShortcutsPanel } from "../../features/commands/components/ShortcutsPanel";
import { QuickAccessAssigner } from "../../features/commands/components/QuickAccessAssigner";
import { ConversationCommandHost } from "../../features/conversations/components/ConversationCommandHost";
import { SearchOverlay } from "../../features/messages/components/SearchOverlay";
import { ToastContainer } from "../../shared/toast";
import { SmallWindowsHost } from "../../features/windows/components/SmallWindowsHost";
import { AgentOverlay } from "../../features/agent/components/AgentOverlay";
import { ConfirmCommandModal } from "../../features/agent/components/ConfirmCommandModal";
import { useBlockedConversationsRuntime } from "../../features/relay/runtime/useBlockedConversationsRuntime";
import { useUnreadCounts } from "../../features/conversations/api/useUnreadCounts";
import { useAllWorkspaceUnreadCounts } from "../../features/conversations/api/useAllWorkspaceUnreadCounts";
import { useWorkspaceAccessWatch } from "../../features/workspaces/hooks/useWorkspaceAccessWatch";
import { useMutedConversations } from "../../features/conversations/api/useMutedConversations";
import { useWorkspacePresence } from "../../features/presence/api/useWorkspacePresence";
import { useMessageCacheSync } from "../../features/messages/runtime/messageCacheSync";
import { useE2eeRuntime } from "../../features/e2ee/runtime/e2eeRuntime";
import { useHeartbeat } from "../../features/presence/runtime/useHeartbeat";
import { usePluginEvents } from "../../features/plugins/runtime/pluginEventBus";
import { usePluginList } from "../../features/plugins/api/usePluginList";
import { usePluginPrincipalSync } from "../../features/plugins/api/usePluginPrincipalSync";
import { usePluginChatRelay } from "../../features/plugins/chat/usePluginChatRelay";
import { useWebPluginRuntime } from "../../features/plugins/web/useWebPluginRuntime";
import { useStatusExpiration } from "../../features/settings/hooks/useStatusExpiration";
import { useRecentActivitySeed } from "../../features/conversations/state/useRecentActivitySeed";
import { useUnreadEventHandler } from "../../features/conversations/state/useUnreadEventHandler";
import { usePresenceEventHandler } from "../../features/presence/state/usePresenceEventHandler";
import { useTypingEventHandler } from "../../features/messages/state/useTypingEventHandler";
import { useNotificationEvents } from "../../features/notifications/runtime/useNotificationEvents";
import { useNotificationEventHandler } from "../../features/notifications/runtime/useNotificationEventHandler";
import { PluginSlotContainer } from "../../features/plugins/components/PluginSlotContainer";
import { PluginCommandConfirmDialog } from "../../features/plugins/components/PluginCommandConfirmDialog";
import { CommandArgumentsDialog } from "../../features/commands/components/CommandArgumentsDialog";
import { ConversationActionConfirmHost } from "../../features/conversations/components/ConversationActionConfirmHost";
import { AppCommandDialogs } from "../../features/commands/components/AppCommandDialogs";
import { runCommandFromClick } from "../../features/commands/runtime/runFromClick";
import { ManageCommandHost } from "../../features/commands/components/ManageCommandHost";
import { WorkspaceActionDialogs } from "../../features/workspaces/components/WorkspaceActionDialogs";
import { PluginSettingsDialogHost } from "../../features/plugins/components/PluginSettingsDialogHost";
import { PluginDiscoveryPanel } from "../../features/plugins/registry/components/PluginDiscoveryPanel";
import { RegistryHost } from "../../features/plugins/registry/components/RegistryHost";
import { canShowPanels, type RunningPluginPanel } from "../../features/plugins/pluginPanels";
import { panelSlot } from "../../features/plugins/types";
import { SurfaceErrorBoundary } from "../../shared/ui/SurfaceErrorBoundary";
import { useRuntime } from "../../core/runtime/RuntimeProvider";
import { useShellStore } from "../state/useShellStore";
import { WorkspaceRail } from "../components/WorkspaceRail";
import { TopBar } from "../components/TopBar";
import { ToolPanel } from "../components/ToolPanel";
import { ConversationHeader } from "../components/ConversationHeader";
import { PinnedMessagesPanel } from "../../features/messages/components/PinnedMessagesPanel";
import { ChannelBotsPanel } from "../../features/bots/components/ChannelBotsPanel";
import { SettingsPage } from "../../features/settings/components/SettingsPage";
import { TitleBar } from "../components/TitleBar";
import { ConnectionBanner } from "../../features/system/components/ConnectionBanner";
import { OfflineBanner } from "../../features/offline/components/OfflineBanner";
import { useOfflineReconnect } from "../../features/offline/runtime/useOfflineReconnect";
import { useResumeDeviceLinks } from "../../features/key-identity/runtime/useResumeDeviceLinks";
import { KeySetupStep } from "../../features/key-identity/components/KeySetupStep";
import { RecoveryKitBanner } from "../../features/key-identity/components/RecoveryKitBanner";
import { StorageHealthBanner } from "../components/StorageHealthBanner";
import { useRelayRuntime } from "../../features/relay/runtime/relayRuntime";
import {
  useDirectSpaceRuntime,
  useLocalDirectSpaceId,
} from "../../features/relay/runtime/useDirectSpaceRuntime";
import { BlockPersonDialog } from "../../features/relay/components/BlockPersonDialog";
import { RelayNotices } from "../../features/relay/components/RelayNotices";
import { ProbationBanner } from "../../features/limits/components/ProbationBanner";
import { AccountDeletionBanner } from "../../features/account-deletion/components/AccountDeletionBanner";
import { AuditLogPage } from "../../features/audit/components/AuditLogPage";
import { AgentSessionPage } from "../../features/agents/components/sessions/AgentSessionPage";
import { AgentSessionsPage } from "../../features/agents/components/sessions/AgentSessionsPage";
import { AskAgentHost } from "../../features/agents/components/sessions/AskAgentDialogs";
import { SendToCloudHost } from "../../features/agents/cloud/SendToCloudDialog";
import { useCloudTaskPolling } from "../../features/agents/cloud/useCloudTaskPolling";
import { useProjectSync } from "../../features/projects/api/useProjectSync";
import { StartAgentSessionDialogHost } from "../../features/agents/components/sessions/StartAgentSessionDialog";
import { HomePage } from "../../features/home/components/HomePage";
import { NewProjectDialogHost } from "../../features/projects/components/NewProjectDialog";
import { ProjectMenuHost } from "../../features/projects/components/ProjectMenu";
import { ProjectPage } from "../../features/projects/components/ProjectPage";
import { ProjectsPage } from "../../features/projects/components/ProjectsPage";
import { UnreadsPage } from "../../features/unreads/components/UnreadsPage";
import { DmRequestsPage } from "../../features/relay/components/DmRequestsPage";
import { StatusBar } from "../components/StatusBar";
import { FocusPulse } from "../navigation/FocusPulse";
import { useNavigationHistory } from "../navigation/history";
import { cn } from "../../shared/ui/cn";
import { useZenModeTransition } from "../hooks/useZenModeTransition";
import { useAutoFocusComposer } from "../hooks/useAutoFocusComposer";
import { useOpenHomeOnce } from "../hooks/useOpenHomeOnce";
import { useGlobalKeyHandlers } from "../hooks/useGlobalKeyHandlers";
import { useMacWindowFrame } from "../hooks/useMacWindowFrame";
import { useObserveShellWidth, useShellWidth } from "../hooks/useShellWidth";
import { ConversationSelectionRuntime } from "../../features/conversations/components/ConversationSelectionRuntime";
import { NavDrawer } from "../components/NavDrawer";
import { OverlayPanel } from "../components/OverlayPanel";
import { MAIN_PANEL_PROPS } from "./mainPanelProps";
import { PluginSidebar } from "./PluginSidebar";
import { PluginPanelSlots } from "./PluginPanelSlots";
import { useShownPluginPanels } from "./shownPluginPanels";
import { useMembersPanelStore } from "../../features/conversations/state/useMembersPanelStore";
import { useMemberDirectoryStore } from "../../features/workspaces/state/useMemberDirectoryStore";

/**
 * The signed-in app: the session is restored first, then the account's data must be unlocked on
 * this device before anything that reads it runs.
 */
export function AppShell() {
  const session = useAuthStore((s) => s.session);
  const { isHydrating } = useSessionHydration();
  useSessionEndedSignOut();
  const gate = useUnlockGate(isHydrating ? null : (session?.userId ?? null));
  const { capabilities } = useRuntime();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!isHydrating && !session) {
      navigate("/login", {
        replace: true,
        state: { returnTo: location.pathname + location.search },
      });
    }
  }, [isHydrating, session, navigate, location.pathname, location.search]);

  if (isHydrating || (session && gate === "opening")) {
    return (
      <div className="flex h-screen flex-col bg-rim-void text-rim-text">
        {capabilities.customTitleBar && <TitleBar />}
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <RestoringSessionSplash />
        </div>
      </div>
    );
  }

  if (!session) {
    // Redirect is in-flight via useEffect; render nothing to avoid flash.
    return null;
  }

  if (gate === "locked") {
    return (
      <div className="flex h-screen flex-col bg-rim-void text-rim-text">
        {capabilities.customTitleBar && <TitleBar />}
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <UnlockScreen />
        </div>
        <ToastContainer />
      </div>
    );
  }

  return <UnlockedShell />;
}

/** The app once the account is unlocked: the runtimes that read its data, and the workspace. */
function UnlockedShell() {
  useOfflineReconnect();
  useResumeDeviceLinks();
  useRelayRuntime();
  useDirectSpaceRuntime();
  useNotificationEventHandler();
  useNotificationEvents();
  useBlockedConversationsRuntime();
  useUnreadEventHandler();
  useRecentActivitySeed();
  usePluginPrincipalSync();
  usePluginChatRelay();
  useWebPluginRuntime();
  useCloudTaskPolling();
  useProjectSync();
  const workspaceId = useWorkspaceStore((s) => s.workspaceId);
  const zenMode = useShellStore((s) => s.zenMode);
  const { capabilities } = useRuntime();
  // Where the app lands after sign-in or signup: back to a public link left for it.
  usePendingPublicLinkReturn(true);

  if (!workspaceId) {
    return (
      <div className="flex h-screen flex-col bg-rim-void text-rim-text">
        {capabilities.customTitleBar && <TitleBar />}
        <AccountDeletionBanner />
        <ProbationBanner />
        <RecoveryKitBanner />
        <StorageHealthBanner />
        <RemovalNotices />
        <div className="min-h-0 flex-1">
          <WorkspaceSelector />
        </div>
        <KeySetupStep />
        <ToastContainer />
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-rim-void text-rim-text">
      {/* The top bar is the title bar; zen mode hides it, so the plain one stands in. */}
      {capabilities.customTitleBar && zenMode && <TitleBar />}
      <OfflineBanner />
      <ConnectionBanner />
      <RelayNotices />
      <BlockPersonDialog />
      <AccountDeletionBanner />
      <ProbationBanner />
      <RecoveryKitBanner />
      <StorageHealthBanner />
      <RemovalNotices />
      <JoinDefaultWorkspace />
      <div className="flex min-h-0 flex-1">
        <WorkspaceShell />
      </div>
      <KeySetupStep />
    </div>
  );
}

/**
 * Opens the navigation drawer of a narrow window when something that lives in the tool panel
 * is asked for while the drawer is closed, and closes it when a conversation, a page or a
 * plugin panel is chosen.
 */
function useNavDrawerTriggers() {
  const selectedConversationId = useShellStore((s) => s.selectedConversationId);
  const drafting = useShellStore((s) => s.draftDirect !== null);
  const surfaceKey = useShellStore(({ mainSurface }) =>
    mainSurface.kind === "plugin"
      ? `plugin:${mainSurface.pluginId}`
      : mainSurface.kind === "project"
        ? `project:${mainSurface.id}:${mainSurface.page ?? ""}`
        : mainSurface.kind,
  );
  const panelKey = useShellStore((s) =>
    s.activePluginPanel ? `${s.activePluginPanel.pluginId}/${s.activePluginPanel.panelId}` : "",
  );
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    useShellStore.getState().setNavDrawerOpen(false);
  }, [selectedConversationId, drafting, surfaceKey, panelKey]);

  const flags = [
    useMembersPanelStore((s) => s.open),
    useMemberDirectoryStore((s) => s.open),
    useShellStore((s) => s.showNewMessagePicker),
    useShellStore((s) => s.showNewChannelDialog),
  ];
  const [membersOpen, directoryOpen, showNewMessage, showNewChannel] = flags;
  const previousFlags = useRef(flags);
  // Opens the drawer when any one of the tool panel's panels or dialogs turns on.
  useEffect(() => {
    const turnedOn = flags.some((on, i) => on && !previousFlags.current[i]);
    previousFlags.current = flags;
    const shell = useShellStore.getState();
    if (turnedOn && shell.shellWidth === "narrow") shell.setNavDrawerOpen(true);
    // The flags are the dependencies; `flags` is rebuilt each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [membersOpen, directoryOpen, showNewMessage, showNewChannel]);

  // Closing the drawer of a narrow window closes what lived in its tool panel, so the command
  // that opens one of them starts from a clean state.
  const drawerOpen = useShellStore((s) => s.navDrawerOpen);
  const wasDrawerOpen = useRef(drawerOpen);
  useEffect(() => {
    const closed = wasDrawerOpen.current && !drawerOpen;
    wasDrawerOpen.current = drawerOpen;
    const shell = useShellStore.getState();
    if (!closed || shell.shellWidth !== "narrow") return;
    useMembersPanelStore.getState().setOpen(false);
    useMemberDirectoryStore.getState().setOpen(false);
    shell.setShowNewMessagePicker(false);
    shell.setShowNewChannelDialog(false);
  }, [drawerOpen]);
}

function WorkspaceShell() {
  const workspaceId = useWorkspaceStore((s) => s.workspaceId);
  // This relay's direct space is subscribed from sign-in by `useDirectSpaceRuntime`.
  const directSpaceId = useLocalDirectSpaceId();
  const subscribedHere = workspaceId === directSpaceId ? null : workspaceId;
  useWorkspaceEvents(subscribedHere);
  useMessageCacheSync(workspaceId);
  useE2eeRuntime(workspaceId);
  useUnreadCounts(workspaceId ?? undefined);
  useAllWorkspaceUnreadCounts(workspaceId);
  useWorkspaceAccessWatch();
  useMutedConversations(workspaceId ?? undefined);
  useWorkspacePresence(workspaceId, directSpaceId);
  const selfId = useAuthStore((s) => s.session?.userId ?? null);
  useHeartbeat(workspaceId, selfId);
  usePluginEvents();
  useStatusExpiration();
  usePresenceEventHandler();
  useTypingEventHandler();

  const { capabilities } = useRuntime();
  const macWindowButtons = useMacWindowFrame();
  const mainSurface = useShellStore((s) => s.mainSurface);
  const isThreadOpen = useShellStore((s) => s.isThreadOpen);
  const selectedRootMessageId = useShellStore((s) => s.selectedRootMessageId);
  const closePluginPanel = useShellStore((s) => s.closePluginPanel);
  const pluginDiscoveryOpen = useShellStore((s) => s.pluginDiscoveryOpen);
  const closePluginDiscovery = useShellStore((s) => s.closePluginDiscovery);
  const openDiscoveredPluginPanel = useShellStore((s) => s.openDiscoveredPluginPanel);
  const openDiscoveredPanel = useCallback(
    ({ pluginId, panel }: RunningPluginPanel) =>
      openDiscoveredPluginPanel(pluginId, panel.id, panelSlot(panel)),
    [openDiscoveredPluginPanel],
  );
  const pinnedPanelOpen = useShellStore((s) => s.pinnedPanelOpen);
  const botsPanelOpen = useShellStore((s) => s.botsPanelOpen);
  const closeBotsPanel = useCallback(() => useShellStore.getState().setBotsPanelOpen(false), []);
  // The close buttons of the pinned and bots panels run the commands that show and hide them.
  const closePinnedFromPanel = useCallback(
    () => void runCommandFromClick("workspace.toggle_pinned_messages"),
    [],
  );
  const closeBotsFromPanel = useCallback(
    () => void runCommandFromClick("workspace.toggle_channel_bots"),
    [],
  );
  const setPinnedPanelOpen = useShellStore((s) => s.setPinnedPanelOpen);
  const selectedConversationId = useShellStore((s) => s.selectedConversationId);
  const draftDirect = useShellStore((s) => s.draftDirect);
  const zenMode = useShellStore((s) => s.zenMode);
  const sidebarCollapsed = useShellStore((s) => s.sidebarCollapsed);
  const toggleZenMode = useShellStore((s) => s.toggleZenMode);
  const closeThread = useShellStore((s) => s.closeThread);
  const shellWidth = useShellWidth();
  const narrow = shellWidth === "narrow";
  const overlayMode = shellWidth !== "wide";
  const navDrawerOpen = useShellStore((s) => s.navDrawerOpen);
  const shellRef = useRef<HTMLDivElement>(null);
  useObserveShellWidth(shellRef);
  useNavDrawerTriggers();
  const { data: plugins } = usePluginList();

  const { zenContentHidden, handleZenTransitionEnd } = useZenModeTransition(zenMode);
  useAutoFocusComposer(mainSurface.kind);
  useGlobalKeyHandlers();
  useNavigationHistory();
  useAppKeybindMove();
  useOpenHomeOnce();
  useMoveWorkspaceMacros();

  const showThread = capabilities.dockedThreadPane && isThreadOpen && selectedRootMessageId;

  const {
    toolPanel: toolPanelPlugin,
    mainArea: mainAreaPlugin,
    besidePage,
  } = useShownPluginPanels();
  const showPluginSidebar = !zenMode && (pluginDiscoveryOpen || besidePage !== null);
  const onConversation = mainSurface.kind === "conversation";

  return (
    <KeybindProvider>
      <ConversationSelectionRuntime />
      <div
        ref={shellRef}
        className="flex min-h-0 min-w-0 flex-1 flex-col bg-rim-void text-rim-text"
      >
        <div className={cn("flex min-h-0 min-w-0 flex-1", narrow && "relative")}>
          {narrow ? (
            navDrawerOpen &&
            !zenMode && (
              <NavDrawer onClose={() => useShellStore.getState().setNavDrawerOpen(false)}>
                <WorkspaceRail windowButtonsAbove={macWindowButtons} />
                {mainSurface.kind === "conversation" && (
                  <SurfaceErrorBoundary surface="Tool panel" resetKeys={[selectedConversationId]}>
                    <ToolPanel />
                  </SurfaceErrorBoundary>
                )}
              </NavDrawer>
            )
          ) : (
            <div
              onTransitionEnd={handleZenTransitionEnd}
              className={cn(
                "grid transition-opacity duration-300",
                zenMode ? "pointer-events-none w-0 overflow-hidden opacity-0" : "opacity-100",
              )}
            >
              {!zenContentHidden && <WorkspaceRail windowButtonsAbove={macWindowButtons} />}
            </div>
          )}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div
              onTransitionEnd={handleZenTransitionEnd}
              className={cn(
                "transition-opacity duration-300",
                zenMode ? "pointer-events-none h-0 overflow-hidden opacity-0" : "opacity-100",
              )}
            >
              {!zenContentHidden && <TopBar />}
            </div>
            <div className="flex min-h-0 min-w-0 flex-1">
              {onConversation && !narrow && (
                <div
                  onTransitionEnd={handleZenTransitionEnd}
                  className={cn(
                    "grid transition-opacity duration-300",
                    zenMode || sidebarCollapsed
                      ? "pointer-events-none w-0 overflow-hidden opacity-0"
                      : "opacity-100",
                  )}
                >
                  {!(zenContentHidden || sidebarCollapsed) && (
                    <SurfaceErrorBoundary surface="Tool panel" resetKeys={[selectedConversationId]}>
                      <ToolPanel />
                    </SurfaceErrorBoundary>
                  )}
                </div>
              )}

              <PluginPanelSlots
                toolPanel={showPluginSidebar ? null : toolPanelPlugin}
                mainArea={showPluginSidebar ? null : mainAreaPlugin}
                overlayMode={overlayMode}
                zenMode={zenMode}
                zenContentHidden={zenContentHidden}
                onZenTransitionEnd={handleZenTransitionEnd}
                onClose={closePluginPanel}
                hidePage={narrow && showPluginSidebar}
                sidebar={
                  showPluginSidebar &&
                  (pluginDiscoveryOpen ? (
                    <PluginSidebar
                      label="Plugin discovery"
                      narrow={narrow}
                      onClose={closePluginDiscovery}
                    >
                      <SurfaceErrorBoundary surface="Plugin discovery" resetKeys={[]}>
                        <PluginDiscoveryPanel
                          onClose={closePluginDiscovery}
                          onOpen={openDiscoveredPanel}
                        />
                      </SurfaceErrorBoundary>
                    </PluginSidebar>
                  ) : besidePage ? (
                    <PluginSidebar
                      label={besidePage.panel.title}
                      narrow={narrow}
                      onClose={closePluginPanel}
                    >
                      <PluginSlotContainer
                        plugin={besidePage.plugin}
                        panel={besidePage.panel}
                        onClose={closePluginPanel}
                      />
                    </PluginSidebar>
                  ) : null)
                }
                overlays={
                  onConversation && !zenMode && !mainAreaPlugin && !showPluginSidebar ? (
                    <>
                      {pinnedPanelOpen && workspaceId && selectedConversationId && (
                        <OverlayPanel
                          label="Pinned messages"
                          onClose={() => setPinnedPanelOpen(false)}
                        >
                          <SurfaceErrorBoundary
                            surface="Pinned messages"
                            resetKeys={[selectedConversationId]}
                          >
                            <PinnedMessagesPanel
                              workspaceId={workspaceId}
                              conversationId={selectedConversationId}
                              onClose={closePinnedFromPanel}
                            />
                          </SurfaceErrorBoundary>
                        </OverlayPanel>
                      )}
                      {botsPanelOpen && workspaceId && selectedConversationId && (
                        <OverlayPanel label="Bots in this channel" onClose={closeBotsPanel}>
                          <SurfaceErrorBoundary
                            surface="Bots in this channel"
                            resetKeys={[selectedConversationId]}
                          >
                            <ChannelBotsPanel
                              workspaceId={workspaceId}
                              conversationId={selectedConversationId}
                              onClose={closeBotsFromPanel}
                            />
                          </SurfaceErrorBoundary>
                        </OverlayPanel>
                      )}
                      {showThread && (
                        <OverlayPanel label="Thread" onClose={closeThread}>
                          <SurfaceErrorBoundary
                            surface="Thread"
                            resetKeys={[selectedRootMessageId]}
                          >
                            <ThreadPanel />
                          </SurfaceErrorBoundary>
                        </OverlayPanel>
                      )}
                    </>
                  ) : null
                }
              >
                {mainSurface.kind === "conversation" && (
                  <main className="@container/conversation relative flex min-w-0 flex-1 flex-col">
                    <SurfaceErrorBoundary
                      surface="Conversation"
                      resetKeys={[selectedConversationId]}
                    >
                      <div
                        onTransitionEnd={handleZenTransitionEnd}
                        className={cn(
                          "transition-opacity duration-300",
                          zenMode
                            ? "pointer-events-none h-0 overflow-hidden opacity-0"
                            : "opacity-100",
                        )}
                      >
                        {!zenContentHidden && <ConversationHeader />}
                      </div>
                      {draftDirect ? (
                        <DraftDirectView draft={draftDirect} />
                      ) : (
                        <InvitationGate
                          workspaceId={workspaceId}
                          conversationId={selectedConversationId}
                        >
                          <WorkspaceWelcome
                            workspaceId={workspaceId}
                            conversationId={selectedConversationId}
                            hidden={zenMode || (narrow && showPluginSidebar)}
                          />
                          <MessageTimeline />
                        </InvitationGate>
                      )}
                    </SurfaceErrorBoundary>
                    {zenMode && (
                      <button
                        type="button"
                        onClick={toggleZenMode}
                        className="absolute right-3 top-3 z-50 rounded px-2 py-1 text-xs bg-rim-panel text-rim-text-muted hover:text-rim-text border border-rim-line shadow-sm opacity-0 hover:opacity-100 transition-opacity duration-300"
                      >
                        Exit Zen
                      </button>
                    )}
                  </main>
                )}
                {mainSurface.kind === "settings" && (
                  <main {...MAIN_PANEL_PROPS} className="flex min-w-0 flex-1 flex-col outline-none">
                    <SurfaceErrorBoundary surface="Settings" resetKeys={[]}>
                      <SettingsPage />
                    </SurfaceErrorBoundary>
                  </main>
                )}

                {mainSurface.kind === "home" && (
                  <main {...MAIN_PANEL_PROPS} className="flex min-w-0 flex-1 flex-col outline-none">
                    <SurfaceErrorBoundary surface="Home" resetKeys={[]}>
                      <HomePage />
                    </SurfaceErrorBoundary>
                  </main>
                )}

                {mainSurface.kind === "unreads" && (
                  <main {...MAIN_PANEL_PROPS} className="flex min-w-0 flex-1 flex-col outline-none">
                    <SurfaceErrorBoundary surface="Unreads" resetKeys={[]}>
                      <UnreadsPage />
                    </SurfaceErrorBoundary>
                  </main>
                )}

                {mainSurface.kind === "agent-sessions" && (
                  <main {...MAIN_PANEL_PROPS} className="flex min-w-0 flex-1 flex-col outline-none">
                    <SurfaceErrorBoundary surface="Agent sessions" resetKeys={[]}>
                      <AgentSessionsPage />
                    </SurfaceErrorBoundary>
                  </main>
                )}

                {mainSurface.kind === "agent-session" && (
                  <main {...MAIN_PANEL_PROPS} className="flex min-w-0 flex-1 flex-col outline-none">
                    <SurfaceErrorBoundary surface="Agent session" resetKeys={[mainSurface.key]}>
                      <AgentSessionPage key={mainSurface.key} sessionKey={mainSurface.key} />
                    </SurfaceErrorBoundary>
                  </main>
                )}

                {mainSurface.kind === "projects" && (
                  <main {...MAIN_PANEL_PROPS} className="flex min-w-0 flex-1 flex-col outline-none">
                    <SurfaceErrorBoundary surface="Projects" resetKeys={[]}>
                      <ProjectsPage />
                    </SurfaceErrorBoundary>
                  </main>
                )}

                {mainSurface.kind === "project" && (
                  <main {...MAIN_PANEL_PROPS} className="flex min-w-0 flex-1 flex-col outline-none">
                    <SurfaceErrorBoundary
                      surface="Project"
                      resetKeys={[mainSurface.id, mainSurface.page]}
                    >
                      <ProjectPage
                        key={mainSurface.id}
                        id={mainSurface.id}
                        page={mainSurface.page}
                      />
                    </SurfaceErrorBoundary>
                  </main>
                )}

                {mainSurface.kind === "audit-log" && (
                  <main {...MAIN_PANEL_PROPS} className="flex min-w-0 flex-1 flex-col outline-none">
                    <SurfaceErrorBoundary surface="Audit log" resetKeys={[]}>
                      <AuditLogPage />
                    </SurfaceErrorBoundary>
                  </main>
                )}

                {mainSurface.kind === "dm-requests" && (
                  <main {...MAIN_PANEL_PROPS} className="flex min-w-0 flex-1 flex-col outline-none">
                    <SurfaceErrorBoundary
                      surface="Message requests"
                      resetKeys={[mainSurface.workspaceId]}
                    >
                      <DmRequestsPage workspaceId={mainSurface.workspaceId} />
                    </SurfaceErrorBoundary>
                  </main>
                )}

                {mainSurface.kind === "plugin" &&
                  (() => {
                    // Resolve the plugin and its first panel for the main-area slot.
                    const mainPlugin = plugins?.find(
                      (p) => p.plugin_id === mainSurface.pluginId && canShowPanels(p),
                    );
                    const mainPanel = mainPlugin?.panels?.[0];
                    if (mainPlugin && mainPanel) {
                      return (
                        <main
                          {...MAIN_PANEL_PROPS}
                          className="flex min-w-0 flex-1 flex-col outline-none"
                        >
                          <PluginSlotContainer
                            plugin={mainPlugin}
                            panel={mainPanel}
                            onClose={() =>
                              useShellStore.getState().setMainSurface({ kind: "conversation" })
                            }
                          />
                        </main>
                      );
                    }
                    return (
                      <main
                        {...MAIN_PANEL_PROPS}
                        className="flex min-w-0 flex-1 flex-col outline-none"
                      >
                        <div className="flex flex-1 items-center justify-center">
                          <p className="text-sm text-rim-text-muted">
                            Plugin {mainSurface.pluginId} is not enabled or has no panels.
                          </p>
                        </div>
                      </main>
                    );
                  })()}
              </PluginPanelSlots>

              {onConversation &&
                !overlayMode &&
                !mainAreaPlugin &&
                !showPluginSidebar &&
                showThread && (
                  <div
                    onTransitionEnd={handleZenTransitionEnd}
                    className={cn(
                      "grid w-80 shrink-0 border-l border-rim-line transition-opacity duration-300 *:min-w-0",
                      zenMode ? "pointer-events-none w-0 overflow-hidden opacity-0" : "opacity-100",
                    )}
                  >
                    {!zenContentHidden && (
                      <SurfaceErrorBoundary surface="Thread" resetKeys={[selectedRootMessageId]}>
                        <ThreadPanel />
                      </SurfaceErrorBoundary>
                    )}
                  </div>
                )}

              {onConversation &&
                !overlayMode &&
                !mainAreaPlugin &&
                !showPluginSidebar &&
                pinnedPanelOpen &&
                workspaceId &&
                selectedConversationId && (
                  <div
                    onTransitionEnd={handleZenTransitionEnd}
                    className={cn(
                      "grid w-80 shrink-0 transition-opacity duration-300 *:min-w-0",
                      zenMode ? "pointer-events-none w-0 overflow-hidden opacity-0" : "opacity-100",
                    )}
                  >
                    {!zenContentHidden && (
                      <SurfaceErrorBoundary
                        surface="Pinned messages"
                        resetKeys={[selectedConversationId]}
                      >
                        <PinnedMessagesPanel
                          workspaceId={workspaceId}
                          conversationId={selectedConversationId}
                          onClose={closePinnedFromPanel}
                        />
                      </SurfaceErrorBoundary>
                    )}
                  </div>
                )}

              {onConversation &&
                !overlayMode &&
                !mainAreaPlugin &&
                !showPluginSidebar &&
                botsPanelOpen &&
                workspaceId &&
                selectedConversationId && (
                  <div
                    onTransitionEnd={handleZenTransitionEnd}
                    className={cn(
                      "grid w-80 shrink-0 transition-opacity duration-300 *:min-w-0",
                      zenMode ? "pointer-events-none w-0 overflow-hidden opacity-0" : "opacity-100",
                    )}
                  >
                    {!zenContentHidden && (
                      <SurfaceErrorBoundary
                        surface="Bots in this channel"
                        resetKeys={[selectedConversationId]}
                      >
                        <ChannelBotsPanel
                          workspaceId={workspaceId}
                          conversationId={selectedConversationId}
                          onClose={closeBotsFromPanel}
                        />
                      </SurfaceErrorBoundary>
                    )}
                  </div>
                )}
            </div>
          </div>

          <CommandPalette />
          <ShortcutsPanel />
          <SearchOverlay />
          <AgentOverlay />
          <ConfirmCommandModal />
          <PluginCommandConfirmDialog />
          <CommandArgumentsDialog />
          <StartAgentSessionDialogHost />
          <NewProjectDialogHost />
          <ProjectMenuHost />
          <AskAgentHost />
          <SendToCloudHost />
          <ConversationActionConfirmHost />
          <WorkspaceActionDialogs />
          <AppCommandDialogs />
          <PluginSettingsDialogHost />
          <RegistryHost />
          <QuickAccessAssigner />
          <ConversationCommandHost />
          <ManageCommandHost />
          <ToastContainer />
        </div>

        <div
          onTransitionEnd={handleZenTransitionEnd}
          className={cn(
            "transition-opacity duration-300",
            zenMode ? "pointer-events-none h-0 overflow-hidden opacity-0" : "opacity-100",
          )}
        >
          {!zenContentHidden && <StatusBar />}
        </div>
        <FocusPulse />
      </div>
      <SmallWindowsHost />
    </KeybindProvider>
  );
}
