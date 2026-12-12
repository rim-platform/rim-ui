import { useState } from "react";

import { useRuntime } from "../../../core/runtime/RuntimeProvider";
import { Button } from "../../../shared/ui/Button";
import { RelaySpacesSettings } from "../../relay/components/RelaySpacesSettings";
import { RelaySwitchPanel } from "../../relay/components/RelaySwitchPanel";
import { ChangePassword } from "../../auth/components/ChangePassword";
import { rotateIdentityKey, type MyKeyIdentity } from "../api/keyIdentity";
import { BrowserHistoryNotice } from "./BrowserHistoryNotice";
import { CardRelays } from "./CardRelays";
import { IdentityKeyBackup } from "./IdentityKeyBackup";
import { LinkDevicePanel } from "./LinkDevicePanel";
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

/**
 * Settings > Security: the account's key identity. Its password, linking a device, identity key
 * rotation and the profile card live here; the keys themselves stay with the key backend (the
 * desktop's Tauri side, or the browser's key store).
 */
export function KeyIdentitySettings() {
  const { capabilities } = useRuntime();
  const me = useMe();
  const identity = useMyKeyIdentity();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-rim-text">Security</h2>
        <p className="mt-1 text-sm text-rim-text-muted">
          Your account signs in with a key kept on this device and its password. It has a permanent
          account id that stays the same when keys change, and a recovery kit gets it back if every
          device is lost.
        </p>
        <BrowserHistoryNotice className="mt-2" />
      </div>

      {identity.error ? (
        <p role="alert" className="text-sm text-rim-danger">
          {errorText(identity.error, "Could not load your keys.")}
        </p>
      ) : !identity.data || !me ? (
        <p className="text-sm text-rim-text-muted">Loading...</p>
      ) : identity.data.principalId ? (
        <KeyIdentityOverview
          identity={identity.data}
          principalId={identity.data.principalId}
          me={me}
          canSign={capabilities.identityKeys}
          canBackUp={capabilities.identityBackup}
        />
      ) : (
        <p className="text-sm text-rim-text-muted">This account has no key identity.</p>
      )}
    </div>
  );
}

// ─── The account's keys ─────────────────────────────────────────────────────

function KeyIdentityOverview({
  identity,
  principalId,
  me,
  canSign,
  canBackUp,
}: {
  identity: MyKeyIdentity;
  principalId: string;
  me: Me;
  canSign: boolean;
  /** The identity key backup in the history archive is offered here. */
  canBackUp: boolean;
}) {
  const here = useRuntime().platform === "web" ? "browser" : "computer";
  const local = useLocalDeviceKeys(identity, principalId, me, canSign);
  const holdsIdentityKey = local.data?.holdsIdentityKey ?? false;
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = useRefreshKeyIdentity();
  const deviceLimit = useDeviceLimit(identity);
  const cardError = useProfileCardUpkeep(identity, me, holdsIdentityKey);

  async function run(action: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      setConfirmRotate(false);
    } catch (err) {
      setError(errorText(err, fallback));
    } finally {
      // Also after a failure: an answer that was lost may hide a change that landed, and a
      // retry must sign against the server's current log.
      await refresh().catch(() => undefined);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-rim-line bg-rim-panel p-4">
        <p className="text-sm font-medium text-rim-text">Key sign-in is on</p>
        <p className="mt-1 text-xs text-rim-text-muted">Your account id</p>
        <code className="mt-1 block select-all break-all font-mono text-xs text-rim-text">
          {principalId}
        </code>
        <p className="mt-3 text-xs text-rim-text-muted">
          {!canSign
            ? "This app has no keys of its own. Manage keys from the desktop app that holds them."
            : local.isPending
              ? `Checking this ${here}'s keys...`
              : !local.data?.deviceId
                ? `This ${here} holds no key for this account. It stays signed in until its session ends.`
                : holdsIdentityKey
                  ? `This ${here} holds the account's identity key, so it can manage devices.`
                  : "This device signs in with its own key. Devices are managed from the device that holds the identity key."}
        </p>
        {local.error && (
          <p role="alert" className="mt-2 text-xs text-rim-danger">
            {errorText(local.error, `Could not check this ${here}'s keys.`)}
          </p>
        )}
      </div>

      {canSign && local.data?.deviceId && <ChangePassword principalId={principalId} />}

      <RelaySpacesSettings />

      {holdsIdentityKey && <RelaySwitchPanel identity={identity} displayName={me.displayName} />}

      {holdsIdentityKey && (
        <LinkDevicePanel
          identity={identity}
          displayName={me.displayName}
          full={deviceLimit?.full ? "Remove a device to link another." : null}
        />
      )}

      {holdsIdentityKey && (
        <section className="space-y-2 rounded-lg border border-rim-line bg-rim-panel p-4">
          <p className="text-sm font-medium text-rim-text">Identity key</p>
          <p className="text-xs text-rim-text-muted">
            Replace the identity key if you think someone copied it. Your account id, your recovery
            kit and your devices stay the same.
          </p>
          {confirmRotate ? (
            <div className="flex gap-2">
              <Button
                size="sm"
                isLoading={busy}
                onClick={() =>
                  void run(() => rotateIdentityKey(identity), "Could not replace the identity key.")
                }
              >
                Replace identity key
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setConfirmRotate(false)}>
                Cancel
              </Button>
            </div>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => setConfirmRotate(true)}
            >
              Replace identity key...
            </Button>
          )}
          <p className="text-xs text-rim-text-faint">
            Profile card:{" "}
            {identity.profileCard
              ? `version ${identity.profileCard.version}, published ${formatDate(identity.profileCard.updatedAt)}`
              : "not published yet"}
          </p>
          {cardError && (
            <p role="alert" className="text-xs text-rim-danger">
              {cardError}
            </p>
          )}
          <CardRelays
            key={identity.profileCard?.version ?? 0}
            identity={identity}
            displayName={me.displayName}
            onPublished={() => void refresh()}
          />
        </section>
      )}

      {canBackUp && canSign && local.data?.deviceId && (
        <IdentityKeyBackup
          identity={identity}
          principalId={principalId}
          holdsIdentityKey={holdsIdentityKey}
        />
      )}

      {error && (
        <p role="alert" className="text-sm text-rim-danger">
          {error}
        </p>
      )}

      <p className="text-xs text-rim-text-faint">
        Keep your recovery kit safe. If you lose every device, it is the only way back in: on the
        sign-in screen choose &quot;Recover an account&quot;.
      </p>
    </div>
  );
}
