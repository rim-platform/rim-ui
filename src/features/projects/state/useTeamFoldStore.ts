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
}

/** Keeps only the entries of a stored fold map that are `true`. */
function storedFolds(value: unknown): Record<string, true> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(([, folded]) => folded === true),
  ) as Record<string, true>;
}

/** Which teams the person folded on their projects' pages, on this device; open by default. */
export const useTeamFoldStore = create<TeamFoldState>()(
  persist(
    (set) => ({
      folded: {},
      toggle: (key) =>
        set((state) => {
          const folded = { ...state.folded };
          if (folded[key]) delete folded[key];
          else folded[key] = true;
          return { folded };
        }),
    }),
    {
      name: "rim-team-folds",
      partialize: (state) => ({ folded: state.folded }),
      merge: (stored, current) => ({
        ...current,
        folded: storedFolds((stored as { folded?: unknown } | null | undefined)?.folded),
      }),
    },
  ),
);
