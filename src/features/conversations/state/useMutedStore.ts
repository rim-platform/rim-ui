import { create } from "zustand";

interface MutedState {
  /** The muted conversations of every workspace whose list was read. */
  mutedIds: Set<string>;
  /** The workspace of each conversation in `mutedIds`, by conversation id. */
  spaceOf: Record<string, string>;
  isMuted: (conversationId: string) => boolean;
  mute: (workspaceId: string, conversationId: string) => void;
  unmute: (conversationId: string) => void;
  /** Takes `ids` as all the muted conversations of one workspace; the others' stay. */
  setMutedIds: (workspaceId: string, ids: readonly string[]) => void;
  /** Forgets every mute. */
  reset: () => void;
}

export const useMutedStore = create<MutedState>((set, get) => ({
  mutedIds: new Set(),
  spaceOf: {},
  isMuted: (conversationId) => get().mutedIds.has(conversationId),
  mute: (workspaceId, conversationId) =>
    set((state) => ({
      mutedIds: new Set(state.mutedIds).add(conversationId),
      spaceOf: { ...state.spaceOf, [conversationId]: workspaceId },
    })),
  unmute: (conversationId) =>
    set((state) => {
      const next = new Set(state.mutedIds);
      next.delete(conversationId);
      return { mutedIds: next };
    }),
  setMutedIds: (workspaceId, ids) =>
    set((state) => {
      const others = [...state.mutedIds].filter((id) => state.spaceOf[id] !== workspaceId);
      const spaceOf = Object.fromEntries(others.map((id) => [id, state.spaceOf[id]]));
      for (const id of ids) spaceOf[id] = workspaceId;
      return { mutedIds: new Set([...others, ...ids]), spaceOf };
    }),
  reset: () => set({ mutedIds: new Set(), spaceOf: {} }),
}));
