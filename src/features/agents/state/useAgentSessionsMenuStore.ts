import { create } from "zustand";

interface AgentSessionsMenuState {
  /** Whether the menu of agent sessions is open under the top bar. */
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
}

/** Whether the top bar's menu of agent sessions is open; kept in memory only. */
export const useAgentSessionsMenuStore = create<AgentSessionsMenuState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((state) => ({ open: !state.open })),
}));
