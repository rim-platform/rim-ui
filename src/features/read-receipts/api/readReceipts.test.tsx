import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));

import { queryKeys } from "../../../core/query/keys";
import { queryClient } from "../../../core/query/queryClient";
import { fakeServerInfo } from "../../../test/serverInfo";
import { callsTo, routeRequests } from "../../conversations/__fixtures__/conversations";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { READ_RECEIPTS } from "../../updater/api/serverCapabilities";
import {
  advanceReceipt,
  sendReadReceipt,
  useDirectReadReceipt,
  useMyReadReceipts,
  useSetMyReadReceipts,
} from "./readReceipts";

const receipt = { peerReadUpTo: "2026-12-29T10:00:00Z", myReadUpTo: null };
let readReceipts: boolean | null;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

/** Whether the person's own server, and the host of `remote`, list the capability. */
function serve(own: boolean, host: boolean) {
  queryClient.setQueryData(
    queryKeys.serverInfo,
    fakeServerInfo({}, { capabilities: own ? [READ_RECEIPTS] : [] }),
  );
  queryClient.setQueryData(
    queryKeys.hostCapabilities("rims1_host"),
    host ? [READ_RECEIPTS] : ["read_marker"],
  );
}

beforeEach(() => {
  queryClient.clear();
  readReceipts = null;
  requestMock.mockReset();
  routeRequests(requestMock, {
    "query MyReadReceipts": () => ({ myDmSettings: { readReceipts } }),
    "mutation SetMyReadReceipts": (vars) => ({ setMyReadReceipts: { readReceipts: vars.on } }),
    "query DirectReadReceipt": () => ({ directReadReceipt: receipt }),
    "mutation SendReadReceipt": () => ({ sendReadReceipt: true }),
  });
  useRelayStore.getState().reset();
  useRelayStore.setState({
    spaces: { remote: { id: "remote", hostServerId: "rims1_host", kind: "direct" } as never },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useMyReadReceipts", () => {
  it.each([
    [null, "unanswered"],
    [true, "on"],
    [false, "off"],
  ])("reads %s as %s, naming no workspace", async (answer, choice) => {
    serve(true, false);
    readReceipts = answer;
    const { result } = renderHook(() => useMyReadReceipts(), { wrapper });
    await waitFor(() => expect(result.current.data).toBe(choice));
    // Without a workspace among the variables the request goes to the person's own server.
    expect(callsTo(requestMock, "query MyReadReceipts")).toEqual([{}]);
  });

  it("asks a server without the capability nothing, whatever a host lists", async () => {
    serve(false, true);
    const { result } = renderHook(() => useMyReadReceipts(), { wrapper });
    await waitFor(() => expect(result.current.data).toBe("unsupported"));
    expect(requestMock).not.toHaveBeenCalled();
  });
});

describe("useSetMyReadReceipts", () => {
  it.each([
    [true, "on"],
    [false, "off"],
  ])("saves %s on the person's own server and keeps the answer", async (on, choice) => {
    const { result } = renderHook(() => useSetMyReadReceipts(), { wrapper });
    await act(() => result.current.mutateAsync(on));
    expect(callsTo(requestMock, "mutation SetMyReadReceipts")).toEqual([{ on }]);
    expect(queryClient.getQueryData(queryKeys.myReadReceipts)).toBe(choice);
  });

  it("drops a read under way, which may answer from before the change", async () => {
    let answer: (value: unknown) => void = () => {};
    const read = queryClient
      .fetchQuery({
        queryKey: queryKeys.myReadReceipts,
        queryFn: () => new Promise((resolve) => (answer = resolve)),
      })
      .catch(() => "dropped");
    const { result } = renderHook(() => useSetMyReadReceipts(), { wrapper });
    await act(() => result.current.mutateAsync(false));
    answer("on");
    await expect(read).resolves.toBe("dropped");
    expect(queryClient.getQueryData(queryKeys.myReadReceipts)).toBe("off");
  });
});

describe("useDirectReadReceipt", () => {
  function read(workspaceId: string, direct = true) {
    return renderHook(() => useDirectReadReceipt(workspaceId, "conv-1", direct), { wrapper });
  }

  it.each([
    ["local", true, false],
    ["remote", false, true],
  ])("asks the host of %s when that host has receipts", async (workspaceId, own, host) => {
    serve(own, host);
    const { result } = read(workspaceId);
    await waitFor(() => expect(result.current.data).toEqual(receipt));
    expect(callsTo(requestMock, "query DirectReadReceipt")).toEqual([
      { workspaceId, conversationId: "conv-1" },
    ]);
  });

  it.each([
    ["local", false, true],
    ["remote", true, false],
  ])("is null for %s when its host has none, and asks nothing", async (workspaceId, own, host) => {
    serve(own, host);
    const { result } = read(workspaceId);
    await waitFor(() => expect(result.current.data).toBeNull());
    expect(requestMock).not.toHaveBeenCalled();
  });

  it("asks nothing for a channel or a group", async () => {
    serve(true, true);
    const { result } = read("local", false);
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(result.current.data).toBeUndefined();
    expect(requestMock).not.toHaveBeenCalled();
  });

  it.each([
    ["remote", 2],
    ["local", 1],
  ])("has read the receipts of %s %i times after a minute", async (workspaceId, times) => {
    vi.useFakeTimers();
    serve(true, true);
    read(workspaceId);
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    expect(callsTo(requestMock, "query DirectReadReceipt")).toHaveLength(times);
  });
});

describe("sendReadReceipt", () => {
  it("names the workspace in its input, which routes it to the host", async () => {
    const input = { workspaceId: "remote", conversationId: "conv-1", readUpTo: "2026-12-29" };
    await sendReadReceipt(input);
    expect(callsTo(requestMock, "mutation SendReadReceipt")).toEqual([{ input }]);
  });
});

describe("advanceReceipt", () => {
  const key = queryKeys.directReadReceipt("local", "conv-1");
  const advance = (side: "myReadUpTo" | "peerReadUpTo", time: string) =>
    advanceReceipt(queryClient, "local", "conv-1", side, time);

  it("moves one side forward, to the microsecond, and never back", () => {
    queryClient.setQueryData(key, receipt);
    advance("peerReadUpTo", "2026-12-29T10:00:00.000001Z");
    advance("myReadUpTo", "2026-12-29T09:00:00Z");
    const moved = {
      peerReadUpTo: "2026-12-29T10:00:00.000001Z",
      myReadUpTo: "2026-12-29T09:00:00Z",
    };
    expect(queryClient.getQueryData(key)).toEqual(moved);
    advance("peerReadUpTo", "2026-12-29T10:00:00Z");
    advance("myReadUpTo", "not a time");
    expect(queryClient.getQueryData(key)).toEqual(moved);
  });

  it("caches nothing for a conversation without receipts", () => {
    advance("peerReadUpTo", "2026-12-29T10:00:00Z");
    expect(queryClient.getQueryData(key)).toBeUndefined();
    queryClient.setQueryData(key, null);
    advance("peerReadUpTo", "2026-12-29T10:00:00Z");
    expect(queryClient.getQueryData(key)).toBeNull();
  });
});
