import { shownConversationId } from "../../shell/state/shownConversation";
import { useShellStore } from "../../shell/state/useShellStore";
import { useMembersPanelStore } from "../conversations/state/useMembersPanelStore";
import { useLensStore } from "../lenses/state/useLensStore";
import { useSearchOverlayStore } from "../messages/state/useSearchOverlayStore";
import { useWorkspaceStore } from "../workspaces/state/useWorkspaceStore";
import type { ChatView, ChatViewState } from "./chatView";

/** The stores the main window's view is made of. */
function sources() {
  return [
    useShellStore.getState(),
    useWorkspaceStore.getState(),
    useMembersPanelStore.getState(),
    useLensStore.getState(),
    useSearchOverlayStore.getState(),
  ] as const;
}

type Sources = ReturnType<typeof sources>;

function stateOf([shell, workspace, members, lens, search]: Sources): ChatViewState {
  return {
    workspaceId: workspace.workspaceId,
    conversationId: shell.selectedConversationId,
    shown: shownConversationId(shell) !== null,
    isThreadOpen: shell.isThreadOpen,
    selectedRootMessageId: shell.selectedRootMessageId,
    lastClosedThreadId: shell.lastClosedThreadId,
    focusedSurface: shell.focusedSurface,
    editingMessageId: shell.editingMessageId,
    highlightedMessageId: shell.highlightedMessageId,
    navigationMode: shell.navigationMode,
    pinnedPanelOpen: shell.pinnedPanelOpen,
    botsPanelOpen: shell.botsPanelOpen,
    showInviteDialog: shell.showInviteDialog,
    membersOpen: members.open,
    invitingIn: members.invitingIn,
    lensPickerOpen: lens.lensPickerOpen,
    searchOpen: search.isOpen,
    searchQuery: search.query,
    searchScope: search.scope,
  };
}

let read: { from: Sources; state: ChatViewState } | null = null;

/** The stores' state as a view's, kept while none of them changes. */
function getState(): ChatViewState {
  const from = sources();
  if (!read || from.some((source, i) => source !== read?.from[i])) {
    read = { from, state: stateOf(from) };
  }
  return read.state;
}

/**
 * The main window's view: the conversation selected in the shell, in the open workspace. It keeps
 * nothing itself, so whatever reads or writes the shell's stores and this view agree.
 */
export const mainChatView: ChatView = {
  windowId: null,
  get document() {
    return document;
  },
  getState,
  subscribe: (listener) => {
    let previous = getState();
    const changed = () => {
      const state = getState();
      if (state === previous) return;
      const before = previous;
      previous = state;
      listener(state, before);
    };
    const stops = [
      useShellStore.subscribe(changed),
      useWorkspaceStore.subscribe(changed),
      useMembersPanelStore.subscribe(changed),
      useLensStore.subscribe(changed),
      useSearchOverlayStore.subscribe(changed),
    ];
    return () => stops.forEach((stop) => stop());
  },
  showChat: () => useShellStore.getState().setMainSurface({ kind: "conversation" }),
  openThreadForMessage: (id) => useShellStore.getState().openThreadForMessage(id),
  closeThread: () => useShellStore.getState().closeThread(),
  setFocusedSurface: (surface) => useShellStore.getState().setFocusedSurface(surface),
  setEditingMessageId: (id) => useShellStore.getState().setEditingMessageId(id),
  setHighlightedMessageId: (id) => useShellStore.getState().setHighlightedMessageId(id),
  setNavigationMode: (enabled) => useShellStore.getState().setNavigationMode(enabled),
  setPinnedPanelOpen: (open) => useShellStore.getState().setPinnedPanelOpen(open),
  setBotsPanelOpen: (open) => useShellStore.getState().setBotsPanelOpen(open),
  setShowInviteDialog: (show) => useShellStore.getState().setShowInviteDialog(show),
  setMembersOpen: (open) => useMembersPanelStore.getState().setOpen(open),
  openInvite: (conversationId) => useMembersPanelStore.getState().openInvite(conversationId),
  closeInvite: () => useMembersPanelStore.getState().closeInvite(),
  setLensPickerOpen: (open) => useLensStore.getState().setLensPickerOpen(open),
  openSearch: (scope, query) => useSearchOverlayStore.getState().openWithScope(scope, query),
  setSearchQuery: (query) => useSearchOverlayStore.getState().setQuery(query),
  closeSearch: () => useSearchOverlayStore.getState().close(),
};
