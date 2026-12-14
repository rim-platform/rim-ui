import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { registerSealedStore, sealedStateStorage } from "../../../core/accountVault/sealedStorage";

interface InviteCardDismissState {
  /** Workspace id to `true` for each workspace whose Invite your team card was hidden. */
  dismissed: Record<string, true>;
  dismiss: (workspaceId: string) => void;
}

/**
 * The workspaces whose Invite your team card the account hid; it stays hidden there. Kept per
 * account under the account vault.
 */
export const useInviteCardDismissStore = create<InviteCardDismissState>()(
  persist(
    (set) => ({
      dismissed: {},
      dismiss: (workspaceId) =>
        set((state) => ({ dismissed: { ...state.dismissed, [workspaceId]: true } })),
    }),
    {
      name: "rim-invite-card-dismissed",
      partialize: (state) => ({ dismissed: state.dismissed }),
      storage: createJSONStorage(() => sealedStateStorage),
      skipHydration: true,
    },
  ),
);
registerSealedStore(useInviteCardDismissStore);

// Removes the unsealed device-wide entry this list was kept in under its old name.
try {
  globalThis.localStorage?.removeItem("rim-invite-card-dismissals");
} catch {
  // Storage that can't be reached has nothing to remove.
}
