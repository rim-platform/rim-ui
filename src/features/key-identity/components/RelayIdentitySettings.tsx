import { useRuntime } from "../../../core/runtime/RuntimeProvider";
import { RelaySpacesSettings } from "../../relay/components/RelaySpacesSettings";
import { RelaySwitchPanel } from "../../relay/components/RelaySwitchPanel";
import type { MyKeyIdentity } from "../api/keyIdentity";
import { CardRelays } from "./CardRelays";
import { IdentityKeyBackup } from "./IdentityKeyBackup";
import {
  errorText,
  formatDate,
  useLocalDeviceKeys,
  useMe,
  useMyKeyIdentity,
  useProfileCardUpkeep,
  useRefreshKeyIdentity,
  type Me,
} from "./keySettingsShared";

/**
 * Settings > Relay & identity: the spaces this relay carries, moving to another relay, the
 * relays the profile card lists and the identity key backup. Each part is offered under the
 * conditions Security offered it: an account with a key identity, and for most of them this
 * device holding the identity key.
 */
export function RelayIdentitySettings() {
  const { capabilities } = useRuntime();
  const me = useMe();
  const identity = useMyKeyIdentity();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-rim-text">Relay &amp; identity</h2>
        <p className="mt-1 text-sm text-rim-text-muted">
          Where people on other servers reach you, and the copy of your identity key.
        </p>
      </div>

      {identity.error ? (
        <p role="alert" className="text-sm text-rim-danger">
          {errorText(identity.error, "Could not load your keys.")}
        </p>
      ) : !identity.data || !me ? (
        <p className="text-sm text-rim-text-muted">Loading...</p>
      ) : identity.data.principalId ? (
        <RelayIdentityParts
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

function RelayIdentityParts({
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
  const local = useLocalDeviceKeys(identity, principalId, me, canSign);
  const holdsIdentityKey = local.data?.holdsIdentityKey ?? false;
  const refresh = useRefreshKeyIdentity();
  const cardError = useProfileCardUpkeep(identity, me, holdsIdentityKey);

  return (
    <div className="space-y-4">
      <RelaySpacesSettings />

      <div data-settings-anchor="relay-identity.switch-relays">
        {holdsIdentityKey ? (
          <RelaySwitchPanel identity={identity} displayName={me.displayName} />
        ) : (
          !local.isLoading && (
            <p className="text-[13px] text-rim-text-muted">
              Moving to another relay is done from the device that holds the account&apos;s identity
              key.
            </p>
          )
        )}
      </div>

      {holdsIdentityKey && (
        <section className="space-y-2 rounded-lg border border-rim-line bg-rim-panel p-4">
          <p
            data-settings-anchor="relay-identity.profile-card"
            className="text-sm font-medium text-rim-text"
          >
            Profile card
          </p>
          <p className="text-xs text-rim-text-faint">
            {identity.profileCard
              ? `Version ${identity.profileCard.version}, published ${formatDate(identity.profileCard.updatedAt)}`
              : "Not published yet"}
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
        <div data-settings-anchor="relay-identity.identity-key-backup">
          <IdentityKeyBackup
            identity={identity}
            principalId={principalId}
            holdsIdentityKey={holdsIdentityKey}
          />
        </div>
      )}
    </div>
  );
}
