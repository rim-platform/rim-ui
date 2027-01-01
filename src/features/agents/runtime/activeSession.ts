import { shownSessionKey, useShellStore } from "../../../shell/state/useShellStore";
import { activeWindowId } from "../../../shared/utils/appWindows";
import { useSmallWindowsStore } from "../../windows/state/useSmallWindowsStore";

/**
 * The key of the agent session a command acts on: the one in the small window used last, else the
 * one whose page the main window shows, or `null` when it shows none.
 */
export function activeSessionKey(): string | null {
  const id = activeWindowId();
  if (id === null) return shownSessionKey(useShellStore.getState());
  const shown = useSmallWindowsStore.getState().windows.find((item) => item.id === id);
  return shown?.content.kind === "agent-session" ? shown.content.key : null;
}
