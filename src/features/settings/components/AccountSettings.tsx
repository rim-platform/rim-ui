import { useCurrentUser } from "../../workspaces/api/useCurrentUser";
import { runCommandFromClick } from "../../commands/runtime/runFromClick";
import { SignOutOtherSessions } from "../../auth/components/SignOutOtherSessions";
import { AccountDeletionSection } from "../../account-deletion/components/AccountDeletionSection";
import { DeviceKeysSection } from "../../key-identity/components/DeviceKeysSection";

interface AccountSettingsProps {
  /** Opens Settings → Workspace, where an owned workspace is handed over or deleted. */
  onNavigateToWorkspace: () => void;
}

/**
 * Settings → Account & devices: this session, the account's devices, signing out and deleting
 * the account. Sign out… runs `app.sign_out`, as the palette does.
 */
export function AccountSettings({ onNavigateToWorkspace }: AccountSettingsProps) {
  const { data: user, isPending: userLoading } = useCurrentUser();

  if (userLoading) {
    return <p className="text-sm text-rim-text-muted">Loading account...</p>;
  }

  return (
    <div className="space-y-0">
      <h2 className="text-base font-semibold text-rim-text mb-6">Account &amp; devices</h2>

      {/* Session */}
      <section>
        <h3
          data-settings-anchor="account.session"
          className="text-sm font-medium text-rim-text mb-2"
        >
          Session
        </h3>
        <div className="space-y-1 text-sm text-rim-text-muted">
          <p>
            Logged in as:{" "}
            <span className="text-rim-text font-medium">{user?.username ?? "Unknown"}</span>
          </p>
        </div>
        <div className="mt-4">
          <SignOutOtherSessions description="Ends every other session of your account, on other devices and browsers. This one stays signed in." />
        </div>
      </section>

      <DeviceKeysSection />

      <hr className="border-rim-line my-6" />

      {/* Sign out */}
      <section>
        <h3
          data-settings-anchor="account.sign-out"
          className="text-sm font-medium text-rim-text mb-2"
        >
          Sign out
        </h3>
        <button
          type="button"
          onClick={() => void runCommandFromClick("app.sign_out")}
          className="rounded-lg border border-rim-danger/20 bg-rim-danger/10 px-4 py-2 text-sm font-medium text-rim-danger transition hover:bg-rim-danger/20"
        >
          Sign out...
        </button>
      </section>

      {user && (
        <>
          <hr className="border-rim-line my-6" />
          <AccountDeletionSection
            username={user.username}
            onOpenWorkspaceSettings={onNavigateToWorkspace}
          />
        </>
      )}
    </div>
  );
}
