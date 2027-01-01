import { afterEach, describe, expect, it, vi } from "vitest";

import { otherWindow, removeOtherWindows } from "../../test/otherWindow";
import {
  activeAppWindow,
  activeWindowId,
  anyAppWindowVisible,
  appWindows,
  onAppWindow,
  onAppWindowsVisible,
  registerAppWindow,
  setActiveWindow,
} from "./appWindows";
import { mainWindowHasFocus, windowHasFocus } from "./windowFocus";

const undo: (() => void)[] = [];

/** Opens and registers a small window, without focus unless `focused`. */
function open(id: string, focused = false) {
  const win = otherWindow();
  const hasFocus = vi.spyOn(win.document, "hasFocus").mockReturnValue(focused);
  vi.spyOn(win.document, "visibilityState", "get").mockReturnValue("visible");
  const close = registerAppWindow(id, win);
  undo.push(close);
  return { win, close, hasFocus };
}

afterEach(() => {
  for (const step of undo.splice(0)) step();
  setActiveWindow(null);
  removeOtherWindows();
  vi.restoreAllMocks();
});

describe("the registry of RIM's windows", () => {
  it("holds the main window, then the small ones while they are open", () => {
    const { win, close } = open("small-1");
    expect(appWindows().map(({ id }) => id)).toEqual([null, "small-1"]);
    expect(appWindows()[1].win).toBe(win);
    close();
    expect(appWindows()).toHaveLength(1);
  });

  it("calls back for the windows open now and later, and undoes each once", () => {
    const first = open("small-1");
    const gone = vi.fn();
    const seen = vi.fn(
      ({ id }: { id: string | null }) =>
        () =>
          gone(id),
    );
    const stop = onAppWindow(seen);
    open("small-2");
    expect(seen.mock.calls.map(([appWindow]) => appWindow.id)).toEqual([
      null,
      "small-1",
      "small-2",
    ]);
    first.close();
    expect(gone.mock.calls).toEqual([["small-1"]]);
    stop();
    expect(gone.mock.calls).toEqual([["small-1"], [null], ["small-2"]]);
    open("small-3");
    expect(seen).toHaveBeenCalledTimes(3);
  });
});

describe("the active window", () => {
  it("is the main one at start", () => {
    expect(activeWindowId()).toBeNull();
    expect(activeAppWindow().win).toBe(window);
  });

  it("is the window last focused", () => {
    const { win } = open("small-1");
    win.dispatchEvent(new Event("focus"));
    expect(activeWindowId()).toBe("small-1");
    expect(activeAppWindow().win).toBe(win);
    window.dispatchEvent(new Event("focus"));
    expect(activeWindowId()).toBeNull();
  });

  it("is a window that has focus as it opens", () => {
    open("small-1", true);
    expect(activeWindowId()).toBe("small-1");
  });

  it("follows a press and a key", () => {
    const { win } = open("small-1");
    win.document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(activeWindowId()).toBe("small-1");
    document.body.dispatchEvent(new Event("keydown", { bubbles: true }));
    expect(activeWindowId()).toBeNull();
  });

  it("is the window whose frame took focus without an event of its own", () => {
    vi.useFakeTimers();
    try {
      const { win, hasFocus } = open("small-1", true);
      hasFocus.mockReturnValue(false);
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
      win.dispatchEvent(new Event("blur"));
      vi.runOnlyPendingTimers();
      expect(activeWindowId()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("is the main one again when the active one closes", () => {
    const { win, close } = open("small-1");
    win.dispatchEvent(new Event("focus"));
    close();
    expect(activeWindowId()).toBeNull();
  });

  it("is never a window that is not open", () => {
    setActiveWindow("small-9");
    expect(activeWindowId()).toBeNull();
  });
});

describe("windowHasFocus with two windows", () => {
  it("is true while either has focus, and tells the main one apart", () => {
    const main = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const { hasFocus } = open("small-1");
    expect([windowHasFocus(), mainWindowHasFocus()]).toEqual([false, false]);
    hasFocus.mockReturnValue(true);
    expect([windowHasFocus(), mainWindowHasFocus()]).toEqual([true, false]);
    hasFocus.mockReturnValue(false);
    main.mockReturnValue(true);
    expect([windowHasFocus(), mainWindowHasFocus()]).toEqual([true, true]);
  });
});

describe("whether any of RIM's windows is visible", () => {
  function show(win: Window, state: DocumentVisibilityState) {
    vi.spyOn(win.document, "visibilityState", "get").mockReturnValue(state);
    win.document.dispatchEvent(new Event("visibilitychange"));
  }

  it("is told as the first one shows and the last one hides or closes", () => {
    show(window, "visible");
    const told = vi.fn();
    const stop = onAppWindowsVisible(told);
    const { win, close } = open("small-1");

    show(window, "hidden");
    expect(anyAppWindowVisible()).toBe(true);
    expect(told).not.toHaveBeenCalled();

    show(win, "hidden");
    show(win, "visible");
    close();
    expect(anyAppWindowVisible()).toBe(false);
    // One that opens while the main window is hidden.
    open("small-2");
    expect(told.mock.calls).toEqual([[false], [true], [false], [true]]);

    stop();
    show(window, "visible");
    show(window, "hidden");
    expect(told).toHaveBeenCalledTimes(4);
  });
});
