import { useState } from "react";
import { create } from "zustand";

interface TranscriptFoldState {
  /** The folds the person opened, each keyed by its session and what it folds. */
  open: Record<string, true>;
  toggle: (key: string) => void;
  /** Opens a fold, which stays open when it is already. */
  unfold: (key: string) => void;
  clear: () => void;
}

/** Which folds of the agent sessions' transcripts are open; kept while the app runs only. */
export const useTranscriptFoldStore = create<TranscriptFoldState>((set) => ({
  open: {},
  toggle: (key) =>
    set((state) => {
      const next = { ...state.open };
      if (next[key]) delete next[key];
      else next[key] = true;
      return { open: next };
    }),
  unfold: (key) => set((state) => ({ open: { ...state.open, [key]: true } })),
  clear: () => set({ open: {} }),
}));

/**
 * Whether one fold is open, and what opens or closes it.
 *
 * @param key - What names the fold in the store; without one the state lasts as long as the
 *   component.
 */
export function useTranscriptFold(key?: string): [boolean, () => void] {
  const [local, setLocal] = useState(false);
  const stored = useTranscriptFoldStore((state) => key !== undefined && state.open[key] === true);
  const toggle = useTranscriptFoldStore((state) => state.toggle);
  return key === undefined ? [local, () => setLocal((open) => !open)] : [stored, () => toggle(key)];
}
