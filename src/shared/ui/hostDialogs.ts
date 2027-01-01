import { useSyncExternalStore } from "react";

/**
 * How many host dialogs are open in each RIM window. While one is open in the main window, plugin
 * frames turn `inert`, so a plugin can neither click through nor draw focus away from it; keybinds
 * of a window, and typing to the main window's composer, wait for its dialogs.
 */
const openDialogs = new Map<Window, number>();
const listeners = new Set<() => void>();

function change(win: Window, by: number): void {
  const count = (openDialogs.get(win) ?? 0) + by;
  if (count > 0) openDialogs.set(win, count);
  else openDialogs.delete(win);
  for (const listener of listeners) listener();
}

/**
 * Count a dialog as open until the returned function is called.
 *
 * @param win - The window the dialog is in; the main one when left out.
 */
export function trackOpenDialog(win: Window = window): () => void {
  change(win, 1);
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    change(win, -1);
  };
}

/** True while any host dialog is open in `win`, the main window when left out. */
export function hostDialogOpen(win: Window = window): boolean {
  return openDialogs.has(win);
}

export function subscribeHostDialogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True while any host dialog is open in the main window. */
export function useHostDialogOpen(): boolean {
  return useSyncExternalStore(subscribeHostDialogs, () => hostDialogOpen());
}
