/** Opens and closes small windows in tests, over the desktop app of `fakeDesktopWindows`. */

import { act } from "@testing-library/react";
import { vi } from "vitest";

import { closeAllSmallWindows } from "../features/windows/runtime/smallWindows";
import {
  useSmallWindowsStore,
  type SmallWindow,
} from "../features/windows/state/useSmallWindowsStore";
import { appWindows, setActiveWindow } from "../shared/utils/appWindows";
import { asked, forgetDesktopWindows, labels } from "./fakeDesktopWindows";
import { otherWindow, removeOtherWindows } from "./otherWindow";

/** Lets the page open small windows; the returned mock is `window.open`. */
export function allowSmallWindows() {
  return vi.spyOn(window, "open").mockImplementation((url) => {
    const label = String(url).split("#")[1].split(":")[0];
    labels.add(label);
    return otherWindow();
  });
}

/** The only small window open. */
export function onlySmallWindow(): SmallWindow {
  const { windows } = useSmallWindowsStore.getState();
  if (windows.length !== 1) throw new Error(`${windows.length} small windows are open`);
  return windows[0];
}

/** The only small window, once the desktop app gave it focus; what was asked until then is forgotten. */
export async function openedSmallWindow(): Promise<SmallWindow> {
  const opened = onlySmallWindow();
  await vi.waitFor(() => {
    if (!asked.includes(`${opened.id} setFocus`)) throw new Error("it has no focus yet");
  });
  asked.length = 0;
  return opened;
}

/** Moves the system's focus to `win`, one of the app's windows. */
export function goToWindow(win: Window): void {
  for (const other of appWindows()) {
    vi.spyOn(other.win.document, "hasFocus").mockReturnValue(other.win === win);
    vi.spyOn(other.win.document, "visibilityState", "get").mockReturnValue("visible");
  }
  act(() => void win.dispatchEvent(new Event("focus")));
}

/** Closes what a test left open. */
export function resetSmallWindows(): void {
  act(() => closeAllSmallWindows());
  setActiveWindow(null);
  removeOtherWindows();
  forgetDesktopWindows();
}
