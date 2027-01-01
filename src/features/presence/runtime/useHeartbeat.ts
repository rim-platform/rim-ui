import { useEffect, useRef } from "react";
import { gql } from "graphql-request";

import { graphqlClient } from "../../../core/graphql/client";
import { PresenceStatus } from "../../../core/graphql/generated/schema-types";
import { anyAppWindowVisible, onAppWindowsVisible } from "../../../shared/utils/appWindows";
import { hostOf, isDirectSpace } from "../../relay/state/useRelayStore";
import { usePresenceStore } from "../state/usePresenceStore";

const HEARTBEAT_MUTATION = gql`
  mutation Heartbeat($input: HeartbeatInput!) {
    heartbeat(input: $input)
  }
`;

/** How often a server hears from this client while nothing changes. */
const BEAT_MS = 30_000;

/** How long after a person's last heartbeat a server drops any other of theirs. */
const GAP_MS = 10_000;

/** How often this client looks whether a heartbeat is due: a little over the gap. */
const CHECK_MS = 11_000;

/** What one server was told. */
interface ServerBeats {
  /** When the last heartbeat went out, or the server last changed this person's status itself. */
  sentAt: number;
  /** The status it was sent, or `null` when the server may have another. */
  status: PresenceStatus | null;
  /** When each live workspace there was last named in a heartbeat. */
  namedAt: Map<string, number>;
}

/** The server each of `workspaceIds` is on, `null` for the connected one, with its workspaces. */
function byServer(workspaceIds: readonly string[]): Map<string | null, string[]> {
  const servers = new Map<string | null, string[]>();
  for (const id of workspaceIds) {
    const server = hostOf(id) ?? null;
    servers.set(server, [...(servers.get(server) ?? []), id]);
  }
  return servers;
}

/**
 * Forgets the workspaces that are no longer live. The connected server marks a person offline
 * everywhere when a `workspaceEvents` subscription of theirs ends, and then drops their
 * heartbeats for as long as after one of them.
 */
function forgetOthers(beats: ServerBeats, connected: boolean, ids: readonly string[], now: number) {
  for (const id of beats.namedAt.keys()) {
    if (ids.includes(id)) continue;
    beats.namedAt.delete(id);
    if (!connected || isDirectSpace(id)) continue;
    beats.sentAt = now;
    beats.status = null;
  }
}

/**
 * The workspace the next heartbeat names, or `null` while none is due. One heartbeat keeps the
 * person's status in every workspace the server has heard of them in, but tells only the people
 * of the workspace it names when that status changed. So a workspace it has not heard of comes
 * first, then a changed status goes to the first workspace, and else they take turns.
 */
function nextNamed(
  { sentAt, status: sent, namedAt }: ServerBeats,
  ids: readonly string[],
  status: PresenceStatus,
  now: number,
): string | null {
  const unheard = ids.find((id) => !namedAt.has(id));
  const changed = status !== sent;
  if (now - sentAt < (unheard || changed ? GAP_MS : BEAT_MS)) return null;
  if (unheard) return unheard;
  if (changed) return ids[0];
  return ids.reduce((a, b) => (namedAt.get(b)! < namedAt.get(a)! ? b : a));
}

/**
 * Tells the servers of the live workspaces that this person is here, every half a minute and as
 * soon as they allow when a workspace becomes live or RIM becomes visible or hidden: online while
 * any of its windows is visible, else away. It keeps the signed-in user's own dot in the presence
 * store at that status.
 *
 * @param workspaceIds - The live workspaces, the main window's first.
 */
export function useHeartbeat(workspaceIds: readonly string[], userId: string | null) {
  const servers = useRef(new Map<string | null, ServerBeats>());

  useEffect(() => {
    const beat = () => {
      const now = Date.now();
      const status = anyAppWindowVisible() ? PresenceStatus.ONLINE : PresenceStatus.AWAY;
      const live = byServer(workspaceIds);
      if (userId && live.size > 0) usePresenceStore.getState().setSelf(userId, status);
      for (const [server, beats] of servers.current) {
        forgetOthers(beats, server === null, live.get(server) ?? [], now);
      }
      for (const [server, ids] of live) {
        const beats = servers.current.get(server) ?? {
          sentAt: -Infinity,
          status: null,
          namedAt: new Map<string, number>(),
        };
        servers.current.set(server, beats);
        const workspaceId = nextNamed(beats, ids, status, now);
        if (workspaceId === null) continue;
        beats.sentAt = now;
        beats.status = status;
        beats.namedAt.set(workspaceId, now);
        graphqlClient
          .request(HEARTBEAT_MUTATION, { input: { workspaceId, status } })
          .catch(() => {}); // silently fail
      }
    };

    beat();
    if (workspaceIds.length === 0) return;
    const timer = setInterval(beat, CHECK_MS);
    const stopWatching = onAppWindowsVisible(beat);
    return () => {
      clearInterval(timer);
      stopWatching();
    };
  }, [workspaceIds, userId]);
}
