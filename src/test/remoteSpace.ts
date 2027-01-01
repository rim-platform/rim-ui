import { useAuthStore } from "../features/auth/state/useAuthStore";
import { useRelayStore } from "../features/relay/state/useRelayStore";

/** The viewer as this server and their keys know them in tests. */
export const HOME_USER_ID = "me";
export const OWN_PRINCIPAL_ID = "rimp1_me";
/** The user id another server gave the viewer in tests. */
export const REMOTE_USER_ID = "me-there";

/** The viewer's entry in the member list of a space of another server. */
export const ownRemoteMember = {
  userId: REMOTE_USER_ID,
  username: "me",
  displayName: "Me",
  principalId: OWN_PRINCIPAL_ID,
};

/** Signs `userId` in and starts their relay with `spaces` of another server. */
export function startWithRemoteSpaces(
  spaces: Record<string, "direct" | "workspace">,
  userId = HOME_USER_ID,
): void {
  useAuthStore.setState({ session: { userId } });
  useRelayStore.getState().setStarted(
    { serverId: "rims1_relay", roles: ["host", "relay"], directSpaceId: "direct-home" },
    { endpoint: "e", userId, principalId: OWN_PRINCIPAL_ID, deviceId: "d1" },
    Object.entries(spaces).map(([spaceId, kind]) => ({
      account: "e|me",
      spaceId,
      hostServerId: "rims1_host",
      kind,
    })),
  );
}
