import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("../../../core/runtime/RuntimeProvider", () => ({ useRuntime: vi.fn() }));
vi.mock("../../../core/tauri/safeInvoke", () => ({ safeInvoke: vi.fn() }));
const signing = vi.hoisted(() => ({ canSign: false, identity: undefined as unknown }));
vi.mock("../registry/signing", () => ({ usePluginSigning: () => signing }));
vi.mock("../registry/components/SignAndPublishDialog", () => ({
  SignAndPublishDialog: ({ plugin }: { plugin: { display_name: string } }) => (
    <div role="dialog" aria-label="Sign and publish dialog">
      {plugin.display_name}
    </div>
  ),
}));
vi.mock("../api/usePluginList", () => ({
  usePluginList: vi.fn(() => ({ data: [], isLoading: false })),
}));
vi.mock("../api/usePluginActions", () => ({
  usePluginEnable: vi.fn(() => ({ mutate: vi.fn() })),
  usePluginDisable: vi.fn(() => ({ mutate: vi.fn() })),
  usePluginInstallFromLocal: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  usePluginInstallFromGit: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}));
vi.mock("../api/usePluginCapabilities", () => ({
  useApproveCapabilities: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  useGrantCommands: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  useRevokeCapability: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}));
vi.mock("../../commands/api/useCommands", () => ({
  useCommands: vi.fn(() => ({ data: [] })),
  reloadCommands: vi.fn(),
  fetchCommandList: vi.fn(async () => []),
}));

import { useRuntime } from "../../../core/runtime/RuntimeProvider";
import { safeInvoke } from "../../../core/tauri/safeInvoke";
import { usePluginInstallFromLocal } from "../api/usePluginActions";
import { usePluginList } from "../api/usePluginList";
import type { PluginInfo } from "../types";
import { PluginDevSettings } from "./PluginDevSettings";

function makePlugin(overrides: Partial<PluginInfo> = {}): PluginInfo {
  return {
    plugin_id: "dev.example.test",
    manifest_id: "dev.example.test",
    display_name: "Test Plugin",
    version: "1.0.0",
    description: "A test plugin",
    author: "Test Author",
    enabled: false,
    capabilities: [],
    approved_capabilities: [],
    approved_ai_commands: [],
    ai_callable_commands: [],
    ai_consent_required: false,
    fingerprint_changed: false,
    ...overrides,
  };
}

function listPlugins(plugins: PluginInfo[]) {
  vi.mocked(usePluginList).mockReturnValue({ data: plugins, isLoading: false } as ReturnType<
    typeof usePluginList
  >);
}

describe("PluginDevSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signing.canSign = false;
    signing.identity = undefined;
    listPlugins([]);
    vi.mocked(useRuntime).mockReturnValue({
      platform: "desktop",
      osType: "linux",
      capabilities: { pluginHost: true, webPlugins: true, pluginSigning: true },
    } as ReturnType<typeof useRuntime>);
  });

  it("offers installing from a folder and from a git URL", () => {
    render(<PluginDevSettings />);
    expect(screen.getByRole("button", { name: /install from local folder/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /install from git url/i })).toBeInTheDocument();
  });

  it("says it needs the desktop app where plugins cannot run as programs", () => {
    vi.mocked(useRuntime).mockReturnValue({
      platform: "web",
      osType: "linux",
      capabilities: { pluginHost: false, webPlugins: true },
    } as ReturnType<typeof useRuntime>);
    render(<PluginDevSettings />);
    expect(screen.getByText("Plugin development needs the desktop app.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /install from/i })).toBeNull();
  });

  it("shows what an installed plugin does and asks for its permissions right away", async () => {
    const k8s = makePlugin({
      plugin_id: "chat.rim.k8s-pods",
      display_name: "Kubernetes Pods",
      description: "Your cluster credentials never leave this device.",
      capabilities: ["ui.panel"],
    });
    listPlugins([k8s]);
    vi.mocked(usePluginInstallFromLocal).mockReturnValue({
      mutate: (_path: string, options: { onSuccess: (r: { plugin_id: string }) => void }) =>
        options.onSuccess({ plugin_id: "chat.rim.k8s-pods" }),
      isPending: false,
    } as unknown as ReturnType<typeof usePluginInstallFromLocal>);

    vi.mocked(safeInvoke).mockResolvedValue({ ok: true, value: "/home/me/k8s-pods" });
    render(<PluginDevSettings />);
    expect(screen.queryByText("Plugin Permissions")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /install from local folder/i }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Plugin Permissions")).toBeInTheDocument();
    // Right after an install, approving also turns the plugin on.
    expect(within(dialog).getByRole("button", { name: "Approve and turn on" })).toBeInTheDocument();
    expect(
      within(dialog).getByText("Your cluster credentials never leave this device."),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Render UI Panels")).toBeInTheDocument();
  });

  it("opens Sign and publish for an installed plugin on the device that can sign", () => {
    signing.canSign = true;
    signing.identity = { principalId: "rimp1_alice" };
    listPlugins([makePlugin({ display_name: "Poll" })]);
    render(<PluginDevSettings />);

    fireEvent.click(screen.getByRole("button", { name: "Sign and publish Poll" }));
    expect(screen.getByRole("dialog", { name: "Sign and publish dialog" })).toHaveTextContent(
      "Poll",
    );
  });

  it("says where plugins are signed when this device cannot sign", () => {
    listPlugins([makePlugin({ display_name: "Poll" })]);
    render(<PluginDevSettings />);
    expect(
      screen.getByText("Plugins are signed on the device that holds the account's identity key."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /sign and publish/i })).toBeNull();
  });
});
