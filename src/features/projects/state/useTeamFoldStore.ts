import { create } from "zustand";
import { persist } from "zustand/middleware";

/** The key a team's fold state is kept under. */
export function teamFoldKey(projectId: string, teamId: string): string {
  return `${projectId}\u0000${teamId}`;
}

interface TeamFoldState {
  /** The teams the person folded on the project page, keyed by {@link teamFoldKey}. */
  folded: Record<string, true>;
  /** Folds the team with `key` when it is open, and opens it when it is folded. */
  toggle: (key: string) => void;
  /** The teams whose Past workers the person opened, keyed by {@link teamFoldKey}. */
  pastOpen: Record<string, true>;
  /** Opens the Past workers of the team with `key` when they are folded, and folds them when open. */
  togglePast: (key: string) => void;
}

/** Keeps only the entries of a stored fold map that are `true`. */
function storedFolds(value: unknown): Record<string, true> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(([, folded]) => folded === true),
  ) as Record<string, true>;
}

/** `map` with `key` taken away when it is there, and added when it is not. */
function flipped(map: Record<string, true>, key: string): Record<string, true> {
  const next = { ...map };
  if (next[key]) delete next[key];
  else next[key] = true;
  return next;
}

/**
 * Which teams the person folded on their projects' pages, open by default, and whose Past workers
 * they opened, folded by default; on this device.
 */
export const useTeamFoldStore = create<TeamFoldState>()(
  persist(
    (set) => ({
      folded: {},
      toggle: (key) => set((state) => ({ folded: flipped(state.folded, key) })),
      pastOpen: {},
      togglePast: (key) => set((state) => ({ pastOpen: flipped(state.pastOpen, key) })),
    }),
    {
      name: "rim-team-folds",
      partialize: (state) => ({ folded: state.folded, pastOpen: state.pastOpen }),
      merge: (stored, current) => {
        const kept = stored as { folded?: unknown; pastOpen?: unknown } | null | undefined;
        return {
          ...current,
          folded: storedFolds(kept?.folded),
          pastOpen: storedFolds(kept?.pastOpen),
        };
      },
    },
  ),
);
