import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderWithProviders } from "../../../test/utils";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { useShellStore } from "../../../shell/state/useShellStore";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import { useQuickAccessStore } from "../../commands/state/useQuickAccessStore";
import { queryKeys } from "../../../core/query/keys";
import { queryClient } from "../../../core/query/queryClient";

const inbox = vi.hoisted(() => ({ fetchInboxConversations: vi.fn() }));
const relayApi = vi.hoisted(() => ({
  fetchConversationPredecessor: vi.fn(),
  fetchDmRequests: vi.fn(),
  fetchContacts: vi.fn(),
  fetchBlockedPrincipals: vi.fn(),
  blockPrincipal: vi.fn(),
  unblockPrincipal: vi.fn(),
}));
vi.mock("../api/useInboxConversations", () => inbox);
vi.mock("../../relay/api/relayApi", () => relayApi);
vi.mock("../../workspaces/api/useServerMembers", () => ({
  useServerMembers: () => ({ data: [{ userId: "me-there", principalId: "rimp1_me" }] }),
}));
vi.mock("../../workspaces/hooks/useMemberLookup", () => ({
  useMemberLookup: (serverId: string) => ({
    resolve: (userId: string) => ({
      displayName: serverId === "remote-space" ? (userId === "me-there" ? "Me" : "Alice") : "Carol",
    }),
    map: new Map(),
  }),
}));

import { makeDmRequest } from "../../relay/__fixtures__/dmRequests";
import { DirectConversationList } from "./DirectConversationList";
import { ConversationSelectionRuntime } from "./ConversationSelectionRuntime";

function dm(id: string, serverId: string, memberIds = ["u1", "u2"]) {
  return {
    id,
    serverId,
    title: null,
    conversationType: "DIRECT",
    memberIds,
    memberCount: 2,
    isMember: true,
    encryptedAt: "2026-10-10T00:00:00Z",
    effectiveNotificationLevel: "ALL",
  };
}

beforeEach(() => {
  useAuthStore.setState({ session: { userId: "u1" } });
  useRelayStore.getState().reset();
  useRelayStore
    .getState()
    .setStarted(
      { serverId: "rims1_relay", roles: ["host", "relay"], directSpaceId: "direct-1" },
      { endpoint: "e", userId: "u1", principalId: "rimp1_me", deviceId: "d1" },
      [
        { account: "a", spaceId: "remote-space", hostServerId: "rims1_other", kind: "direct" },
        { account: "a", spaceId: "remote-ws", hostServerId: "rims1_other", kind: "workspace" },
      ],
    );
  useWorkspaceStore.setState({ workspaceId: "direct-1" });
  useShellStore.getState().setSelectedConversationId("local-dm");
  inbox.fetchInboxConversations.mockImplementation(async (spaceId: string) => ({
    items:
      spaceId === "direct-1"
        ? [dm("local-dm", "direct-1")]
        : [dm("remote-dm", "remote-space", ["me-there", "u2"])],
    pageInfo: { hasNext: false, hasPrev: false },
  }));
  relayApi.fetchDmRequests.mockResolvedValue([]);
  relayApi.fetchContacts.mockResolvedValue([]);
  relayApi.fetchConversationPredecessor.mockImplementation(async (_s: string, id: string) => ({
    id,
    memberIds: [],
    predecessor: null,
  }));
});

describe("DirectConversationList", () => {
  it("lists the DMs of this relay's direct space and those homed on other relays", async () => {
    renderWithProviders(
      <>
        <ConversationSelectionRuntime />
        <DirectConversationList />
      </>,
    );
    expect(await screen.findByText("Carol")).toBeInTheDocument();
    expect(await screen.findByText("Alice")).toBeInTheDocument();
    expect(inbox.fetchInboxConversations).toHaveBeenCalledWith("remote-space");
  });

  it("names the other person of a DM on another server, whoever it lists first", async () => {
    inbox.fetchInboxConversations.mockImplementation(async (spaceId: string) => ({
      items:
        spaceId === "direct-1"
          ? []
          : [
              dm("remote-1", "remote-space", ["me-there", "u2"]),
              dm("remote-2", "remote-space", ["u2", "me-there"]),
            ],
      pageInfo: { hasNext: false, hasPrev: false },
    }));
    renderWithProviders(<DirectConversationList />);
    expect(await screen.findAllByText("Alice")).toHaveLength(2);
    expect(screen.queryByText("Me")).toBeNull();
  });

  it("switches to the conversation's own space when it is opened", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <ConversationSelectionRuntime />
        <DirectConversationList />
      </>,
    );
    await user.click(await screen.findByText("Alice"));
    await waitFor(() => expect(useWorkspaceStore.getState().workspaceId).toBe("remote-space"));
    expect(useShellStore.getState().selectedConversationId).toBe("remote-dm");
  });

  it("opens its first DM under a main-area plugin panel, and closes the panel when one is clicked", async () => {
    useShellStore.getState().setSelectedConversationId(null);
    useShellStore.getState().openPluginPanel("chat.rim.k8s-pods", "pods", "main_area");
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <ConversationSelectionRuntime />
        <DirectConversationList />
      </>,
    );

    await waitFor(() => expect(useShellStore.getState().selectedConversationId).toBe("local-dm"));
    expect(useShellStore.getState().activePluginPanel).not.toBeNull();

    await user.click(await screen.findByText("Alice"));
    await waitFor(() => expect(useShellStore.getState().selectedConversationId).toBe("remote-dm"));
    expect(useShellStore.getState().activePluginPanel).toBeNull();
  });

  it("shows an open draft first and opens no conversation while it is open", async () => {
    const dan = { principalId: "rimp1_dan", relayUrls: [], name: "Dan" };
    useShellStore.getState().openDraftDirect({ spaceId: "direct-1", member: dan });
    renderWithProviders(
      <>
        <ConversationSelectionRuntime />
        <DirectConversationList />
      </>,
    );

    const draftRow = (await screen.findByText("New message to Dan")).closest("li")!;
    expect(draftRow).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByRole("option")[0]).toBe(draftRow);
    await screen.findByText("Carol");
    expect(useShellStore.getState().selectedConversationId).toBeNull();

    // Without the draft, the first conversation of the space opens.
    act(() => useShellStore.getState().setSelectedConversationId(null));
    await waitFor(() => expect(useShellStore.getState().selectedConversationId).toBe("local-dm"));
    expect(screen.queryByText("New message to Dan")).not.toBeInTheDocument();
  });

  it("heads the list with requests from outside every workspace, leaving a workspace's out", async () => {
    relayApi.fetchDmRequests.mockResolvedValue([
      makeDmRequest("r1", "rims1_relay", "direct-1"),
      makeDmRequest("r2", "rims1_other", "remote-space"),
      makeDmRequest("r3", "rims1_other", "remote-ws"),
    ]);
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <ConversationSelectionRuntime />
        <DirectConversationList />
      </>,
    );
    await user.click(await screen.findByRole("button", { name: "Requests (2)" }));
    expect(useShellStore.getState().mainSurface).toEqual({
      kind: "dm-requests",
      workspaceId: null,
    });
  });

  it("shows no requests row without pending requests", async () => {
    renderWithProviders(
      <>
        <ConversationSelectionRuntime />
        <DirectConversationList />
      </>,
    );
    await screen.findByText("Carol");
    await waitFor(() => expect(relayApi.fetchDmRequests).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: /^Requests/ })).not.toBeInTheDocument();
  });

  it("opens a row's menu with right click, about the conversation's own space", async () => {
    // The app's cache, which the keybind assigner reads the row's conversation from.
    queryClient.setQueryData(queryKeys.conversations("remote-space"), {
      items: [dm("remote-dm", "remote-space")],
    });
    renderWithProviders(
      <>
        <ConversationSelectionRuntime />
        <DirectConversationList />
      </>,
    );
    fireEvent.contextMenu((await screen.findByText("Alice")).closest("button")!);
    const menu = screen.getByRole("menu", { name: "Conversation actions" });
    const labels = within(menu)
      .getAllByRole("menuitem")
      .map((el) => el.getAttribute("aria-label") ?? el.firstElementChild?.textContent);
    expect(labels).toEqual(["Notifications: All messages", "Assign keybind…"]);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Assign keybind…" }));
    await waitFor(() =>
      expect(useQuickAccessStore.getState().target).toEqual({
        kind: "dm",
        conversationId: "remote-dm",
        serverId: "remote-space",
        label: "Alice",
      }),
    );
    // The menu acts on the row without opening it.
    expect(useWorkspaceStore.getState().workspaceId).toBe("direct-1");
    queryClient.clear();
  });
});
