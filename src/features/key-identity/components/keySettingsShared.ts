import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { graphqlErrorMessage } from "../../../core/graphql/errors";
import { queryKeys } from "../../../core/query/keys";
import { formatDateTime } from "../../../shared/utils/formatTime";
import { limitView, type LimitView } from "../../limits/limits";
import { useRelaySwitchStore } from "../../relay/remote/relaySwitchLive";
import { useServerOrigin } from "../../relay/state/serverOrigin";
import { useServerInfo } from "../../updater/hooks/useServerInfo";
import { useCurrentUser } from "../../workspaces/api/useCurrentUser";
import { syncIdentityBackup } from "../api/identityBackup";
import {
  fetchMyKeyIdentity,
  profileCardIsStale,
  publishProfileCard,
  settleDeviceKeys,
  syncKeyLog,
  type KeyAccount,
  type MyKeyIdentity,
} from "../api/keyIdentity";

/** The signed-in account, with the name its profile card shows. */
export interface Me extends KeyAccount {
  displayName: string;
}

/** What this app knows about its own keys for the account. */
export interface LocalDeviceKeys {
  holdsIdentityKey: boolean;
  deviceId: string | undefined;
}

/** The server's message for `err`, or `fallback`. */
export function errorText(err: unknown, fallback: string): string {
  return graphqlErrorMessage(err, fallback);
}

/** A date and time as the person's settings show them, or "never". */
export function formatDate(iso: string | null | undefined): string {
  return iso ? formatDateTime(iso) : "never";
}

/** The signed-in account as the key settings use it, or null while it loads. */
export function useMe(): Me | null {
  const { data: user } = useCurrentUser();
  return user
    ? { userId: user.id, username: user.username, displayName: user.displayName || user.username }
    : null;
}

/** The account's key identity: its devices, key log and profile card. */
export function useMyKeyIdentity() {
  return useQuery({
    queryKey: queryKeys.myKeyIdentity,
    queryFn: fetchMyKeyIdentity,
    retry: false,
  });
}

/** Reloads the account's key identity. */
export function useRefreshKeyIdentity(): () => Promise<void> {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: queryKeys.myKeyIdentity });
}

/**
 * Brings this app's key log up to date and says which device it is and whether it holds the
 * identity key. Shared by every tab that shows the account's devices.
 */
export function useLocalDeviceKeys(
  identity: MyKeyIdentity,
  principalId: string,
  me: Me,
  canSign: boolean,
) {
  return useQuery<LocalDeviceKeys>({
    queryKey: queryKeys.deviceKeyStatus(principalId, identity.keySeq),
    enabled: canSign,
    retry: false,
    queryFn: async () => {
      const status = await syncKeyLog(identity);
      const keys = await settleDeviceKeys(me, principalId);
      return { holdsIdentityKey: status?.holdsIdentityKey ?? false, deviceId: keys?.deviceId };
    },
  });
}

/** The account's active devices against the instance's cap, when it reports one. */
export function useDeviceLimit(identity: MyKeyIdentity): LimitView | null {
  return limitView(
    useServerInfo().limits?.devicesPerUser,
    identity.devices.filter((d) => !d.revokedAt).length,
    ["device", "devices"],
    "devices per user",
  );
}

/**
 * Keeps the profile card in step with the name, the devices and the identity key, from the
 * device that holds the identity key; a relay switch publishes its own cards.
 *
 * @returns Why the last publish failed, or null.
 */
export function useProfileCardUpkeep(
  identity: MyKeyIdentity,
  me: Me,
  holdsIdentityKey: boolean,
): string | null {
  const refresh = useRefreshKeyIdentity();
  const [cardError, setCardError] = useState<string | null>(null);
  const switching = useRelaySwitchStore((s) => s.running || (s.state?.step ?? 0) >= 5);
  const ownOrigin = useServerOrigin().origin;
  const cardStale =
    holdsIdentityKey &&
    !switching &&
    ownOrigin !== null &&
    profileCardIsStale(identity, me.displayName, ownOrigin);
  const cardAttempt = useRef<string | null>(null);
  useEffect(() => {
    if (!cardStale) return;
    const attempt = `${identity.keySeq}:${identity.devices.length}:${me.displayName}`;
    if (cardAttempt.current === attempt) return;
    cardAttempt.current = attempt;
    publishProfileCard(identity, me.displayName)
      .then(() => {
        setCardError(null);
        void refresh();
      })
      .catch((err: unknown) => setCardError(errorText(err, "Could not publish the profile card.")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardStale, identity, me.displayName]);
  return cardError;
}

/** The cache key of the backup's status; also keyed on holding the key, so a takeover checks again. */
export function identityBackupStatusKey(
  identity: MyKeyIdentity,
  principalId: string,
  holdsIdentityKey: boolean,
) {
  return [
    ...queryKeys.identityBackupStatus(principalId, identity.keySeq),
    holdsIdentityKey,
  ] as const;
}

/**
 * Brings the identity key's backup in the history archive up to date with the key log, and says
 * where it stands. Every view that checks the account's keys on this computer runs it, so a
 * rotated key is backed up wherever the change is seen.
 *
 * @param identity - The account's key identity.
 * @param principalId - The account id.
 * @param holdsIdentityKey - Whether this computer holds the identity key.
 * @param enabled - Whether to check at all; true unless the caller says otherwise.
 */
export function useIdentityBackupSync(
  identity: MyKeyIdentity,
  principalId: string,
  holdsIdentityKey: boolean,
  enabled = true,
) {
  return useQuery({
    queryKey: identityBackupStatusKey(identity, principalId, holdsIdentityKey),
    retry: false,
    enabled,
    queryFn: () => syncIdentityBackup(identity),
  });
}
