import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, FolderOpen, GitBranch, PenLine } from "lucide-react";

import { Button } from "../../../shared/ui/Button";
import { useRuntime } from "../../../core/runtime/RuntimeProvider";
import { safeInvoke } from "../../../core/tauri/safeInvoke";
import { runCommandFromClick } from "../../commands/runtime/runFromClick";
import {
  useSettingsIntentStore,
  type PluginInstallSource,
} from "../../commands/state/useSettingsIntentStore";
import { usePluginList } from "../api/usePluginList";
import { usePluginInstallFromGit, usePluginInstallFromLocal } from "../api/usePluginActions";
import { SignAndPublishDialog } from "../registry/components/SignAndPublishDialog";
import { usePluginSigning } from "../registry/signing";
import { parsePostInstallConsent, type PluginInfo, type PostInstallConsentRequest } from "../types";
import { PluginCapabilityPrompt } from "./PluginCapabilityPrompt";
import { PostInstallConsentDialog } from "./PostInstallConsentDialog";

/**
 * Settings > Plugin development, in the desktop app: installing a plugin from a local folder or a
 * git URL, and signing an installed plugin and publishing it to a workspace's registry. A plugin
 * just installed opens its permission prompt here, as one installed from Plugins does.
 */
export function PluginDevSettings() {
  const { capabilities } = useRuntime();
  const { data: plugins } = usePluginList();
  const installFromLocal = usePluginInstallFromLocal();
  const installFromGit = usePluginInstallFromGit();
  const signing = usePluginSigning();
  const [signTarget, setSignTarget] = useState<PluginInfo | null>(null);
  // A plugin just installed: its permission prompt opens once it is in the list.
  const [installedId, setInstalledId] = useState<string | null>(null);
  const installedPlugin = installedId
    ? (plugins?.find((p) => p.plugin_id === installedId) ?? null)
    : null;
  const [gitUrl, setGitUrl] = useState("");
  const [gitUrlOpen, setGitUrlOpen] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  // Set when plugin_install_from_git stopped before running npm/pip steps.
  const [consentRequest, setConsentRequest] = useState<{
    url: string;
    request: PostInstallConsentRequest;
  } | null>(null);

  // Asks the desktop shell for a folder and installs the plugin in it; a cancelled dialog does nothing.
  const handleFolderPick = useCallback(async () => {
    const picked = await safeInvoke<string | null>("plugin_pick_folder");
    if (!picked.ok) {
      setInstallError(
        picked.error.kind === "ipc_unavailable"
          ? "Installing from a folder requires the desktop app."
          : picked.error.message,
      );
      return;
    }
    if (picked.value === null) return;
    setInstallError(null);
    installFromLocal.mutate(picked.value, {
      onSuccess: (result) => setInstalledId(result?.plugin_id ?? null),
      onError: (err) => {
        setInstallError("message" in err ? err.message : "Install failed");
      },
    });
  }, [installFromLocal]);

  const runGitInstall = useCallback(
    (url: string, allowPostInstall: boolean) => {
      setInstallError(null);
      installFromGit.mutate(
        { url, allowPostInstall },
        {
          onSuccess: (result) => {
            setInstalledId(result?.plugin_id ?? null);
            setConsentRequest(null);
            setGitUrl("");
            setGitUrlOpen(false);
          },
          onError: (err) => {
            const request = allowPostInstall ? null : parsePostInstallConsent(err);
            if (request) {
              // Nothing was installed yet: ask before running author code.
              setConsentRequest({ url, request });
              return;
            }
            setConsentRequest(null);
            setInstallError("message" in err ? err.message : "Install failed");
          },
        },
      );
    },
    [installFromGit],
  );

  const handleGitInstall = useCallback(() => {
    const trimmed = gitUrl.trim();
    if (!trimmed) return;
    runGitInstall(trimmed, false);
  }, [gitUrl, runGitInstall]);

  const onInstallFrom = useCallback(
    (source: PluginInstallSource) => {
      if (source === "folder") void handleFolderPick();
      else setGitUrlOpen(true);
    },
    [handleFolderPick],
  );

  if (!capabilities.pluginHost) {
    return (
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-rim-text">Plugin development</h2>
        <p className="text-[13px] text-rim-text-muted">Plugin development needs the desktop app.</p>
      </div>
    );
  }

  const isInstalling = installFromLocal.isPending || installFromGit.isPending;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-rim-text">Plugin development</h2>
        <p className="text-[13px] text-rim-text-muted">
          Load a plugin you&apos;re building, and sign and publish it.
        </p>
      </div>

      <InstallIntentRunner onInstallFrom={onInstallFrom} />

      <section aria-label="Install a plugin you're building" className="space-y-3">
        <h3 data-settings-anchor="plugin-dev.install" className="text-sm font-medium text-rim-text">
          Install from a folder or git
        </h3>
        <div className="space-y-3 rounded-xl border border-rim-line bg-rim-panel p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              className="inline-flex items-center"
              variant="secondary"
              size="sm"
              onClick={() => void runCommandFromClick("plugins.install", { source: "folder" })}
              disabled={isInstalling}
            >
              <FolderOpen className="mr-1.5 h-4 w-4" />
              Install from local folder
            </Button>

            <Button
              className="inline-flex items-center"
              variant="secondary"
              size="sm"
              onClick={() =>
                gitUrlOpen
                  ? setGitUrlOpen(false)
                  : void runCommandFromClick("plugins.install", { source: "git" })
              }
              disabled={isInstalling}
            >
              <GitBranch className="mr-1.5 h-4 w-4" />
              Install from git URL
            </Button>
          </div>

          {gitUrlOpen && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={gitUrl}
                onChange={(e) => setGitUrl(e.target.value)}
                placeholder="https://github.com/user/my-rim-plugin"
                className="min-w-0 flex-1 rounded-lg border border-rim-line bg-rim-void px-3 py-1.5 text-sm text-rim-text placeholder:text-rim-text-faint focus:border-rim-accent focus:outline-none"
                aria-label="Git repository URL"
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleGitInstall();
                }}
              />
              <Button
                variant="primary"
                size="sm"
                onClick={handleGitInstall}
                disabled={!gitUrl.trim() || isInstalling}
              >
                {installFromGit.isPending ? "Installing..." : "Install"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setGitUrlOpen(false);
                  setGitUrl("");
                  setInstallError(null);
                }}
              >
                Cancel
              </Button>
            </div>
          )}

          {installError && (
            <p className="flex items-center gap-1.5 text-xs text-rim-danger" role="alert">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              {installError}
            </p>
          )}
        </div>
      </section>

      <section aria-label="Sign and publish" className="space-y-3">
        <h3
          data-settings-anchor="plugin-dev.sign-and-publish"
          className="text-sm font-medium text-rim-text"
        >
          Sign and publish
        </h3>
        {!signing.canSign ? (
          <p className="text-[13px] text-rim-text-muted">
            Plugins are signed on the device that holds the account&apos;s identity key.
          </p>
        ) : !plugins || plugins.length === 0 ? (
          <p className="text-[13px] text-rim-text-muted">Install a plugin to sign it.</p>
        ) : (
          <ul className="divide-y divide-rim-line rounded-xl border border-rim-line bg-rim-panel">
            {plugins.map((plugin) => (
              <li
                key={plugin.plugin_id}
                className="flex items-center justify-between gap-3 px-4 py-2"
              >
                <span className="min-w-0 truncate text-sm text-rim-text">
                  {plugin.display_name}
                  <span className="ml-2 text-xs text-rim-text-muted">v{plugin.version}</span>
                </span>
                <Button
                  className="inline-flex shrink-0 items-center"
                  variant="secondary"
                  size="sm"
                  onClick={() => setSignTarget(plugin)}
                  aria-label={`Sign and publish ${plugin.display_name}`}
                >
                  <PenLine className="mr-1 h-3.5 w-3.5" />
                  Sign and publish…
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {consentRequest && (
        <PostInstallConsentDialog
          request={consentRequest.request}
          isPending={installFromGit.isPending}
          onConfirm={() => runGitInstall(consentRequest.url, true)}
          onCancel={() => setConsentRequest(null)}
        />
      )}

      {signTarget && signing.identity && (
        <SignAndPublishDialog
          plugin={signTarget}
          identity={signing.identity}
          onClose={() => setSignTarget(null)}
        />
      )}

      {installedPlugin && (
        <PluginCapabilityPrompt
          key={`${installedPlugin.plugin_id}@${installedPlugin.version}`}
          open={true}
          onClose={() => setInstalledId(null)}
          plugin={installedPlugin}
          startOnApprove={true}
        />
      )}
    </div>
  );
}

/**
 * Starts the install an Install Plugin command asked for with a folder or git source. Other
 * requests are left for the Plugins page.
 */
function InstallIntentRunner({
  onInstallFrom,
}: {
  onInstallFrom: (source: PluginInstallSource) => void;
}) {
  const intent = useSettingsIntentStore((s) => s.intent);
  const clear = useSettingsIntentStore((s) => s.clear);
  useEffect(() => {
    if (intent?.kind !== "plugin" || intent.action !== "install" || !intent.source) return;
    clear();
    onInstallFrom(intent.source);
  }, [intent, clear, onInstallFrom]);
  return null;
}
