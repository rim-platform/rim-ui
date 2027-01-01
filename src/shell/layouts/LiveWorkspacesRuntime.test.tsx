import { act, render, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ws = vi.hoisted(() => ({ log: [] as string[], connected: new Set<() => void>() }));
vi.mock("../../core/graphql/wsClient", () => ({
  wsClient: {
    subscribe: ({ variables }: { variables: { workspaceId: string } }) => {
      ws.log.push(`+${variables.workspaceId}`);
      return () => ws.log.push(`-${variables.workspaceId}`);
    },
  },
  onWsConnected: (handler: () => void) => {
    ws.connected.add(handler);
    return () => ws.connected.delete(handler);
  },
}));
const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
vi.mock("../../features/workspaces/api/useMyServers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../features/workspaces/api/useMyServers")>()),
  useMyServers: () => ({
    data: ["ws-1", "ws-2", "ws-3"].map((id) => ({ id, name: id, owner: null })),
  }),
}));
vi.mock("../../features/updater/api/serverCapabilities", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../features/updater/api/serverCapabilities")>()),
  spaceHasCapability: () => Promise.resolve(false),
}));
// The set that windows on other workspaces make.
const live = vi.hoisted(() => ({ ids: [] as readonly string[], tell: () => {} }));
vi.mock("../../features/workspaces/state/liveWorkspaces", async () => {
  const { useSyncExternalStore } = await import("react");
  const liveWorkspaces = () => live.ids;
  const subscribe = (listener: () => void) => {
    live.tell = listener;
    return () => {};
  };
  return {
    liveWorkspaces,
    useLiveWorkspaces: () => useSyncExternalStore(subscribe, liveWorkspaces),
  };
});

import { useAuthStore } from "../../features/auth/state/useAuthStore";
import { useMutedStore } from "../../features/conversations/state/useMutedStore";
import { usePresenceStore } from "../../features/presence/state/usePresenceStore";
import { useRelayStore } from "../../features/relay/state/useRelayStore";
import { useToastStore } from "../../shared/toast/useToastStore";
import { DIRECT_SPACE_ID, startRelayWithDirectSpace } from "../../test/directSpace";
import { createTestQueryClient } from "../../test/utils";
import { LiveWorkspacesRuntime } from "./LiveWorkspacesRuntime";

/** The workspaces asked about in requests for `root`, in order. */
function askedFor(root: string): string[] {
  return requestMock.mock.calls
    .filter(([document]) => String(document).includes(`${root}(`))
    .map(([, variables]) => variables.workspaceId ?? variables.serverId);
}

function setLive(...ids: string[]) {
  act(() => {
    live.ids = ids;
    live.tell();
  });
}

function show(...ids: string[]) {
  live.ids = ids;
  const client = createTestQueryClient();
  client.setDefaultOptions({ queries: { retry: false, gcTime: Infinity } });
  return render(
    <QueryClientProvider client={client}>
      <LiveWorkspacesRuntime />
    </QueryClientProvider>,
  );
}

describe("the runtimes of the live workspaces", () => {
  beforeEach(() => {
    ws.log = [];
    requestMock.mockReset();
    requestMock.mockImplementation(async (document: string, variables: Record<string, string>) => {
      const id = variables?.workspaceId ?? variables?.serverId;
      if (document.includes("unreadCounts(")) return { unreadCounts: [] };
      if (document.includes("mutedConversations(")) {
        return { mutedConversations: [{ conversationId: `muted in ${id}`, mutedUntil: null }] };
      }
      if (document.includes("workspacePresence(")) {
        return {
          workspacePresence: [{ userId: `person of ${id}`, status: "ONLINE", lastSeenAt: "" }],
        };
      }
      return new Promise(() => {});
    });
    useAuthStore.setState({ session: { userId: "u1" } });
    usePresenceStore.setState({ presenceMap: {}, sourceOf: {}, selfId: null });
    useMutedStore.getState().reset();
    startRelayWithDirectSpace();
  });

  afterEach(() => {
    useRelayStore.getState().reset();
    useAuthStore.setState({ session: null });
    useToastStore.setState({ toasts: [] });
  });

  it("subscribes each live workspace and the direct space once, whatever moves between them", () => {
    const { unmount } = show("ws-1", "ws-2");
    expect(ws.log).toEqual(["+ws-1", "+ws-2", `+${DIRECT_SPACE_ID}`]);
    setLive("ws-2", "ws-1");
    setLive(DIRECT_SPACE_ID, "ws-1", "ws-2");
    expect(ws.log).toHaveLength(3);
    setLive("ws-1");
    expect(ws.log.slice(3)).toEqual(["-ws-2"]);
    setLive();
    expect(ws.log.slice(4)).toEqual(["-ws-1"]);
    unmount();
    expect(ws.log.slice(5)).toEqual([`-${DIRECT_SPACE_ID}`]);
  });

  it("keeps the mutes and the presence of each, and reads every workspace's counts once", async () => {
    show("ws-1", "ws-2");
    await waitFor(() =>
      expect([...useMutedStore.getState().mutedIds].sort()).toEqual([
        "muted in ws-1",
        "muted in ws-2",
      ]),
    );
    await waitFor(() =>
      expect(usePresenceStore.getState().presenceMap).toMatchObject({
        "person of ws-1": "ONLINE",
        "person of ws-2": "ONLINE",
      }),
    );
    await waitFor(() => expect(askedFor("unreadCounts").sort()).toEqual(["ws-1", "ws-2", "ws-3"]));
  });

  it("leaves a status an event brought when another workspace becomes live", async () => {
    show("ws-1");
    const person = () => usePresenceStore.getState().presenceMap["person of ws-1"];
    await waitFor(() => expect(person()).toBe("ONLINE"));
    act(() => usePresenceStore.getState().setPresence("person of ws-1", "AWAY", "ws-1"));
    setLive("ws-1", "ws-2");
    await waitFor(() => expect(askedFor("workspacePresence")).toEqual(["ws-1", "ws-2"]));
    await waitFor(() =>
      expect(usePresenceStore.getState().presenceMap["person of ws-2"]).toBe("ONLINE"),
    );
    expect(person()).toBe("AWAY");
  });

  it("reads a workspace that joined late again on the next reconnect, with one toast", async () => {
    show("ws-1");
    act(() => ws.connected.forEach((handler) => handler()));
    setLive("ws-1", "ws-2");
    await waitFor(() => expect(askedFor("mutedConversations")).toEqual(["ws-1", "ws-2"]));
    expect(useToastStore.getState().toasts).toEqual([]);

    act(() => ws.connected.forEach((handler) => handler()));
    await waitFor(() =>
      expect(askedFor("mutedConversations")).toEqual(["ws-1", "ws-2", "ws-1", "ws-2"]),
    );
    expect(useToastStore.getState().toasts.map((toast) => toast.title)).toEqual(["Reconnected"]);
  });
});
