import { create } from "zustand";
import { PresenceStatus } from "../../../core/graphql/generated/schema-types";

export { PresenceStatus };

interface PresenceState {
  presenceMap: Record<string, PresenceStatus>; // userId -> status
  /** The space whose list or event last set each person's status, by user id. */
  sourceOf: Record<string, string>;
  /** The user this client is signed in as, once it has said its own status. */
  selfId: string | null;
  /**
   * Sets one person's status.
   *
   * @param spaceId - The space whose event reported it, when known.
   */
  setPresence: (userId: string, status: PresenceStatus, spaceId?: string) => void;
  /**
   * Takes a space's presence list as the truth: each listed person gets their status, and anyone
   * shown online or away who is missing from it becomes offline. A status this client kept while
   * the space was closed may be stale, since its events stop when no window shows it.
   *
   * @param spaceId - The space the list is for.
   * @param entries - The server's list for that space.
   * @param keepFrom - The spaces whose events arrive too, such as the direct space: someone one
   *   of them last reported keeps their status when this list leaves them out.
   */
  setFromList: (
    spaceId: string,
    entries: { userId: string; status: PresenceStatus }[],
    keepFrom?: readonly string[],
  ) => void;
  /** This client's own status, which the server's list and events never override. */
  setSelf: (userId: string, status: PresenceStatus) => void;
}

export const usePresenceStore = create<PresenceState>((set) => ({
  presenceMap: {},
  sourceOf: {},
  selfId: null,
  setPresence: (userId, status, spaceId) =>
    set((state) =>
      userId === state.selfId
        ? state
        : {
            presenceMap: { ...state.presenceMap, [userId]: status },
            sourceOf: spaceId ? { ...state.sourceOf, [userId]: spaceId } : state.sourceOf,
          },
    ),
  setFromList: (spaceId, entries, keepFrom = []) =>
    set((state) => {
      const presenceMap = { ...state.presenceMap };
      const sourceOf = { ...state.sourceOf };
      const listed = new Set<string>();
      for (const entry of entries) {
        if (entry.userId === state.selfId) continue;
        listed.add(entry.userId);
        presenceMap[entry.userId] = entry.status;
        sourceOf[entry.userId] = spaceId;
      }
      const kept = new Set(keepFrom);
      kept.delete(spaceId);
      for (const [userId, status] of Object.entries(presenceMap)) {
        if (userId === state.selfId || listed.has(userId)) continue;
        if (status === PresenceStatus.OFFLINE) continue;
        if (kept.has(sourceOf[userId])) continue;
        presenceMap[userId] = PresenceStatus.OFFLINE;
        sourceOf[userId] = spaceId;
      }
      return { presenceMap, sourceOf };
    }),
  setSelf: (userId, status) =>
    set((state) =>
      state.selfId === userId && state.presenceMap[userId] === status
        ? state
        : { selfId: userId, presenceMap: { ...state.presenceMap, [userId]: status } },
    ),
}));
