import { create } from "zustand";
import { persist } from "zustand/middleware";

interface InviteCardDismissState {
  /** Workspace id to `true` for each workspace whose Invite your team card was hidden. */
  dismissed: Record<string, true>;
  dismiss: (workspaceId: string) => void;
}

/** The workspaces on this device whose Invite your team card was hidden; it stays hidden there. */
export const useInviteCardDismissStore = create<InviteCardDismissState>()(
  persist(
    (set) => ({
      dismissed: {},
      dismiss: (workspaceId) =>
        set((state) => ({ dismissed: { ...state.dismissed, [workspaceId]: true } })),
    }),
    { name: "rim-invite-card-dismissals", version: 1 },
  ),
);
