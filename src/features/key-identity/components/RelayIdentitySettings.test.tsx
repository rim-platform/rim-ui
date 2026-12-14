import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

import { createTestQueryClient } from "../../../test/utils";
import type { MyKeyIdentity } from "../api/keyIdentity";

const api = vi.hoisted(() => ({
  fetchMyKeyIdentity: vi.fn(),
  syncKeyLog: vi.fn(),
  settleDeviceKeys: vi.fn(),
  publishProfileCard: vi.fn(),
  profileCardIsStale: vi.fn(),
  profileCardRelays: vi.fn(),
}));
const caps = vi.hoisted(() => ({ identityKeys: true, identityBackup: true }));

vi.mock("../api/keyIdentity", () => api);
const own = vi.hoisted(() => ({
  view: { origin: "http://localhost:8080" as string | null, failed: false },
}));
vi.mock("../../relay/state/serverOrigin", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../relay/state/serverOrigin")>()),
  useServerOrigin: () => own.view,
}));
vi.mock("../../../core/runtime/RuntimeProvider", () => ({
  useRuntime: () => ({ platform: "desktop", capabilities: caps }),
}));
vi.mock("../../workspaces/api/useCurrentUser", () => ({
  useCurrentUser: () => ({
    data: { id: "u-alice", username: "alice", displayName: "Alice", principalId: null },
  }),
}));
vi.mock("../../relay/components/RelaySpacesSettings", () => ({
  RelaySpacesSettings: () => <p>Spaces through this relay</p>,
}));
vi.mock("../../relay/components/RelaySwitchPanel", () => ({
  RelaySwitchPanel: () => <p>Switch relays</p>,
}));
vi.mock("./IdentityKeyBackup", () => ({
  IdentityKeyBackup: () => <p>Identity key backup</p>,
}));

import { RelayIdentitySettings } from "./RelayIdentitySettings";

const enrolled: MyKeyIdentity = {
  principalId: "rimp1_alice",
  keySeq: 0,
  keyLog: [],
  devices: [],
  profileCard: null,
};

function holdsIdentityKey(holds: boolean) {
  api.fetchMyKeyIdentity.mockResolvedValue(enrolled);
  api.syncKeyLog.mockResolvedValue({ principalId: "rimp1_alice", seq: 0, holdsIdentityKey: holds });
  api.settleDeviceKeys.mockResolvedValue({ deviceId: "d-this" });
}

function renderSettings() {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RelayIdentitySettings />
    </QueryClientProvider>,
  );
}

describe("RelayIdentitySettings", () => {
  beforeEach(() => {
    caps.identityKeys = true;
    caps.identityBackup = true;
    own.view = { origin: "http://localhost:8080", failed: false };
    Object.values(api).forEach((fn) => fn.mockReset());
    api.profileCardRelays.mockReturnValue(["http://localhost:8080"]);
    api.profileCardIsStale.mockReturnValue(false);
    api.publishProfileCard.mockResolvedValue(undefined);
  });

  it("offers the relay switch, the profile card and the backup on the device with the identity key", async () => {
    holdsIdentityKey(true);
    renderSettings();

    expect(await screen.findByText("Switch relays")).toBeInTheDocument();
    expect(screen.getByText("Spaces through this relay")).toBeInTheDocument();
    expect(screen.getByText("Profile card")).toBeInTheDocument();
    expect(screen.getByText("Not published yet")).toBeInTheDocument();
    expect(screen.getByText("Identity key backup")).toBeInTheDocument();
  });

  it("says where moving relays is done on a device without the identity key", async () => {
    holdsIdentityKey(false);
    renderSettings();

    expect(
      await screen.findByText(
        "Moving to another relay is done from the device that holds the account's identity key.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("Switch relays")).toBeNull();
    expect(screen.queryByText("Profile card")).toBeNull();
    expect(screen.getByText("Identity key backup")).toBeInTheDocument();
  });

  it("leaves the backup out where this app keeps no history archive", async () => {
    caps.identityBackup = false;
    holdsIdentityKey(true);
    renderSettings();

    expect(await screen.findByText("Switch relays")).toBeInTheDocument();
    expect(screen.queryByText("Identity key backup")).toBeNull();
  });

  it("says when the relays on the card cannot be changed, and publishes no card", async () => {
    own.view = { origin: null, failed: true };
    api.profileCardIsStale.mockReturnValue(true);
    holdsIdentityKey(true);
    renderSettings();

    expect(await screen.findByText(/could not read this server's address/i)).toBeInTheDocument();
    expect(api.profileCardIsStale).not.toHaveBeenCalled();
    expect(api.publishProfileCard).not.toHaveBeenCalled();
  });

  it("publishes a stale profile card", async () => {
    api.profileCardIsStale.mockReturnValue(true);
    holdsIdentityKey(true);
    renderSettings();

    await waitFor(() => expect(api.publishProfileCard).toHaveBeenCalledWith(enrolled, "Alice"));
  });

  it("says so for an account without a key identity", async () => {
    api.fetchMyKeyIdentity.mockResolvedValue({ ...enrolled, principalId: null });
    renderSettings();

    expect(await screen.findByText("This account has no key identity.")).toBeInTheDocument();
    expect(screen.queryByText("Spaces through this relay")).toBeNull();
  });
});
