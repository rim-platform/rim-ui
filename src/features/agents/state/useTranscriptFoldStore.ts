import { create } from "zustand";

interface TranscriptFoldState {
  /** The folded action groups the person opened, keyed `${sessionKey}:${groupId}`. */
  open: Record<string, true>;
  toggle: (key: string) => void;
}

/** Which folded action groups of the agent sessions are open; kept while the app runs only. */
export const useTranscriptFoldStore = create<TranscriptFoldState>((set) => ({
  open: {},
  toggle: (key) =>
    set((state) => {
      const next = { ...state.open };
      if (next[key]) delete next[key];
      else next[key] = true;
      return { open: next };
    }),
}));
