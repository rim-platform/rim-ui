import type { AgentSessionStatus } from "../acp/agentSession";
import {
  isLiveStatus,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../state/useAgentSessionsStore";

/**
 * The order the short lists give sessions.
 *
 * @param keys - The keys of the sessions in memory.
 * @param statusOf - The status of one of them.
 * @param recent - The recent sessions, the latest activity first.
 * @returns The running sessions, by their place among the recent ones with those that have no
 *   entry first, then the recent ones that are not running.
 */
export function listedSessionKeys(
  keys: readonly string[],
  statusOf: (key: string) => AgentSessionStatus | undefined,
  recent: readonly { key: string }[],
): { running: string[]; recent: string[] } {
  const order = new Map(recent.map((entry, index) => [entry.key, index]));
  const running = keys
    .filter((key) => {
      const status = statusOf(key);
      return status !== undefined && isLiveStatus(status);
    })
    .sort((a, b) => (order.get(a) ?? -1) - (order.get(b) ?? -1));
  const runningKeys = new Set(running);
  return {
    running,
    recent: recent.map((entry) => entry.key).filter((key) => !runningKeys.has(key)),
  };
}

/** The key of the session a list of every project shows first, or `null` with no session. */
export function firstListedSession(): string | null {
  const { sessions } = useRunningAgentSessionsStore.getState();
  const listed = listedSessionKeys(
    Object.keys(sessions),
    (key) => sessions[key]?.status,
    useAgentSessionsStore.getState().recent,
  );
  return listed.running[0] ?? listed.recent[0] ?? null;
}
