import { create } from "zustand";

import { useAuthStore } from "../../auth/state/useAuthStore";

/** The dialogs an app command opens that no screen owns. */
export type AppDialog = "signOut" | "status" | "addWorkspace" | "profile";

/** A point in the window, in CSS pixels. */
export interface DialogPoint {
  x: number;
  y: number;
}

interface AppDialogState {
  dialog: AppDialog | null;
  /** The person whose profile card is open, while `dialog` is `profile`. */
  userId: string | null;
  /** The workspace that profile is of; the open one when `null`. */
  profileIn: string | null;
  /**
   * Where the status menu opens, next to the control it was chosen from; `null` opens it where
   * a command opens it.
   */
  statusAt: DialogPoint | null;
  /** Opens a dialog; a `profile` is the one of `userId` in `workspaceId`. */
  open: (dialog: AppDialog, userId?: string, workspaceId?: string | null) => void;
  /** Sets where the status menu opens next, before the control runs the command that opens it. */
  anchorStatus: (point: DialogPoint) => void;
  close: () => void;
}

/**
 * Which of {@link AppDialog} is open; the host in the app shell shows it. A dialog belongs to the
 * account it was opened for: signing out, or in as someone else, closes it.
 */
export const useAppDialogStore = create<AppDialogState>((set) => ({
  dialog: null,
  userId: null,
  profileIn: null,
  statusAt: null,
  open: (dialog, userId, workspaceId) =>
    set({ dialog, userId: userId ?? null, profileIn: workspaceId ?? null }),
  anchorStatus: (point) => set({ statusAt: point }),
  close: () => set({ dialog: null, userId: null, profileIn: null, statusAt: null }),
}));

useAuthStore.subscribe((state, previous) => {
  if (state.session?.userId !== previous.session?.userId) useAppDialogStore.getState().close();
});
