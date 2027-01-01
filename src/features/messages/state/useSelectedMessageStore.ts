import { create } from "zustand";

/** The message selected in a conversation's message list. */
export interface SelectedMessage {
  workspaceId: string;
  conversationId: string;
  messageId: string;
}

/**
 * What the commands that act on the selected message do, as the message list on screen does
 * them for its own messages.
 */
export interface SelectedMessageActions {
  /** The conversation the list shows. */
  conversationId: string;
  /** The text of a message as the list shows it, or `null` when the list does not hold it. */
  textOf: (messageId: string) => string | null;
  /** Starts a reply quoted above the composer; `false` where the person cannot reply. */
  reply: (messageId: string) => boolean;
  /** Starts editing the message in place; `false` when it is not the person's own. */
  edit: (messageId: string) => boolean;
  /** Opens the report dialog for the message; `false` when it is the person's own. */
  report: (messageId: string) => boolean;
  /** Opens the forward dialog for the message; `false` when it is not one to forward. */
  forward: (messageId: string) => boolean;
  /**
   * Opens the dialog that deletes the message's failed attachments; `false` when it has none.
   */
  deleteAttachment: (messageId: string) => boolean;
  /**
   * Moves the selection as the list's keys do; `false` when the list has nothing to move to.
   */
  select: (target: MessageSelectionTarget) => boolean;
  /** Folds or unfolds the message's tall text; `false` when it does not fold. */
  toggleFold: (messageId: string) => boolean;
}

/** Where the list's selection moves to. */
export type MessageSelectionTarget = "next" | "previous" | "first" | "last";

interface SelectedMessageState {
  /** The selected message of each conversation whose message list has one, by its id. */
  selections: Readonly<Record<string, SelectedMessage>>;
  /** What the message list of each conversation on screen does, by its id. */
  actions: Readonly<Record<string, SelectedMessageActions>>;
  select: (selection: SelectedMessage) => void;
  /** Drops the selection in a conversation, or every selection without one. */
  clear: (conversationId?: string) => void;
  /**
   * Notes what a conversation's message list does, while it is mounted.
   *
   * @returns A function that takes it back, unless another list replaced it.
   */
  setActions: (actions: SelectedMessageActions) => () => void;
}

function without<T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> {
  const { [key]: _gone, ...rest } = record;
  return rest;
}

/**
 * The message lists' selections, shared with the commands that run outside React: keybinds, the
 * palette, quick boxes and the message box read them through the command context.
 */
export const useSelectedMessageStore = create<SelectedMessageState>((set) => ({
  selections: {},
  actions: {},
  select: (selection) =>
    set((s) => {
      const { conversationId } = selection;
      const current = s.selections[conversationId];
      return current?.messageId === selection.messageId &&
        current.workspaceId === selection.workspaceId
        ? s
        : { selections: { ...s.selections, [conversationId]: selection } };
    }),
  clear: (conversationId) =>
    set((s) => {
      if (conversationId === undefined) return { selections: {} };
      return conversationId in s.selections
        ? { selections: without(s.selections, conversationId) }
        : s;
    }),
  setActions: (actions) => {
    const { conversationId } = actions;
    set((s) => ({ actions: { ...s.actions, [conversationId]: actions } }));
    return () =>
      set((s) =>
        s.actions[conversationId] === actions ? { actions: without(s.actions, conversationId) } : s,
      );
  },
}));
