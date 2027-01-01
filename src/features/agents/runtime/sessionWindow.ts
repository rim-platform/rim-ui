/** Which agent sessions have a small window of their own. */

import { useSmallWindowsStore } from "../../windows/state/useSmallWindowsStore";
import { focusSmallWindow, smallWindowOf, windowShowing } from "../../windows/runtime/smallWindows";

/** What a list says of a session that is in a window of its own. */
export const IN_OWN_WINDOW = "in its own window";

/** The id of the small window the session with `key` is in, or `null`. */
export function sessionWindowOf(key: string): string | null {
  return smallWindowOf({ kind: "agent-session", key })?.id ?? null;
}

/** {@link sessionWindowOf}, rendering again when it changes. */
export function useSessionWindow(key: string): string | null {
  return useSmallWindowsStore(
    (s) => windowShowing(s.windows, { kind: "agent-session", key })?.id ?? null,
  );
}

/**
 * Brings the small window of the session with `key` forward.
 *
 * @returns Whether it has one.
 */
export function focusSessionWindow(key: string): boolean {
  const id = sessionWindowOf(key);
  if (id === null) return false;
  focusSmallWindow(id);
  return true;
}
