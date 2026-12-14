import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { useWorkspaceStore } from "../../../workspaces/state/useWorkspaceStore";
import type { PluginCapability, PluginInfo } from "../../types";
import type { RegistryItem } from "../hooks";
import { publisherOf } from "../model";
import { resetRegistrySession, useRegistryStore } from "../state";
import { installedHello, SERVER, verified } from "../testing/fixtures";
import { PUBLISHER } from "../testing/signedHelloWeb";
import { PluginDiscoveryPanel } from "./PluginDiscoveryPanel";
import { RegistryHost } from "./RegistryHost";

const registry = vi.hoisted(() => ({
  items: [] as RegistryItem[],
  plugins: [] as PluginInfo[],
}));

vi.mock("../hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../hooks")>()),
  usePluginPlatform: () => ({ platform: "desktop", enabled: true, desktop: true }),
  useRegistryItems: () => ({
    items: registry.items,
    loaded: true,
    installed: registry.plugins,
    workspaceName: "Acme",
  }),
}));

vi.mock("../../api/usePluginList", () => ({
  usePluginList: () => ({ data: registry.plugins }),
}));

vi.mock("./RegistryInstallDialog", () => ({
  RegistryInstallDialog: ({
    item,
    onInstalled,
  }: {
    item: RegistryItem;
    onInstalled: (pluginId: string) => void;
  }) => <button onClick={() => onInstalled(item.check.entry.pluginId)}>Install</button>,
}));

vi.mock("../../components/PluginCapabilityPrompt", () => ({
  PluginCapabilityPrompt: ({
    onClose,
    onApproved,
  }: {
    onClose: () => void;
    onApproved?: (capabilities: ReadonlySet<PluginCapability>) => void;
  }) => (
    <>
      <button onClick={onClose}>Cancel permissions</button>
      <button
        onClick={() => {
          onApproved?.(new Set(["ui.panel"]));
          onClose();
        }}
      >
        Approve and turn on
      </button>
      <button
        onClick={() => {
          onApproved?.(new Set());
          onClose();
        }}
      >
        Turn on without panel permission
      </button>
    </>
  ),
}));

const check = verified();
const panel = { id: "hello", title: "Hello panel", slot: "tool_panel" } as const;

function renderDiscovery() {
  const onOpen = vi.fn();
  const qc = new QueryClient();
  const tree = () => (
    <QueryClientProvider client={qc}>
      <PluginDiscoveryPanel onClose={vi.fn()} onOpen={onOpen} />
      <RegistryHost />
    </QueryClientProvider>
  );
  const view = render(tree());
  return { onOpen, refresh: () => view.rerender(tree()) };
}

describe("Plugin discovery", () => {
  beforeEach(() => {
    resetRegistrySession();
    useRegistryStore.setState({ installing: null, updates: [], removals: [] });
    useWorkspaceStore.setState({ workspaceId: SERVER });
    registry.plugins = [];
    registry.items = [
      {
        check,
        publisher: publisherOf(PUBLISHER, "Ada", []),
        state: { kind: "notInstalled" },
        runsHere: true,
      },
    ];
  });

  it("opens the real panel after install, permission approval and a successful runtime handshake", () => {
    const { onOpen, refresh } = renderDiscovery();
    expect(screen.getByText(check.manifest.description)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set up Hello Web" })).toHaveClass("bg-rim-void");
    fireEvent.click(screen.getByRole("button", { name: "Set up Hello Web" }));

    const stopped = installedHello(
      { enabled: false, capabilities: ["ui.panel"], panels: [panel], health: "stopped" },
      check.statementSha256,
    );
    registry.plugins = [stopped];
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Approve and turn on" }));
    expect(onOpen).not.toHaveBeenCalled();

    const running: PluginInfo = {
      ...stopped,
      enabled: true,
      approved_capabilities: ["ui.panel"],
      health: "running",
    };
    registry.plugins = [running];
    registry.items = [{ ...registry.items[0], state: { kind: "installed", plugin: running } }];
    refresh();
    expect(onOpen).toHaveBeenCalledExactlyOnceWith({
      pluginId: running.plugin_id,
      pluginName: running.display_name,
      panel,
    });
    refresh();
    expect(onOpen).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Open Hello Web" }));
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("shows a compatibility refusal and never starts setup", () => {
    registry.items = [{ ...registry.items[0], runsHere: false }];
    renderDiscovery();
    expect(screen.getByText("Needs the desktop app")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Set up/ })).not.toBeInTheDocument();
  });

  it("does not leave an auto-open request when panel permission is denied", () => {
    const { onOpen, refresh } = renderDiscovery();
    fireEvent.click(screen.getByRole("button", { name: "Set up Hello Web" }));
    const stopped = installedHello(
      { enabled: false, capabilities: ["ui.panel"], panels: [panel], health: "stopped" },
      check.statementSha256,
    );
    registry.plugins = [stopped];
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    fireEvent.click(screen.getByRole("button", { name: "Turn on without panel permission" }));

    registry.plugins = [
      { ...stopped, enabled: true, approved_capabilities: ["ui.panel"], health: "running" },
    ];
    refresh();
    expect(onOpen).not.toHaveBeenCalled();
  });
});
