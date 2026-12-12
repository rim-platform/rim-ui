import { useState } from "react";

import { useRuntime } from "../../../core/runtime/RuntimeProvider";
import { Button } from "../../../shared/ui/Button";
import { LimitNote } from "../../limits/components/LimitNote";
import { RevocationFanoutPanel } from "../../relay/components/RevocationFanoutPanel";
import { followRevocation } from "../../relay/remote/useRevocationStore";
import { revokeDevice, type MyKeyIdentity } from "../api/keyIdentity";
import {
  errorText,
  formatDate,
  useDeviceLimit,
  useLocalDeviceKeys,
  useMe,
  useMyKeyIdentity,
  useProfileCardUpkeep,
  useRefreshKeyIdentity,
  type Me,
} from "./keySettingsShared";
import { LinkDevicePanel } from "./LinkDevicePanel";

/**
 * Settings → Account & devices: the devices that sign in to the account. The device that holds
 * the identity key links new ones and removes the others, after a confirmation. Renders nothing for an account
 * without a key identity, while it loads, or when it cannot be loaded.
 */
export function DeviceKeysSection() {
  const { capabilities } = useRuntime();
  const me = useMe();
  const identity = useMyKeyIdentity();
  const principalId = identity.data?.principalId;
  if (!identity.data || !principalId || !me) return null;
  return (
    <DeviceList
      identity={identity.data}
      principalId={principalId}
      me={me}
      canSign={capabilities.identityKeys}
    />
  );
}

function DeviceList({
  identity,
  principalId,
  me,
  canSign,
}: {
  identity: MyKeyIdentity;
  principalId: string;
  me: Me;
  canSign: boolean;
}) {
  const local = useLocalDeviceKeys(identity, principalId, me, canSign);
  const holdsIdentityKey = local.data?.holdsIdentityKey ?? false;
  const refresh = useRefreshKeyIdentity();
  const cardError = useProfileCardUpkeep(identity, me, holdsIdentityKey);
  const deviceLimit = useDeviceLimit(identity);
  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function revoke(deviceId: string) {
    setBusy(true);
    setError(null);
    try {
      const revocation = await revokeDevice(identity, deviceId);
      await followRevocation(deviceId, revocation).catch(() => undefined);
      setConfirmRevoke(null);
    } catch (err) {
      setError(errorText(err, "Could not remove the device."));
    } finally {
      // Also after a failure: an answer that was lost may hide a change that landed, and a
      // retry must sign against the server's current log.
      await refresh().catch(() => undefined);
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 border-t border-rim-line pt-6">
      <h3 data-settings-anchor="account.devices" className="text-sm font-medium text-rim-text mb-2">
        Devices
      </h3>
      <LimitNote limit={deviceLimit} className="mt-1" />
      <ul className="mt-2 divide-y divide-rim-line">
        {identity.devices.map((device) => {
          const isThis = device.deviceId === local.data?.deviceId;
          return (
            <li key={device.deviceId} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm text-rim-text">
                  {device.name}
                  {isThis && <span className="ml-2 text-xs text-rim-accent">this device</span>}
                  {device.revokedAt && (
                    <span className="ml-2 text-xs text-rim-text-faint">removed</span>
                  )}
                </p>
                <p className="text-xs text-rim-text-faint">
                  Added {formatDate(device.addedAt)} · last sign-in {formatDate(device.lastUsedAt)}
                </p>
              </div>
              {!device.revokedAt && !isThis && holdsIdentityKey && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => setConfirmRevoke(device.deviceId)}
                >
                  Remove
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {!holdsIdentityKey && !local.isLoading && (
        <p className="mt-1 text-xs text-rim-text-muted">
          Devices are removed from the device that holds the account&apos;s identity key.
        </p>
      )}
      {confirmRevoke !== null && (
        <div className="mt-3 space-y-2 rounded-md border border-rim-danger/30 bg-rim-danger/10 p-3">
          <p className="text-sm text-rim-text">
            Remove this device? It is signed out now and can never sign in with its key again.
          </p>
          <div className="flex gap-2">
            <Button
              variant="danger"
              size="sm"
              isLoading={busy}
              onClick={() => void revoke(confirmRevoke)}
            >
              Remove device
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setConfirmRevoke(null)}>
              Keep it
            </Button>
          </div>
        </div>
      )}
      {holdsIdentityKey && (
        <div className="mt-4">
          <LinkDevicePanel
            identity={identity}
            displayName={me.displayName}
            full={deviceLimit?.full ? "Remove a device to link another." : null}
          />
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-rim-danger">
          {error}
        </p>
      )}
      {cardError && (
        <p role="alert" className="mt-2 text-xs text-rim-danger">
          {cardError}
        </p>
      )}
      <RevocationFanoutPanel />
    </section>
  );
}
