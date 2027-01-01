/**
 * The running turn of the agent session in the window used last, and the Escape that last
 * cancelled one.
 */

import type { AgentSession } from "../acp/agentSession";
import { agentSessionOf } from "../state/useAgentSessionsStore";
import { activeSessionKey } from "./activeSession";

/** How long after an Escape cancelled a turn another one does nothing, in milliseconds. */
const ESCAPE_GRACE_MS = 1000;

/** The session whose turn an Escape last cancelled, and when. */
let cancelledByEscape: { sessionKey: string; at: number } | null = null;

/** The session whose page is shown, when its agent is working or waits for an answer. */
export function shownRunningTurn(): AgentSession | null {
  const key = activeSessionKey();
  const session = key === null ? undefined : agentSessionOf(key);
  return session && (session.status === "working" || session.status === "waiting") ? session : null;
}

/** Whether the agent of the session whose page is shown runs anything in the background. */
export function shownHasBackground(): boolean {
  const key = activeSessionKey();
  const session = key === null ? undefined : agentSessionOf(key);
  return session !== undefined && session.getSnapshot().background.length > 0;
}

/**
 * Keeps that an Escape cancelled the turn of the session shown.
 *
 * @param now - The time of the key press, in milliseconds.
 */
export function noteEscapeCancel(now: number): void {
  const sessionKey = activeSessionKey();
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
    cancelledByEscape.sessionKey === activeSessionKey() &&
    now - cancelledByEscape.at < ESCAPE_GRACE_MS
  );
}
