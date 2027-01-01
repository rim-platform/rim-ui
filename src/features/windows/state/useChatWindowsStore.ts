import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { registerSealedStore, sealedStateStorage } from "../../../core/accountVault/sealedStorage";
import { useSmallWindowsStore, type SmallWindow } from "./useSmallWindowsStore";

/** The name the list is kept under among the account's sealed values. */
export const CHAT_WINDOWS = "rim-chat-windows";

/** The size of a small window's inside when none is asked for, in logical pixels. */
export const DEFAULT_SIZE = { width: 480, height: 640 };

/** How many chat windows open again at a start. */
const MOST_REOPENED = 10;

/** How long a window keeps its size before that is stored. */
const SIZE_SETTLES_MS = 500;

/** A chat, by its workspace. */
export interface ChatRef {
  workspaceId: string;
  conversationId: string;
}

/** A chat in a window of its own, and the size of the window's inside in logical pixels. */
export interface ChatWindowEntry extends ChatRef {
  width: number;
  height: number;
}

interface ChatWindowsState {
  /** The chats whose windows open again after a restart, in the order they were opened. */
  chats: readonly ChatWindowEntry[];
  /** Those of `chats` whose windows have yet to open again since the account was unlocked. */
  waiting: readonly ChatWindowEntry[];
}

function isChat(a: ChatRef, b: ChatRef): boolean {
  return a.workspaceId === b.workspaceId && a.conversationId === b.conversationId;
}

/** Whether `value` is a length a window can have. */
function isLength(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** The entries of a stored list, each chat once; what has another shape is left out. */
function readEntries(stored: unknown): ChatWindowEntry[] {
  const list = (stored as { chats?: unknown } | null | undefined)?.chats;
  const entries: ChatWindowEntry[] = [];
  if (!Array.isArray(list)) return entries;
  for (const item of list as unknown[]) {
    if (typeof item !== "object" || item === null) continue;
    const { workspaceId, conversationId, width, height } = item as Record<string, unknown>;
    if (typeof workspaceId !== "string" || typeof conversationId !== "string") continue;
    if (!workspaceId || !conversationId || !isLength(width) || !isLength(height)) continue;
    const entry = { workspaceId, conversationId, width, height };
    if (!entries.some((other) => isChat(other, entry))) entries.push(entry);
  }
  return entries;
}

/**
 * The chats in windows of their own, kept for the account so that the windows open again. It
 * follows {@link useSmallWindowsStore}; a window that closes stays listed until
 * {@link forgetChatWindow}.
 */
export const useChatWindowsStore = create<ChatWindowsState>()(
  persist((): ChatWindowsState => ({ chats: [], waiting: [] }), {
    name: CHAT_WINDOWS,
    storage: createJSONStorage(() => sealedStateStorage),
    partialize: ({ chats }) => ({ chats }),
    merge: (stored) => {
      const chats = readEntries(stored).slice(0, MOST_REOPENED);
      return { chats, waiting: chats };
    },
    skipHydration: true,
  }),
);
registerSealedStore(useChatWindowsStore);

/** Takes a chat off the list: its window does not open again. */
export function forgetChatWindow(chat: ChatRef): void {
  useChatWindowsStore.setState(({ chats, waiting }) => ({
    chats: chats.filter((entry) => !isChat(entry, chat)),
    waiting: waiting.filter((entry) => !isChat(entry, chat)),
  }));
}

/** Notes that the window of a chat has opened again, or could not. */
export function doneReopening(chat: ChatRef): void {
  useChatWindowsStore.setState(({ waiting }) => ({
    waiting: waiting.filter((entry) => !isChat(entry, chat)),
  }));
}

/**
 * Whether a chat's window is about to open again after a start. Once it has, or could not, this
 * is `false`.
 */
export function willReopen(workspaceId: string, conversationId: string): boolean {
  return useChatWindowsStore
    .getState()
    .waiting.some((entry) => isChat(entry, { workspaceId, conversationId }));
}

/** Stores the size a window has now, when it still shows a chat. */
function storeSize({ id, win }: SmallWindow): void {
  const content = useSmallWindowsStore.getState().windows.find((item) => item.id === id)?.content;
  const { innerWidth: width, innerHeight: height } = win;
  if (content?.kind !== "chat" || !isLength(width) || !isLength(height)) return;
  const resized = (entry: ChatWindowEntry) =>
    isChat(entry, content) && (entry.width !== width || entry.height !== height);
  const { chats } = useChatWindowsStore.getState();
  if (!chats.some(resized)) return;
  useChatWindowsStore.setState({
    chats: chats.map((entry) => (resized(entry) ? { ...entry, width, height } : entry)),
  });
}

/** Stores a window's size once it has kept it for a moment, now and after each resize. */
function followSize(opened: SmallWindow): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    clearTimeout(timer);
    timer = setTimeout(() => storeSize(opened), SIZE_SETTLES_MS);
  };
  opened.win.addEventListener("resize", settle);
  settle();
}

/** Lists a chat that shows in a window, in the place of the one the window showed `before`. */
function listChat(chat: ChatRef, before: ChatRef | null): void {
  const { chats } = useChatWindowsStore.getState();
  const { workspaceId, conversationId } = chat;
  const replaced = before && chats.find((entry) => isChat(entry, before));
  if (chats.some((entry) => isChat(entry, chat))) {
    if (replaced) forgetChatWindow(replaced);
  } else if (replaced) {
    useChatWindowsStore.setState({
      chats: chats.map((entry) =>
        entry === replaced ? { ...entry, workspaceId, conversationId } : entry,
      ),
    });
  } else {
    useChatWindowsStore.setState({
      chats: [...chats, { workspaceId, conversationId, ...DEFAULT_SIZE }],
    });
  }
}

useSmallWindowsStore.subscribe(({ windows }, previous) => {
  for (const opened of windows) {
    const before = previous.windows.find(({ id }) => id === opened.id)?.content;
    if (opened.content.kind !== "chat" || opened.content === before) continue;
    listChat(opened.content, before?.kind === "chat" ? before : null);
    if (!before) followSize(opened);
  }
});
