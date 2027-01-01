/** What giving an agent session or a chat a window of its own is called, and where it is offered. */

import { detectPlatform } from "../../../core/runtime/runtime";

/** What opening something in a window of its own is called. */
export const OPEN_IN_NEW_WINDOW = "Open in new window";

/** What bringing that window forward is called. */
export const SHOW_WINDOW = "Show window";

/** What closing that window, to go on in the main one, is called. */
export const BRING_BACK = "Bring it back here";

/** What a list says of something that is in a window of its own. */
export const IN_OWN_WINDOW = "in its own window";

/** Whether this app can open windows besides the main one: the desktop app only. */
export function canOpenWindows(): boolean {
  return detectPlatform() === "desktop";
}
