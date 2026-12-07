import { useEffect, useRef, useState } from "react";
import { Puzzle, Settings, X } from "lucide-react";

import { Button } from "../../../../shared/ui/Button";
import { showInvisibleCharacters } from "../../../agents/runtime/invisibleCharacters";
import { runCommandFromClick } from "../../../commands/runtime/runFromClick";
import { useWorkspaceStore } from "../../../workspaces/state/useWorkspaceStore";
import { usePluginList } from "../../api/usePluginList";
import { PluginCapabilityPrompt } from "../../components/PluginCapabilityPrompt";
import { runningPluginPanels, type RunningPluginPanel } from "../../pluginPanels";
import { runtimeKind, type PluginInfo } from "../../types";
import { refusalOf, useRegistryItems, type RegistryItem } from "../hooks";
import { statusWord } from "../model";
import { useRegistryStore } from "../state";

interface PluginDiscoveryPanelProps {
  onClose: () => void;
  onOpen: (panel: RunningPluginPanel) => void;
}

const ACTIVATION_WAIT_MS = 12_000;

export function PluginDiscoveryPanel({ onClose, onOpen }: PluginDiscoveryPanelProps) {
  const workspaceId = useWorkspaceStore((state) => state.workspaceId);
  return (
    <Discovery key={workspaceId} workspaceId={workspaceId} onClose={onClose} onOpen={onOpen} />
  );
}

function Discovery({
  workspaceId,
  onClose,
  onOpen,
}: PluginDiscoveryPanelProps & { workspaceId: string | null }) {
  const { items, workspaceName, loading, failed } = useRegistryItems(workspaceId);
  const { data: plugins, isLoading, isError, refetch } = usePluginList();
  const openInstall = useRegistryStore((state) => state.openInstall);
  const [approving, setApproving] = useState<PluginInfo | null>(null);
  const [approvedId, setApprovedId] = useState<string | null>(null);
  const active = useRef(false);
  const opened = useRef(false);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const running = runningPluginPanels(plugins);
  const approvedPanel = running.find((panel) => panel.pluginId === approvedId);
  const approvedPlugin = plugins?.find((plugin) => plugin.plugin_id === approvedId);
  const localProcess = approvedPlugin && runtimeKind(approvedPlugin) === "DesktopLocalProcess";
  useEffect(() => {
    if (!approvedPanel || opened.current) return;
    opened.current = true;
    onOpen(approvedPanel);
  }, [approvedPanel, onOpen]);

  const waitingForPanel = approvedId !== null && !approvedPanel;
  useEffect(() => {
    if (!waitingForPanel) return;
    const timeout = window.setTimeout(() => setApprovedId(null), ACTIVATION_WAIT_MS);
    // The local host reports a completed handshake via plugin_list. Web frames publish health.
    const poll = localProcess
      ? window.setInterval(() => void refetch({ cancelRefetch: false }), 1000)
      : undefined;
    return () => {
      window.clearTimeout(timeout);
      if (poll !== undefined) window.clearInterval(poll);
    };
  }, [waitingForPanel, approvedId, localProcess, refetch]);

  function onApproved(pluginId: string) {
    if (active.current) {
      opened.current = false;
      setApprovedId(pluginId);
    }
  }

  function startSetup(item: RegistryItem) {
    const { entry } = item.check;
    if (item.state.kind === "installed") {
      setApproving(item.state.plugin);
    } else {
      openInstall(entry.serverId, entry.pluginId, onApproved);
    }
  }

  const firstPanels = new Map<string, RunningPluginPanel>();
  for (const panel of running) {
    if (!firstPanels.has(panel.pluginId)) firstPanels.set(panel.pluginId, panel);
  }
  const catalogPanels = new Set(
    items.flatMap(({ check, state }) =>
      state.kind === "installed" ? [firstPanels.get(check.entry.pluginId)] : [],
    ),
  );
  const otherPanels = running.filter((panel) => !catalogPanels.has(panel));

  return (
    <section aria-label="Plugins" className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-center gap-2 border-b border-rim-line px-4 py-2">
        <Puzzle aria-hidden className="h-4 w-4 text-rim-text-muted" />
        <h2 className="flex-1 text-sm font-medium text-rim-text">Plugins</h2>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close plugins">
          <X aria-hidden className="h-4 w-4" />
        </Button>
      </header>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        {(isLoading || loading) && items.length === 0 && otherPanels.length === 0 && (
          <p role="status" className="text-sm text-rim-text-muted">
            Loading plugins…
          </p>
        )}
        {failed && (
          <p role="status" className="text-sm text-rim-text-muted">
            Could not load workspace plugins.
          </p>
        )}
        {isError && (
          <p role="status" className="text-sm text-rim-text-muted">
            Could not check which plugins are installed.
          </p>
        )}
        {items.length > 0 && (
          <section aria-label="Workspace plugins" className="space-y-2">
            <h3 className="text-xs font-medium text-rim-text-muted">
              From {showInvisibleCharacters(workspaceName)}
            </h3>
            <ul className="space-y-2">
              {items.map((item) => {
                const { check, state } = item;
                const manifest = check.ok ? check.manifest : undefined;
                const panels = manifest?.panels;
                const pluginId = check.entry.pluginId;
                const target = state.kind === "installed" ? firstPanels.get(pluginId) : undefined;
                const plugin = plugins?.find((candidate) => candidate.plugin_id === pluginId);
                const refusal = refusalOf(item);
                const current = state.kind === "installed" ? (plugin ?? state.plugin) : null;
                const status =
                  current && !target ? installedStatus(current, approvedId === pluginId) : null;
                const setupNote =
                  state.kind === "local"
                    ? "Replaces the installed copy"
                    : state.kind === "otherStatement" || state.kind === "otherWorkspace"
                      ? "Changes to the workspace’s version"
                      : statusWord(check.entry.status);
                return (
                  <DiscoveryRow
                    key={pluginId}
                    title={manifest?.display_name ?? pluginId}
                    description={
                      (panels?.length === 1 && panels[0].description) || manifest?.description
                    }
                    status={target ? null : (refusal ?? status ?? setupNote)}
                    action={
                      target
                        ? "Open"
                        : refusal || status || !plugins || isError
                          ? undefined
                          : "Set up"
                    }
                    onAction={() => (target ? onOpen(target) : startSetup(item))}
                  />
                );
              })}
            </ul>
          </section>
        )}
        {otherPanels.length > 0 && (
          <section aria-label="Installed plugin panels" className="space-y-2">
            <h3 className="text-xs font-medium text-rim-text-muted">Installed</h3>
            <ul className="space-y-2">
              {otherPanels.map((target) => (
                <DiscoveryRow
                  key={`${target.pluginId}/${target.panel.id}`}
                  title={target.panel.title}
                  description={target.panel.description}
                  action="Open"
                  onAction={() => onOpen(target)}
                />
              ))}
            </ul>
          </section>
        )}
        {!loading &&
          !isLoading &&
          !failed &&
          !isError &&
          items.length === 0 &&
          otherPanels.length === 0 && (
            <p className="text-sm text-rim-text-muted">
              No plugins to show yet. Choose Manage plugins to install one from a link.
            </p>
          )}
      </div>
      <footer className="shrink-0 border-t border-rim-line p-3">
        <Button
          variant="ghost"
          size="sm"
          className="flex items-center gap-2"
          onClick={() => {
            onClose();
            void runCommandFromClick("plugins.open_settings", undefined, { source: "menu" });
          }}
        >
          <Settings aria-hidden className="h-4 w-4" />
          Manage plugins…
        </Button>
      </footer>
      {approving && (
        <PluginCapabilityPrompt
          open
          plugin={approving}
          startOnApprove
          onClose={() => setApproving(null)}
          onApproved={(capabilities) => {
            if (capabilities.has("ui.panel") && approving.panels?.length) {
              onApproved(approving.plugin_id);
            }
          }}
        />
      )}
    </section>
  );
}

function installedStatus(plugin: PluginInfo, waiting: boolean): string | null {
  if (plugin.fingerprint_changed) return "Review the new version in Settings";
  if (waiting && !plugin.enabled) return "Turning on…";
  if (!plugin.enabled) return null;
  if (!plugin.panels?.length) return "Installed";
  if (!plugin.approved_capabilities.includes("ui.panel")) return null;
  if (plugin.health === "crashed" || plugin.health === "timeout" || plugin.last_error) {
    return "Could not start. See Settings for details.";
  }
  return waiting ? "Waiting for panel…" : "Panel is unavailable. See Settings for details.";
}

function DiscoveryRow({
  title,
  description,
  status,
  action,
  onAction,
}: {
  title: string;
  description?: string;
  status?: string | null;
  action?: "Open" | "Set up";
  onAction: () => void;
}) {
  const name = showInvisibleCharacters(title);
  return (
    <li className="flex items-start gap-3 rounded-lg border border-rim-line bg-rim-panel-soft p-3">
      <div className="min-w-0 flex-1 space-y-1">
        <h4 className="break-words text-sm font-medium text-rim-text">{name}</h4>
        {description && (
          <p className="break-words text-xs text-rim-text-muted">
            {showInvisibleCharacters(description)}
          </p>
        )}
        {status && (
          <p className="break-words text-xs text-rim-text-muted">
            {showInvisibleCharacters(status)}
          </p>
        )}
      </div>
      {action && (
        <Button
          className="shrink-0"
          variant={action === "Open" ? "secondary" : "primary"}
          size="sm"
          aria-label={`${action} ${name}`}
          onClick={onAction}
        >
          {action}
        </Button>
      )}
    </li>
  );
}
