/**
 * This relay's direct space, counted from sign-in whichever space is open: its unread messages
 * and its unread notifications. Starts once `relayInfo` answers.
 */

import { useAuthStore } from "../../auth/state/useAuthStore";
import { useUnreadCounts } from "../../conversations/api/useUnreadCounts";
import { useUnreadNotificationCount } from "../../notifications/api/useNotifications";
import { useRelayStore } from "../state/useRelayStore";

/** This relay's direct space id now; see {@link useLocalDirectSpaceId}. */
export function localDirectSpaceId(): string | null {
  return useAuthStore.getState().session
    ? (useRelayStore.getState().info?.directSpaceId ?? null)
    : null;
}

/** This relay's direct space id, once there is a session and `relayInfo` has answered. */
export function useLocalDirectSpaceId(): string | null {
  const signedIn = useAuthStore((s) => s.session !== null);
  const directSpaceId = useRelayStore((s) => s.info?.directSpaceId ?? null);
  return signedIn ? directSpaceId : null;
}

export function useDirectSpaceRuntime(): void {
  const directSpaceId = useLocalDirectSpaceId();
  useUnreadCounts(directSpaceId ?? undefined);
  useUnreadNotificationCount(directSpaceId);
}
