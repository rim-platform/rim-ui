import { useSyncExternalStore } from "react";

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

  const next = [...ids];
  if (next.length !== current.length || next.some((id, i) => id !== current[i])) current = next;
  return current;
}

/** Calls `listener` whenever {@link liveWorkspaces} may have changed. */
function subscribe(listener: () => void): () => void {
  return useWorkspaceStore.subscribe(listener);
}

/** {@link liveWorkspaces}, rendering again when they change. */
export function useLiveWorkspaces(): readonly string[] {
  return useSyncExternalStore(subscribe, liveWorkspaces);
}
