import { create } from "zustand";

import type { AgentSessionStatus, TranscriptItem } from "../acp/agentSession";

/** Where a session's transcript was left when it was not at the bottom. */
export interface KeptScroll {
  top: number;
  /** Whether Jump to latest showed. */
  behind: boolean;
  /** The transcript and status shown then, which tell whether more came since. */
  transcript: readonly TranscriptItem[];
  status: AgentSessionStatus;
}

/** What a session's page keeps while it is not shown. */
export interface SessionPage {
  /** The unsent prompt. */
  text: string;
  /** The cursor or selection in the prompt field, or `null` for its end. */
  selection: {
    start: number;
    end: number;
    direction: HTMLTextAreaElement["selectionDirection"];
  } | null;
  /** Where the transcript was scrolled to, or `null` when it follows the bottom. */
  scroll: KeptScroll | null;
  /** Whether the list of what runs in the background is hidden; only until nothing runs there. */
  backgroundHidden: boolean;
}

const EMPTY_PAGE: SessionPage = {
  text: "",
  selection: null,
  scroll: null,
  backgroundHidden: false,
};

interface SessionPageState {
  /** What each session's page keeps, by session key. */
  pages: Record<string, SessionPage>;
  /** Changes what the page of the session with `key` keeps. */
  keep: (key: string, patch: Partial<SessionPage>) => void;
  /** Drops what the pages of the sessions with `keys` kept. */
  forget: (keys: readonly string[]) => void;
  clear: () => void;
}

/** What the session pages keep while the app runs; never stored. */
export const useSessionPageStore = create<SessionPageState>((set) => ({
  pages: {},
  keep: (key, patch) =>
    set((state) => ({
      pages: { ...state.pages, [key]: { ...EMPTY_PAGE, ...state.pages[key], ...patch } },
    })),
  forget: (keys) =>
    set((state) => ({
      pages: Object.fromEntries(Object.entries(state.pages).filter(([key]) => !keys.includes(key))),
    })),
  clear: () => set({ pages: {} }),
}));
