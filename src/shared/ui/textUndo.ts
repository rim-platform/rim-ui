import { onAppWindow } from "../utils/appWindows";
import { isElement, isSelect } from "../utils/realm";
import { isTextEntry } from "./focusNavigation";

/**
 * The editing command a key press asks a text field for: `undo` for Ctrl+Z, `redo` for
 * Ctrl+Shift+Z and Ctrl+Y, `null` for any other key.
 */
export function undoCommandFor(
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">,
): "undo" | "redo" | null {
  if (!event.ctrlKey || event.metaKey || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && !event.shiftKey) return "redo";
  return null;
}

/** Runs undo or redo in the text field the key was pressed in, when nothing else took the key. */
function onKeyDown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.isComposing) return;
  const command = undoCommandFor(event);
  if (command === null) return;
  const target = event.target;
  if (!isElement(target) || isSelect(target)) return;
  if (!isTextEntry(target)) return;
  event.preventDefault();
  target.ownerDocument.execCommand(command);
}

/**
 * Makes Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y undo and redo in the text fields of every RIM window.
 * WebKitGTK, the Linux desktop app's webview, gives text fields copy, paste and select all on
 * their keys but not undo and redo, although it keeps their history.
 *
 * @returns A function that removes the listeners.
 */
export function installTextUndoKeys(): () => void {
  return onAppWindow(({ win }) => {
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  });
}
