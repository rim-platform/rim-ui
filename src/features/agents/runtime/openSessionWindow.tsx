import { ExternalLink } from "lucide-react";

import type { DropdownMenuItem } from "../../../shared/ui/DropdownMenu";
import { openSmallWindow } from "../../windows/runtime/smallWindows";
import { canOpenWindows, OPEN_IN_NEW_WINDOW, SHOW_WINDOW } from "../../windows/runtime/windowWords";
import {
  agentSessionOf,
  isLiveStatus,
  useRunningAgentSessionsStore,
} from "../state/useAgentSessionsStore";
import { sessionWindowOf } from "./sessionWindow";

/**
 * Moves a session's page into a small window of its own, with focus in the prompt field of a
 * running session, or brings forward the window it is in.
 */
export function openSessionWindow(key: string): void {
  if (!openSmallWindow({ kind: "agent-session", key })) return;
  const session = agentSessionOf(key);
  if (session && isLiveStatus(session.status)) {
    useRunningAgentSessionsStore.setState({ focusComposerKey: key });
  }
}

/**
 * The right-click items of a session's row, none off the desktop app.
 *
 * @param key - The session's key.
 * @param open - Opens it in a window of its own.
 */
export function sessionWindowItems(
  key: string,
  open: () => void = () => openSessionWindow(key),
): DropdownMenuItem[] {
  if (!canOpenWindows()) return [];
  return [
    {
      id: "session-window",
      label: sessionWindowOf(key) === null ? OPEN_IN_NEW_WINDOW : SHOW_WINDOW,
      icon: <ExternalLink aria-hidden className="h-4 w-4" />,
      onSelect: open,
    },
  ];
}
