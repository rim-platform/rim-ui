import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { registerSealedStore, sealedStateStorage } from "../../../core/accountVault/sealedStorage";

interface AgentSessionDisplayState {
  /** Whether the sessions list shows how much of its context a running session uses. */
  showListContext: boolean;
  /** Whether a session shows the cost its agent reports. */
  showCost: boolean;
  /** Whether a session shows the plan limits its agent reports. */
  showPlanLimits: boolean;
  setShowListContext: (value: boolean) => void;
  setShowCost: (value: boolean) => void;
  setShowPlanLimits: (value: boolean) => void;
}

/** @returns `value` when it is a boolean, else `fallback`. */
function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** How agent sessions are shown on this device, sealed under the account vault. */
export const useAgentSessionDisplayStore = create<AgentSessionDisplayState>()(
  persist(
    (set) => ({
      showListContext: true,
      showCost: false,
      showPlanLimits: true,
      setShowListContext: (showListContext) => set({ showListContext }),
      setShowCost: (showCost) => set({ showCost }),
      setShowPlanLimits: (showPlanLimits) => set({ showPlanLimits }),
    }),
    {
      name: "rim-agent-session-display",
      storage: createJSONStorage(() => sealedStateStorage),
      skipHydration: true,
      merge: (stored, current) => {
        const saved = (stored ?? {}) as Partial<Record<keyof AgentSessionDisplayState, unknown>>;
        return {
          ...current,
          showListContext: boolOr(saved.showListContext, current.showListContext),
          showCost: boolOr(saved.showCost, current.showCost),
          showPlanLimits: boolOr(saved.showPlanLimits, current.showPlanLimits),
        };
      },
    },
  ),
);
registerSealedStore(useAgentSessionDisplayStore);
