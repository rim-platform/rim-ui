import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";

import { createTestQueryClient } from "../../../test/utils";
import { limitsQueryClient } from "../../../test/limits";
import type { ServerLimits } from "../../../core/graphql/generated/schema-types";
import type { MyKeyIdentity } from "../api/keyIdentity";

const api = vi.hoisted(() => ({
  fetchMyKeyIdentity: vi.fn(),
  syncKeyLog: vi.fn(),
  settleDeviceKeys: vi.fn(),
  revokeDevice: vi.fn(),
  publishProfileCard: vi.fn(),
  profileCardIsStale: vi.fn(),
}));
const desktop = vi.hoisted(() => ({ value: true }));

vi.mock("../api/keyIdentity", () => api);
vi.mock("../../relay/state/serverOrigin", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../relay/state/serverOrigin")>()),
  useServerOrigin: () => ({ origin: "http://localhost:8080", failed: false }),
}));
vi.mock("../../relay/components/RevocationFanoutPanel", () => ({
  RevocationFanoutPanel: () => null,
}));
vi.mock("../../../core/runtime/RuntimeProvider", () => ({
  useRuntime: () => ({
    platform: "desktop",
    capabilities: { deviceKeys: desktop.value, identityKeys: desktop.value },
  }),
}));
vi.mock("../../workspaces/api/useCurrentUser", () => ({
  useCurrentUser: () => ({
    data: { id: "u-alice", username: "alice", displayName: "Alice", principalId: null },
  }),
}));

import { DeviceKeysSection } from "./DeviceKeysSection";

const notEnrolled: MyKeyIdentity = {
  principalId: null,
  keySeq: null,
  keyLog: [],
  devices: [],
  profileCard: null,
};

const enrolled: MyKeyIdentity = {
  principalId: "rimp1_alice",
  keySeq: 0,
  keyLog: [],
  devices: [
    {
      deviceId: "d-this",
      publicKey: "pk1",
      name: "Laptop",
      keySeq: 0,
      certificate: { payload: "{}", signature: "ed25519:s" },
      addedAt: "2026-10-09T07:00:00Z",
      lastUsedAt: null,
      revokedAt: null,
    },
    {
      deviceId: "d-other",
      publicKey: "pk2",
      name: "Desktop",
      keySeq: 0,
      certificate: { payload: "{}", signature: "ed25519:s" },
      addedAt: "2026-10-09T07:00:00Z",
      lastUsedAt: null,
      revokedAt: null,
    },
  ],
  profileCard: null,
};

/** Signs this app in as `deviceId`, holding the identity key or not. */
function asDevice(deviceId: string, holdsIdentityKey: boolean) {
  api.syncKeyLog.mockResolvedValue({ principalId: "rimp1_alice", seq: 0, holdsIdentityKey });
  api.settleDeviceKeys.mockResolvedValue({ deviceId });
}

/** Renders the section, against a server reporting `caps` when given. */
function renderSection(caps?: Partial<ServerLimits>) {
  const qc = caps ? limitsQueryClient(caps) : createTestQueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <DeviceKeysSection />
    </QueryClientProvider>,
  );
}

describe("DeviceKeysSection", () => {
  beforeEach(() => {
    desktop.value = true;
    Object.values(api).forEach((fn) => fn.mockReset());
    api.profileCardIsStale.mockReturnValue(false);
    api.publishProfileCard.mockResolvedValue(undefined);
  });

  it("lets the device holding the identity key remove other devices, not itself", async () => {
    api.fetchMyKeyIdentity.mockResolvedValue(enrolled);
    asDevice("d-this", true);
    api.revokeDevice.mockResolvedValue(undefined);
    renderSection();

    expect(await screen.findByRole("heading", { name: "Devices" })).toBeInTheDocument();
    const remove = await screen.findAllByRole("button", { name: /^remove$/i });
    expect(remove).toHaveLength(1);
    expect(screen.getByText(/this device$/i)).toBeInTheDocument();

    await userEvent.click(remove[0]);
    expect(screen.getByText(/remove this device\?/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /remove device/i }));

    expect(api.revokeDevice).toHaveBeenCalledWith(enrolled, "d-other");
    await waitFor(() => expect(screen.queryByText(/remove this device\?/i)).toBeNull());
  });

  it("revokes nothing when the removal is called off", async () => {
    api.fetchMyKeyIdentity.mockResolvedValue(enrolled);
    asDevice("d-this", true);
    renderSection();

    await userEvent.click(await screen.findByRole("button", { name: /^remove$/i }));
    await userEvent.click(screen.getByRole("button", { name: "Keep it" }));

    expect(screen.queryByText(/remove this device\?/i)).toBeNull();
    expect(api.revokeDevice).not.toHaveBeenCalled();
  });

  it("keeps the confirmation and says why when the removal fails", async () => {
    api.fetchMyKeyIdentity.mockResolvedValue(enrolled);
    asDevice("d-this", true);
    api.revokeDevice.mockRejectedValue(new Error("boom"));
    renderSection();

    await userEvent.click(await screen.findByRole("button", { name: /^remove$/i }));
    await userEvent.click(screen.getByRole("button", { name: /remove device/i }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByText(/remove this device\?/i)).toBeInTheDocument();
  });

  it.each([
    [5, "2 of 5 devices"],
    [2, "2 of 2 devices. This instance allows 2 devices per user."],
  ])("counts the active devices against a cap of %i", async (devicesPerUser, note) => {
    const removed = {
      ...enrolled.devices[1],
      deviceId: "d-old",
      revokedAt: "2026-10-10T07:00:00Z",
    };
    api.fetchMyKeyIdentity.mockResolvedValue({
      ...enrolled,
      devices: [...enrolled.devices, removed],
    });
    asDevice("d-this", true);
    renderSection({ devicesPerUser });

    expect(await screen.findByText("removed")).toBeInTheDocument();
    expect(screen.getByTestId("limit-note")).toHaveTextContent(note);
  });

  it("shows no device count on a server that reports no cap", async () => {
    api.fetchMyKeyIdentity.mockResolvedValue(enrolled);
    asDevice("d-this", true);
    renderSection();

    expect(await screen.findByRole("button", { name: /^remove$/i })).toBeInTheDocument();
    expect(screen.queryByTestId("limit-note")).not.toBeInTheDocument();
  });

  it("offers no removal without the identity key", async () => {
    api.fetchMyKeyIdentity.mockResolvedValue(enrolled);
    asDevice("d-other", false);
    renderSection();

    expect(
      await screen.findByText(/removed from the device that holds the account's identity key/i),
    ).toBeInTheDocument();
    expect(screen.getByText("Laptop")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^remove$/i })).toBeNull();
  });

  it("publishes a stale profile card after the devices change", async () => {
    api.fetchMyKeyIdentity.mockResolvedValue(enrolled);
    asDevice("d-this", true);
    api.profileCardIsStale.mockReturnValue(true);
    renderSection();

    await waitFor(() => expect(api.publishProfileCard).toHaveBeenCalledWith(enrolled, "Alice"));
  });

  it("offers linking a device beside the list when this device holds the identity key", async () => {
    api.fetchMyKeyIdentity.mockResolvedValue(enrolled);
    asDevice("d-this", true);
    renderSection();

    expect(await screen.findByRole("button", { name: /link a device/i })).toBeEnabled();
  });

  it("offers no linking without the identity key", async () => {
    api.fetchMyKeyIdentity.mockResolvedValue(enrolled);
    asDevice("d-other", false);
    renderSection();

    expect(await screen.findByText("Laptop")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /link a device/i })).toBeNull();
  });

  it.each([
    [5, true],
    [2, false],
  ])(
    "counts the active devices against a cap of %i before linking",
    async (devicesPerUser, canLink) => {
      const removed = {
        ...enrolled.devices[1],
        deviceId: "d-old",
        revokedAt: "2026-10-10T07:00:00Z",
      };
      api.fetchMyKeyIdentity.mockResolvedValue({
        ...enrolled,
        devices: [...enrolled.devices, removed],
      });
      asDevice("d-this", true);
      renderSection({ devicesPerUser });

      const link = await screen.findByRole("button", { name: /link a device/i });
      if (canLink) {
        expect(link).toBeEnabled();
      } else {
        expect(link).toBeDisabled();
        expect(screen.getByText("Remove a device to link another.")).toBeInTheDocument();
      }
    },
  );

  it("renders nothing for an account without a key identity", async () => {
    api.fetchMyKeyIdentity.mockResolvedValue(notEnrolled);
    const { container } = renderSection();

    await waitFor(() => expect(api.fetchMyKeyIdentity).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("heading", { name: "Devices" })).toBeNull();
  });
});
