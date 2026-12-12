import { create } from "zustand";

interface SettingsSearchState {
  /** Counts the requests to put the cursor in the Settings search field. */
  focusRequest: number;
  requestFocus: () => void;
}

/** Lets a command or the page ask the Settings search field to take focus. */
export const useSettingsSearchStore = create<SettingsSearchState>((set) => ({
  focusRequest: 0,
  requestFocus: () => set((state) => ({ focusRequest: state.focusRequest + 1 })),
}));
