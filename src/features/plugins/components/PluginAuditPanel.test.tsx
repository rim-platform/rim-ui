import { useDateFormatStore } from "../../../shared/state/useDateFormatStore";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const revoke = vi.hoisted(() => vi.fn(async () => {}));
const revokeCommand = vi.hoisted(() => vi.fn());
vi.mock("../api/usePluginCapabilities", () => ({
  useRevokeCapability: vi.fn(() => ({ mutateAsync: revoke, isPending: false })),
  useRevokeCommand: vi.fn(() => ({ mutate: revokeCommand, isPending: false })),
}));

import { PluginAuditPanel } from "./PluginAuditPanel";
import type { PluginInfo } from "../types";

const plugin: PluginInfo = {
  plugin_id: "dev.example.reader",
  manifest_id: "dev.example.reader",
  display_name: "Reader",
  version: "0.1.0",
  description: "Reads.",
  enabled: true,
  capabilities: ["chat.read", "chat.read.encrypted"],
  approved_capabilities: ["chat.read", "chat.read.encrypted"],
  approved_ai_commands: [],
  ai_callable_commands: [],
  ai_consent_required: false,
  fingerprint_changed: false,
  audit: {
    grants: [
      { capability: "chat.read", action: "granted", at: "2026-10-01T09:00:00Z" },
      { capability: "chat.read.encrypted", action: "granted", at: "2026-10-01T09:00:01Z" },
      { capability: "ui.panel", action: "revoked", at: "2026-10-02T10:00:00Z" },
    ],
    encrypted_reads: { "2026-10-01": 12, "2026-10-03": 1 },
  },
};

describe("PluginAuditPanel", () => {
  it("lists the granted commands with a revoke each, their grants and the runs", () => {
    render(
      <PluginAuditPanel
        plugin={{
          ...plugin,
          runs_commands: ["workspace.open_home", "chat.post_message"],
          granted_commands: ["workspace.open_home"],
          audit: {
            grants: [
              {
                capability: "workspace.open_home",
                kind: "command",
                action: "granted",
                at: "2026-10-01T09:00:00Z",
              },
            ],
            encrypted_reads: {},
            command_runs: [
              { command_id: "workspace.open_home", outcome: "success", at: "2026-10-01T09:01:00Z" },
              {
                command_id: "chat.post_message",
                outcome: "refused",
                code: "NOT_GRANTED",
                at: "2026-10-01T09:02:00Z",
              },
            ],
          },
        }}
      />,
    );
    const granted = screen.getByRole("region", { name: "Commands it can run" });
    expect(granted).toHaveTextContent("Open Home");
    fireEvent.click(screen.getByRole("button", { name: "Take back Open Home" }));
    expect(revokeCommand).toHaveBeenCalledWith({
      pluginId: "dev.example.reader",
      commandId: "workspace.open_home",
    });
    expect(screen.getByRole("region", { name: "Permission history" })).toHaveTextContent(
      "Run Open Home granted",
    );
    const runs = screen.getByRole("region", { name: "Commands it ran" }).querySelectorAll("li");
    expect(runs[0]).toHaveTextContent("chat.post_message refused (NOT_GRANTED)");
    expect(runs[1]).toHaveTextContent("Open Home ran");
  });

  it("shows the grant history newest first and the encrypted reads per day", () => {
    useDateFormatStore.setState({ dateFormat: "DD/MM/YYYY" });
    render(<PluginAuditPanel plugin={plugin} />);
    const history = screen.getByRole("region", { name: "Permission history" });
    const items = history.querySelectorAll("li");
    expect(items).toHaveLength(3);
    expect(items[0].textContent).toMatch(/^Render UI Panels revoked/);
    expect(items[2].textContent).toMatch(/^Read Chat Messages granted/);

    const reads = screen.getByRole("region", { name: "Encrypted messages read" });
    const days = [...reads.querySelectorAll("li")].map((li) => li.textContent);
    expect(days).toEqual(["03/10/20261 message", "01/10/202612 messages"]);
    useDateFormatStore.setState({ dateFormat: "auto" });
  });

  it("revokes an encrypted grant first when its plain one is revoked", async () => {
    revoke.mockClear();
    render(<PluginAuditPanel plugin={plugin} />);
    fireEvent.click(screen.getByRole("button", { name: "Revoke Read Chat Messages" }));
    await waitFor(() => expect(revoke).toHaveBeenCalledTimes(2));
    expect(revoke.mock.calls).toEqual([
      [{ pluginId: "dev.example.reader", capability: "chat.read.encrypted" }],
      [{ pluginId: "dev.example.reader", capability: "chat.read" }],
    ]);
    expect(screen.getByText("Revoking a permission stops the plugin.")).toBeInTheDocument();
  });

  it("names permissions as the permission prompt does", () => {
    render(
      <PluginAuditPanel
        plugin={{
          ...plugin,
          approved_capabilities: ["ui.panel", "network.fetch"],
          audit: {
            grants: [
              { capability: "ui.panel", action: "granted", at: "2026-10-01T09:00:00Z" },
              { capability: "network.fetch", action: "granted", at: "2026-10-01T09:00:01Z" },
            ],
            encrypted_reads: {},
          },
        }}
      />,
    );
    const approved = screen.getByRole("region", { name: "Approved permissions" });
    const history = screen.getByRole("region", { name: "Permission history" });
    for (const region of [approved, history]) {
      expect(region).toHaveTextContent("Render UI Panels");
      expect(region).toHaveTextContent("Connect to listed sites");
      expect(region).not.toHaveTextContent("network.fetch");
    }
    expect(
      screen.getByRole("button", { name: "Revoke Connect to listed sites" }),
    ).toBeInTheDocument();
  });

  it("says when nothing was recorded", () => {
    render(
      <PluginAuditPanel plugin={{ ...plugin, approved_capabilities: [], audit: undefined }} />,
    );
    expect(screen.getByText("Nothing recorded yet.")).toBeInTheDocument();
    expect(screen.getAllByText("None.")).toHaveLength(2);
  });
});
