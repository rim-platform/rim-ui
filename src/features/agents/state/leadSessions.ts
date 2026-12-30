/**
 * Tells what follows the leads of agent teams when the sessions store starts to hold a run of one.
 * It imports no other module when it loads, so a listener can register while the store loads.
 */

import type { AgentSession } from "../acp/agentSession";

/** Told the lead's session key and the session that now runs under it. */
export type LeadHeldListener = (key: string, session: AgentSession) => void;

const listeners = new Set<LeadHeldListener>();

/**
 * Tells `listener` each time a lead starts, is reopened or is tried again.
 *
 * @returns A function that stops telling it.
 */
export function onLeadHeld(listener: LeadHeldListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Tells every listener that `session` is the lead's session under `key` now. */
export function tellLeadHeld(key: string, session: AgentSession): void {
  for (const listener of [...listeners]) listener(key, session);
}
