import { create } from "zustand";

/** What the start dialog begins with when it opens for a project. */
export interface AgentSessionStart {
  projectId: string;
  /** The agent program chosen first, or `null` for the first usable one. */
  profileId: string | null;
  /** The folder chosen first, or `null` for the program's default folder. */
  folder: string | null;
}

interface StartAgentSessionState {
  /** Whether the start dialog is open. */
  open: boolean;
  /** What runs with the new session's key once the dialog starts one, or `null`. */
  onStarted: ((key: string) => void) | null;
  /** The project and starting choice the dialog opened for, or `null`. */
  start: AgentSessionStart | null;
  show: () => void;
  /**
   * Opens the dialog for a session in a project, with `start` as its starting choice, and runs
   * `onStarted`, when given, with the key of the session it starts.
   */
  showFor: (start: AgentSessionStart, onStarted?: (key: string) => void) => void;
  /** Opens the dialog, and runs `onStarted` with the key of the session it starts. */
  showThen: (onStarted: (key: string) => void) => void;
  close: () => void;
}

/** Whether the dialog that starts an agent session is open. */
export const useStartAgentSessionStore = create<StartAgentSessionState>((set) => ({
  open: false,
  onStarted: null,
  start: null,
  show: () => set({ open: true, onStarted: null, start: null }),
  showFor: (start, onStarted) => set({ open: true, onStarted: onStarted ?? null, start }),
  showThen: (onStarted) => set({ open: true, onStarted, start: null }),
  close: () => set({ open: false, onStarted: null, start: null }),
}));
