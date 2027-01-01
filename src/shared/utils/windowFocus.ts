import { focusedAppWindow } from "./appWindows";

/** Whether the person is at RIM: one of its windows has focus and is not hidden. */
export function windowHasFocus(): boolean {
  return focusedAppWindow() !== null;
}

/** Whether the person is at the main window: it has focus and is not hidden. */
export function mainWindowHasFocus(): boolean {
  return focusedAppWindow()?.id === null;
}
