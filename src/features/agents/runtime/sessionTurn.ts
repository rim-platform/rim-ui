/**
 * The running turn of the agent session whose page is shown, and the Escape that last cancelled
 * one.
 */

import { shownSessionKey, useShellStore } from "../../../shell/state/useShellStore";
import type { AgentSession } from "../acp/agentSession";
import { agentSessionOf } from "../state/useAgentSessionsStore";

/** How long after an Escape cancelled a turn another one does nothing, in milliseconds. */
const ESCAPE_GRACE_MS = 1000;

/** The session whose turn an Escape last cancelled, and when. */
let cancelledByEscape: { sessionKey: string; at: number } | null = null;

/** The session whose page is shown, when its agent is working or waits for an answer. */
export function shownRunningTurn(): AgentSession | null {
  const key = shownSessionKey(useShellStore.getState());
  const session = key === null ? undefined : agentSessionOf(key);
  return session && (session.status === "working" || session.status === "waiting") ? session : null;
}

/**
 * Keeps that an Escape cancelled the turn of the session shown.
 *
 * @param now - The time of the key press, in milliseconds.
 */
export function noteEscapeCancel(now: number): void {
  const sessionKey = shownSessionKey(useShellStore.getState());
  cancelledByEscape = sessionKey === null ? null : { sessionKey, at: now };
}

/**
 * Whether an Escape cancelled the turn of the session shown less than a second before `now`.
 *
 * @param now - The time of the key press, in milliseconds.
 */
export function escapeJustCancelled(now: number): boolean {
  return (
    cancelledByEscape !== null &&
    cancelledByEscape.sessionKey === shownSessionKey(useShellStore.getState()) &&
    now - cancelledByEscape.at < ESCAPE_GRACE_MS
  );
}
