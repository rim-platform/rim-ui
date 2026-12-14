import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

vi.mock("../../auth/components/SignOutOtherSessions", () => ({
  SignOutOtherSessions: () => null,
}));
vi.mock("../../account-deletion/components/AccountDeletionSection", () => ({
  AccountDeletionSection: () => null,
}));

const keys = vi.hoisted(() => ({
  fetchMyKeyIdentity: vi.fn(),
  syncKeyLog: vi.fn(),
  settleDeviceKeys: vi.fn(),
  revokeDevice: vi.fn(),
  publishProfileCard: vi.fn(),
  profileCardIsStale: vi.fn(),
}));
vi.mock("../../key-identity/api/keyIdentity", () => keys);
vi.mock("../../relay/components/RevocationFanoutPanel", () => ({
  RevocationFanoutPanel: () => null,
}));
vi.mock("../../relay/state/serverOrigin", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../relay/state/serverOrigin")>()),
  useServerOrigin: () => ({ origin: "http://localhost:8080", failed: false }),
}));
vi.mock("../../../core/runtime/RuntimeProvider", () => ({
  useRuntime: () => ({
    platform: "desktop",
    capabilities: { deviceKeys: true, identityKeys: true },
  }),
}));

import { queryKeys } from "../../../core/query/keys";
import { createTestQueryClient } from "../../../test/utils";
import { useAppDialogStore } from "../../commands/state/useAppDialogStore";
import { AccountSettings } from "./AccountSettings";

const device = (deviceId: string, name: string) => ({
  deviceId,
  publicKey: `pk-${deviceId}`,
  name,
  keySeq: 0,
  certificate: { payload: "{}", signature: "ed25519:s" },
  addedAt: "2026-10-09T07:00:00Z",
  lastUsedAt: null,
  revokedAt: null,
});

const identity = {
  principalId: "rimp1_ada",
  keySeq: 0,
  keyLog: [],
  devices: [device("d-this", "Laptop"), device("d-other", "Phone")],
  profileCard: null,
};

/** Makes this app the device `d-this`, holding the identity key or not. */
function holdsIdentityKey(holds: boolean) {
  keys.syncKeyLog.mockResolvedValue({ principalId: "rimp1_ada", seq: 0, holdsIdentityKey: holds });
  keys.settleDeviceKeys.mockResolvedValue({ deviceId: "d-this" });
}

function renderAccount() {
  const qc = createTestQueryClient();
  qc.setQueryDefaults(queryKeys.me, { staleTime: Infinity, gcTime: Infinity });
  qc.setQueryData(queryKeys.me, { id: "u-1", username: "ada", displayName: "Ada" });
  render(
    <QueryClientProvider client={qc}>
      <AccountSettings onNavigateToWorkspace={vi.fn()} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  useAppDialogStore.getState().close();
});

beforeEach(() => {
  Object.values(keys).forEach((fn) => fn.mockReset());
  keys.fetchMyKeyIdentity.mockResolvedValue(identity);
  keys.profileCardIsStale.mockReturnValue(false);
  keys.publishProfileCard.mockResolvedValue(undefined);
  keys.revokeDevice.mockResolvedValue(undefined);
  holdsIdentityKey(true);
});

describe("AccountSettings", () => {
  it("is titled Account & devices and has no status section", async () => {
    renderAccount();
    expect(await screen.findByRole("heading", { name: "Account & devices" })).toBeInTheDocument();
    expect(screen.queryByText(/status/i)).toBeNull();
    expect(screen.queryByRole("button", { name: "Set status" })).toBeNull();
  });

  it("lists the devices and asks before removing one", async () => {
    renderAccount();
    expect(await screen.findByRole("heading", { name: "Devices" })).toBeInTheDocument();
    expect(screen.getByText("Phone")).toBeInTheDocument();
    const remove = await screen.findAllByRole("button", { name: "Remove" });
    expect(remove).toHaveLength(1);

    fireEvent.click(remove[0]!);
    expect(keys.revokeDevice).not.toHaveBeenCalled();
    expect(screen.getByText(/remove this device\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove device" }));

    await waitFor(() => expect(keys.revokeDevice).toHaveBeenCalledWith(identity, "d-other"));
  });

  it("offers no removal on a device without the identity key", async () => {
    holdsIdentityKey(false);
    renderAccount();
    expect(await screen.findByText(/this device/i)).toBeInTheDocument();
    expect(screen.getByText("Phone")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
  });

  it("signs out with app.sign_out, which opens the sign-out dialog", async () => {
    renderAccount();
    fireEvent.click(await screen.findByRole("button", { name: "Sign out..." }));
    await waitFor(() => expect(useAppDialogStore.getState().dialog).toBe("signOut"));
  });
});
