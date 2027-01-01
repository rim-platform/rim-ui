import { create } from "zustand";

/** What a small window shows. */
export type SmallWindowContent =
  | { kind: "agent-session"; key: string }
  | { kind: "chat"; workspaceId: string; conversationId: string };

/** A small window this page opened and draws in. */
export interface SmallWindow {
  /** The window's label in the desktop app, `small-` and a number. */
  id: string;
  content: SmallWindowContent;
  win: Window;
  /** The element of the window's document its content is drawn in. */
  root: HTMLElement;
}

interface SmallWindowsState {
  /** The open small windows, in the order they opened. */
  windows: readonly SmallWindow[];
}

/** The small windows open now; never stored, as a page that loads again has lost them. */
export const useSmallWindowsStore = create<SmallWindowsState>(() => ({ windows: [] }));
