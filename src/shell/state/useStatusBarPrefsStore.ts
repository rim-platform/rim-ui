import { create } from "zustand";
import { persist } from "zustand/middleware";

interface StatusBarPrefsState {
  /** Whether the status bar always shows NAVIGATE or COMPOSE and the shortcut context. */
  showKeyboardStatus: boolean;
  setShowKeyboardStatus: (show: boolean) => void;
}

/** What the status bar shows beyond the connection, kept on this device. */
export const useStatusBarPrefsStore = create<StatusBarPrefsState>()(
  persist(
    (set) => ({
      showKeyboardStatus: false,
      setShowKeyboardStatus: (show) => set({ showKeyboardStatus: show }),
    }),
    {
      name: "rim:status-bar",
      partialize: (s) => ({ showKeyboardStatus: s.showKeyboardStatus }),
    },
  ),
);
