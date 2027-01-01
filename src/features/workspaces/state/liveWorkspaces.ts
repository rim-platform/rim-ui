import { useSyncExternalStore } from "react";

import { useSmallWindowsStore } from "../../windows/state/useSmallWindowsStore";
import { useWorkspaceStore } from "./useWorkspaceStore";

let current: readonly string[] = [];

/**
 * The live workspaces: those a RIM window shows something of, each once, the main window's first.
 * Their events, unread counts, mutes, presence and encryption are kept up to date. This account's
 * direct space is live besides, whether or not it is among them.
 *
 * @returns The workspace ids; the same array until they change.
 */
export function liveWorkspaces(): readonly string[] {
  const ids = new Set<string>();
  const open = useWorkspaceStore.getState().workspaceId;
  if (open) ids.add(open);
  for (const { content } of useSmallWindowsStore.getState().windows) {
    if (content.kind === "chat") ids.add(content.workspaceId);
  }

  const next = [...ids];
  if (next.length !== current.length || next.some((id, i) => id !== current[i])) current = next;
  return current;
}

/** Calls `listener` whenever {@link liveWorkspaces} may have changed. */
function subscribe(listener: () => void): () => void {
  const stops = [useWorkspaceStore.subscribe(listener), useSmallWindowsStore.subscribe(listener)];
  return () => stops.forEach((stop) => stop());
}

/** {@link liveWorkspaces}, rendering again when they change. */
export function useLiveWorkspaces(): readonly string[] {
  return useSyncExternalStore(subscribe, liveWorkspaces);
}
