/**
 * The RIM windows this page draws in: the main one, and each small window it opened. The active
 * one is the window the person used last, which is where toasts show and what commands act on.
 */

import { useSyncExternalStore } from "react";

/** One of RIM's windows. */
export interface AppWindow {
  /** The small window's id, or `null` for the main window. */
  id: string | null;
  win: Window;
}

/** Called with a window; what it returns runs when that window goes away. */
type AppWindowCallback = (appWindow: AppWindow) => (() => void) | void;

interface Registered extends AppWindow {
  cleanups: Map<AppWindowCallback, () => void>;
}

const MAIN: Registered = { id: null, win: window, cleanups: new Map() };

const open = new Map<string | null, Registered>([[null, MAIN]]);
const callbacks = new Set<AppWindowCallback>();
const activeListeners = new Set<() => void>();
let activeId: string | null = null;

function tell(callback: AppWindowCallback, entry: Registered): void {
  const cleanup = callback({ id: entry.id, win: entry.win });
  if (cleanup) entry.cleanups.set(callback, cleanup);
}

/** Every open window, the main one first. */
export function appWindows(): readonly AppWindow[] {
  return [...open.values()];
}

/**
 * Makes an open window the active one, before the system has given it focus.
 *
 * @param id - The window's id, or `null` for the main window.
 */
export function setActiveWindow(id: string | null): void {
  if (activeId === id || !open.has(id)) return;
  activeId = id;
  for (const listener of [...activeListeners]) listener();
}

/** The id of the window the person used last, or `null` for the main window. */
export function activeWindowId(): string | null {
  return activeId;
}

/** The window the person used last. */
export function activeAppWindow(): AppWindow {
  return open.get(activeId) ?? MAIN;
}

function subscribeActive(listener: () => void): () => void {
  activeListeners.add(listener);
  return () => activeListeners.delete(listener);
}

/** {@link activeWindowId}, rendering again when it changes. */
export function useActiveWindowId(): string | null {
  return useSyncExternalStore(subscribeActive, activeWindowId);
}

/**
 * The window that is visible and has focus. A window hidden to the tray may still report focus,
 * so focus alone does not say it.
 */
export function focusedAppWindow(): AppWindow | null {
  for (const entry of open.values()) {
    const doc = entry.win.document as Document | null;
    if (doc?.visibilityState === "visible" && doc.hasFocus()) return entry;
  }
  return null;
}

/** Whether any of RIM's windows is visible, so neither minimized nor hidden to the tray. */
export function anyAppWindowVisible(): boolean {
  return [...open.values()].some(({ win }) => {
    const doc = win.document as Document | null;
    return doc !== null && doc.visibilityState !== "hidden";
  });
}

/** Makes a window the active one whenever it takes focus, or a press or a key. */
function followFocus({ id, win }: AppWindow): () => void {
  const activate = () => setActiveWindow(id);
  // A frame inside a window takes focus without a focus event on the window itself.
  const settle = () => {
    setTimeout(() => {
      const focused = focusedAppWindow();
      if (focused) setActiveWindow(focused.id);
    }, 0);
  };
  win.addEventListener("focus", activate);
  win.addEventListener("pointerdown", activate, true);
  win.addEventListener("keydown", activate, true);
  win.addEventListener("blur", settle);
  return () => {
    win.removeEventListener("focus", activate);
    win.removeEventListener("pointerdown", activate, true);
    win.removeEventListener("keydown", activate, true);
    win.removeEventListener("blur", settle);
  };
}

/**
 * Calls `callback` for every open window, and for each one opened later.
 *
 * @param callback - May return a function that undoes what it did; it runs when that window goes
 *   away or the returned function is called.
 * @returns A function that stops it and undoes it in every window.
 */
export function onAppWindow(callback: AppWindowCallback): () => void {
  callbacks.add(callback);
  for (const entry of [...open.values()]) tell(callback, entry);
  return () => {
    callbacks.delete(callback);
    for (const entry of open.values()) {
      entry.cleanups.get(callback)?.();
      entry.cleanups.delete(callback);
    }
  };
}

/**
 * Adds a small window that opened.
 *
 * @returns A function that takes it out again; the main window is then the active one if this
 *   one was.
 */
export function registerAppWindow(id: string, win: Window): () => void {
  const entry: Registered = { id, win, cleanups: new Map() };
  open.set(id, entry);
  for (const callback of [...callbacks]) tell(callback, entry);
  if (win.document.hasFocus()) setActiveWindow(id);
  return () => {
    if (open.get(id) !== entry) return;
    if (activeId === id) setActiveWindow(null);
    open.delete(id);
    for (const cleanup of entry.cleanups.values()) cleanup();
    entry.cleanups.clear();
  };
}

/**
 * Follows {@link anyAppWindowVisible}.
 *
 * @param listener - Called with the new answer each time it changes, also as a window opens or
 *   closes.
 * @returns A function that stops it.
 */
export function onAppWindowsVisible(listener: (visible: boolean) => void): () => void {
  let visible = anyAppWindowVisible();
  let stopped = false;
  const check = () => {
    const now = anyAppWindowVisible();
    if (stopped || now === visible) return;
    visible = now;
    listener(now);
  };
  const stop = onAppWindow(({ win }) => {
    const doc = win.document;
    doc.addEventListener("visibilitychange", check);
    check();
    return () => {
      doc.removeEventListener("visibilitychange", check);
      check();
    };
  });
  return () => {
    stopped = true;
    stop();
  };
}

onAppWindow(followFocus);
