/** Where the leads started from a message box were started, in memory only. */

import { create } from "zustand";

import { onVaultLock } from "../../../core/accountVault/accountVault";
import { useRunningAgentSessionsStore } from "../state/useAgentSessionsStore";

/** The channel or the thread a lead was started from. */
export interface LeadOrigin {
  workspaceId: string;
  conversationId: string;
  /** The first message of the thread, or `null` for the channel itself. */
  rootMessageId: string | null;
}

/** The origins, by the lead's session key. A lead whose session is no longer in memory has none. */
export const useLeadOriginsStore = create<{ origins: Record<string, LeadOrigin> }>(() => ({
  origins: {},
}));

/** Keeps where the lead with `sessionKey` was started, while its session is in memory. */
export function setLeadOrigin(sessionKey: string, origin: LeadOrigin): void {
  if (!useRunningAgentSessionsStore.getState().sessions[sessionKey]) return;
  useLeadOriginsStore.setState((state) => ({
    origins: { ...state.origins, [sessionKey]: origin },
  }));
}

useRunningAgentSessionsStore.subscribe(({ sessions }, before) => {
  if (sessions === before.sessions) return;
  const { origins } = useLeadOriginsStore.getState();
  const kept = Object.entries(origins).filter(([key]) => sessions[key] !== undefined);
  if (kept.length < Object.keys(origins).length) {
    useLeadOriginsStore.setState({ origins: Object.fromEntries(kept) });
  }
});

// The leads belong to the account signed in.
onVaultLock(() => useLeadOriginsStore.setState({ origins: {} }));
