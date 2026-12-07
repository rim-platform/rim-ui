import type { RefObject } from "react";
import { Compass, Puzzle, Settings } from "lucide-react";

import { DISCOVER_PLUGINS_COMMAND_ID } from "../../features/commands/runtime/appCommands/generalDefinitions";
import { runCommandFromClick } from "../../features/commands/runtime/runFromClick";
import type { RunningPluginPanel } from "../../features/plugins/pluginPanels";
import { panelSlot } from "../../features/plugins/types";
import { DropdownMenu, type DropdownMenuItem } from "../../shared/ui/DropdownMenu";
import { useShellStore } from "../state/useShellStore";

interface PluginPanelMenuProps {
  panels: RunningPluginPanel[];
  /** The plugin panel showing now, marked in the list. */
  shown: { pluginId: string; panelId: string } | null;
  position: { x: number; y: number };
  /** The rail item that toggles the menu. */
  anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void;
}

/** Lists the running plugin panels and opens discovery or plugin settings. */
export function PluginPanelMenu({
  panels,
  shown,
  position,
  anchorRef,
  onClose,
}: PluginPanelMenuProps) {
  const openPluginPanel = useShellStore((s) => s.openPluginPanel);

  const items: DropdownMenuItem[] = [
    ...panels.map(({ pluginId, pluginName, panel }) => ({
      id: `${pluginId}/${panel.id}`,
      label: pluginName,
      detail: panel.title,
      icon: <Puzzle className="h-3.5 w-3.5 shrink-0 text-rim-text-muted" />,
      current: shown?.pluginId === pluginId && shown.panelId === panel.id,
      onSelect: () => {
        openPluginPanel(pluginId, panel.id, panelSlot(panel));
        onClose();
      },
    })),
    {
      id: "discover-plugins",
      label: "Discover plugins…",
      icon: <Compass className="h-3.5 w-3.5 shrink-0 text-rim-text-muted" />,
      separatorBefore: panels.length > 0,
      onSelect: () => {
        onClose();
        void runCommandFromClick(DISCOVER_PLUGINS_COMMAND_ID, undefined, { source: "menu" });
      },
    },
    {
      id: "manage-plugins",
      label: "Manage plugins…",
      icon: <Settings className="h-3.5 w-3.5 shrink-0 text-rim-text-muted" />,
      onSelect: () => {
        onClose();
        useShellStore.getState().closePluginDiscovery();
        void runCommandFromClick("plugins.open_settings", undefined, { source: "menu" });
      },
    },
  ];

  return (
    <DropdownMenu
      label="Plugin panels"
      position={position}
      anchorRef={anchorRef}
      onClose={onClose}
      items={items}
      header={
        panels.length > 0 && (
          <p className="px-3 pb-1 pt-1.5 text-[11px] font-medium text-rim-text-faint">
            Plugin panels
          </p>
        )
      }
    />
  );
}
