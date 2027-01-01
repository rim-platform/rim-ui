/**
 * A chat view: one place that shows a conversation with its thread and panels. The main window is
 * one, over the shell's stores; each small window that shows a chat is another, with a state of
 * its own. Components read the view they are drawn in, and commands the view of the conversation
 * they run on.
 */

import { createStore } from "zustand/vanilla";

import { activeWindowId } from "../../shared/utils/appWindows";
import type { SearchScope } from "../messages/state/useSearchOverlayStore";
import { mainChatView } from "./mainChatView";

/** What a view holds of the conversation it shows. */
export interface ChatViewState {
  workspaceId: string | null;
  /** The conversation selected in the view, also while the view shows something else. */
  conversationId: string | null;
  /** Whether the selected conversation is on screen in the view, which another page can hide. */
  shown: boolean;
  isThreadOpen: boolean;
  selectedRootMessageId: string | null;
  lastClosedThreadId: string | null;
  focusedSurface: string | null;
  editingMessageId: string | null;
  highlightedMessageId: string | null;
  navigationMode: boolean;
  pinnedPanelOpen: boolean;
  botsPanelOpen: boolean;
  showInviteDialog: boolean;
  membersOpen: boolean;
  /** The conversation whose members list shows its invite picker. */
  invitingIn: string | null;
  lensPickerOpen: boolean;
  searchOpen: boolean;
  searchQuery: string;
  searchScope: SearchScope;
}

/**
 * What can be done to a view. In a small window the members list, the thread, the pinned messages
 * and Bots in this channel take each other's place.
 */
export interface ChatViewActions {
  /** Shows the conversation itself in the view, in place of a page over it. */
  showChat: () => void;
  openThreadForMessage: (rootMessageId: string) => void;
  closeThread: () => void;
  setFocusedSurface: (surface: string | null) => void;
  setEditingMessageId: (id: string | null) => void;
  setHighlightedMessageId: (id: string | null) => void;
  setNavigationMode: (enabled: boolean) => void;
  /** Shows or hides the pinned messages; showing them hides Bots in this channel. */
  setPinnedPanelOpen: (open: boolean) => void;
  /** Shows or hides Bots in this channel; showing it hides the pinned messages. */
  setBotsPanelOpen: (open: boolean) => void;
  setShowInviteDialog: (show: boolean) => void;
  /** Shows or hides the members list; hiding it closes its invite picker. */
  setMembersOpen: (open: boolean) => void;
  /** Shows the members list with its invite picker, for `conversationId`. */
  openInvite: (conversationId: string) => void;
  closeInvite: () => void;
  setLensPickerOpen: (open: boolean) => void;
  openSearch: (scope: SearchScope, query?: string) => void;
  setSearchQuery: (query: string) => void;
  closeSearch: () => void;
}

/** One place that shows a conversation. */
export interface ChatView extends ChatViewActions {
  /** The small window the view is in, or `null` for the main window. */
  readonly windowId: string | null;
  /** The document the view is drawn in, where its message box and its list are found. */
  readonly document: Document;
  /** The view's state, the same object until something in it changes. */
  getState: () => ChatViewState;
  /** Calls `listener` after each change; the returned function stops it. */
  subscribe: (listener: (state: ChatViewState, previous: ChatViewState) => void) => () => void;
}

/** The conversation a view is for, with either id left out when it is not known. */
export interface ChatTarget {
  workspaceId?: unknown;
  conversationId?: unknown;
}

const EMPTY = {
  isThreadOpen: false,
  selectedRootMessageId: null,
  lastClosedThreadId: null,
  focusedSurface: null,
  editingMessageId: null,
  highlightedMessageId: null,
  navigationMode: false,
  pinnedPanelOpen: false,
  botsPanelOpen: false,
  showInviteDialog: false,
  membersOpen: false,
  invitingIn: null,
  lensPickerOpen: false,
  searchOpen: false,
  searchQuery: "",
  searchScope: { kind: "all" },
} satisfies Partial<ChatViewState>;

/** The state with none of the panels that cover the chat in a small window. */
function withoutPanels(state: ChatViewState): Partial<ChatViewState> {
  return {
    isThreadOpen: false,
    selectedRootMessageId: null,
    ...(state.isThreadOpen ? { lastClosedThreadId: state.selectedRootMessageId } : {}),
    pinnedPanelOpen: false,
    botsPanelOpen: false,
    membersOpen: false,
    invitingIn: null,
  };
}

/**
 * Makes the view of a small window that shows one conversation. Commands find it once it is added
 * with {@link addChatView}.
 *
 * @param options - The conversation, and the small window with its id.
 */
export function createChatView(options: {
  workspaceId: string;
  conversationId: string;
  windowId: string;
  win: Window;
}): ChatView {
  const { workspaceId, conversationId, windowId, win } = options;
  const store = createStore<ChatViewState>(() => ({
    ...EMPTY,
    workspaceId,
    conversationId,
    shown: true,
  }));
  const set = (change: Partial<ChatViewState>) => store.setState(change);
  /** Shows one panel over the chat in place of any other. */
  const showPanel = (panel: Partial<ChatViewState>) =>
    store.setState((state) => ({ ...withoutPanels(state), ...panel }));
  return {
    windowId,
    get document() {
      return win.document;
    },
    getState: store.getState,
    subscribe: store.subscribe,
    showChat: () => {},
    openThreadForMessage: (rootMessageId) =>
      showPanel({ isThreadOpen: true, selectedRootMessageId: rootMessageId }),
    closeThread: () =>
      store.setState((state) => ({
        isThreadOpen: false,
        selectedRootMessageId: null,
        lastClosedThreadId: state.selectedRootMessageId,
      })),
    setFocusedSurface: (focusedSurface) => set({ focusedSurface }),
    setEditingMessageId: (editingMessageId) => set({ editingMessageId }),
    setHighlightedMessageId: (highlightedMessageId) => set({ highlightedMessageId }),
    setNavigationMode: (navigationMode) => set({ navigationMode }),
    setPinnedPanelOpen: (open) =>
      open ? showPanel({ pinnedPanelOpen: true }) : set({ pinnedPanelOpen: false }),
    setBotsPanelOpen: (open) =>
      open ? showPanel({ botsPanelOpen: true }) : set({ botsPanelOpen: false }),
    setShowInviteDialog: (showInviteDialog) => set({ showInviteDialog }),
    setMembersOpen: (open) =>
      open ? showPanel({ membersOpen: true }) : set({ membersOpen: false, invitingIn: null }),
    openInvite: (invitingIn) => showPanel({ membersOpen: true, invitingIn }),
    closeInvite: () => set({ invitingIn: null }),
    setLensPickerOpen: (lensPickerOpen) => set({ lensPickerOpen }),
    openSearch: (searchScope, searchQuery = "") =>
      set({ searchOpen: true, searchQuery, searchScope }),
    setSearchQuery: (searchQuery) => set({ searchQuery }),
    closeSearch: () => set({ searchOpen: false, searchQuery: "" }),
  };
}

const smallViews = new Set<ChatView>();

/**
 * Lets commands find the view of a small window.
 *
 * @returns A function that takes it out again.
 */
export function addChatView(view: ChatView): () => void {
  smallViews.add(view);
  return () => void smallViews.delete(view);
}

/** Every view, the main window's first. */
export function chatViews(): readonly ChatView[] {
  return [mainChatView, ...smallViews];
}

/**
 * The view a command on `target` acts in: the small window that shows the conversation, else the
 * main window, which is also where a command that names no conversation acts.
 *
 * @param target - The context the command runs in, or the ids of its conversation.
 */
export function viewOfChat(target: ChatTarget | undefined): ChatView {
  const { workspaceId, conversationId } = target ?? {};
  if (!conversationId) return mainChatView;
  for (const view of smallViews) {
    const shown = view.getState();
    if (shown.conversationId !== conversationId) continue;
    if (!workspaceId || shown.workspaceId === workspaceId) return view;
  }
  return mainChatView;
}

/**
 * The view in the window the person used last, or the main window's when that window shows no
 * chat. Only right at the moment of a press or a click: a command that is already running finds
 * its view with {@link viewOfChat}.
 */
export function activeChatView(): ChatView {
  const id = activeWindowId();
  if (id === null) return mainChatView;
  return [...smallViews].find((view) => view.windowId === id) ?? mainChatView;
}
