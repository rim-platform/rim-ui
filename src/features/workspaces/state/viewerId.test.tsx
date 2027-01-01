import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));

import { queryKeys } from "../../../core/query/keys";
import {
  HOME_USER_ID,
  ownRemoteMember,
  REMOTE_USER_ID,
  startWithRemoteSpaces,
} from "../../../test/remoteSpace";
import { createTestQueryClient } from "../../../test/utils";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { callsTo, routeRequests } from "../../conversations/__fixtures__/conversations";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { useMyMembership } from "../api/useMyMembership";
import {
  isOwnEntry,
  loadViewerId,
  useViewerId,
  useViewerIds,
  viewerIdIn,
  whenViewerKnown,
} from "./viewerId";

const bob = { userId: "bob", username: "bob", displayName: "Bob", principalId: "rimp1_bob" };
let qc: QueryClient;
let listed: unknown[];

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={qc}>{children}</QueryClientProvider>
);
const memberReads = () => callsTo(requestMock, "query ServerMembers");

beforeEach(() => {
  qc = createTestQueryClient();
  listed = [bob, ownRemoteMember];
  requestMock.mockReset();
  routeRequests(requestMock, { "query ServerMembers": () => ({ serverMembers: listed }) });
  startWithRemoteSpaces({ away: "workspace", "away-dms": "direct" });
});

afterEach(() => {
  useRelayStore.getState().reset();
  useAuthStore.setState({ session: null });
});

describe("the viewer's id in a space of this server", () => {
  it("is the signed-in user id at once, and asks for no members", () => {
    for (const space of ["ws-1", "direct-home", null, undefined]) {
      expect(viewerIdIn(space, qc)).toBe(HOME_USER_ID);
      expect(renderHook(() => useViewerId(space), { wrapper }).result.current).toBe(HOME_USER_ID);
    }
    const { result } = renderHook(() => useViewerIds(["ws-1", "ws-2"]), { wrapper });
    expect(result.current("ws-1")).toBe(HOME_USER_ID);
    expect(requestMock).not.toHaveBeenCalled();
  });

  it("is the signed-in user id for any space while the relay has not started", () => {
    useRelayStore.getState().reset();
    expect(viewerIdIn("away", qc)).toBe(HOME_USER_ID);
  });

  it("is handed to an event's handler before the call returns", () => {
    const handle = vi.fn();
    whenViewerKnown("ws-1", qc, handle);
    expect(handle).toHaveBeenCalledWith(HOME_USER_ID);
  });

  it("is nothing when nobody is signed in", () => {
    useAuthStore.setState({ session: null });
    expect(viewerIdIn("ws-1", qc)).toBeUndefined();
    expect(viewerIdIn("away", qc)).toBeUndefined();
  });
});

describe("the viewer's id in a space of another server", () => {
  it("is not known until the members load, and then is the entry with the viewer's key identity", async () => {
    for (const space of ["away", "away-dms"]) {
      expect(viewerIdIn(space, qc)).toBeUndefined();
      const { result } = renderHook(() => useViewerId(space), { wrapper });
      expect(result.current).toBeUndefined();
      await waitFor(() => expect(result.current).toBe(REMOTE_USER_ID));
      expect(viewerIdIn(space, qc)).toBe(REMOTE_USER_ID);
    }
  });

  it("stays unknown when the members cannot be read or do not name the viewer", async () => {
    listed = [bob];
    expect(await loadViewerId("away", qc)).toBeUndefined();
    requestMock.mockRejectedValue(new Error("unreachable"));
    expect(await loadViewerId("away-dms", qc)).toBeUndefined();
    const handle = vi.fn();
    whenViewerKnown("away-dms", qc, handle);
    await vi.waitFor(() => expect(handle).toHaveBeenCalledWith(undefined));
  });

  it("is kept while a list without the viewer is cached, and follows a list that names another", () => {
    const list = (members: unknown[]) => qc.setQueryData(queryKeys.serverMembers("away"), members);
    list([bob, ownRemoteMember]);
    expect(viewerIdIn("away", qc)).toBe(REMOTE_USER_ID);
    list([bob]);
    expect(viewerIdIn("away", qc)).toBe(REMOTE_USER_ID);
    qc.clear();
    expect(viewerIdIn("away", qc)).toBe(REMOTE_USER_ID);
    list([{ ...ownRemoteMember, userId: "me-again" }]);
    expect(viewerIdIn("away", qc)).toBe("me-again");
  });

  it("is forgotten at sign-out and with another account", () => {
    qc.setQueryData(queryKeys.serverMembers("away"), [ownRemoteMember]);
    expect(viewerIdIn("away", qc)).toBe(REMOTE_USER_ID);
    qc.clear();

    useAuthStore.getState().clearSession();
    useAuthStore.getState().setSession({ userId: HOME_USER_ID });
    expect(viewerIdIn("away", qc)).toBeUndefined();

    qc.setQueryData(queryKeys.serverMembers("away"), [ownRemoteMember]);
    useAuthStore.getState().setSession({ userId: "someone-else" });
    expect(viewerIdIn("away", qc)).toBeUndefined();
  });

  it("reaches an event's handler once the members were read, with one request for many events", async () => {
    const seen: (string | undefined)[] = [];
    for (let i = 0; i < 3; i++) whenViewerKnown("away", qc, (id) => seen.push(id));
    expect(seen).toEqual([]);
    await vi.waitFor(() => expect(seen).toEqual(Array(3).fill(REMOTE_USER_ID)));
    expect(memberReads()).toHaveLength(1);
  });

  it("does not reach the handler when the account changed meanwhile", async () => {
    const handle = vi.fn();
    whenViewerKnown("away", qc, handle);
    useAuthStore.setState({ session: { userId: "someone-else" } });
    await vi.waitFor(() => expect(qc.isFetching()).toBe(0));
    await Promise.resolve();
    expect(handle).not.toHaveBeenCalled();
  });

  it("is answered for each space of a list, reading only the members of the remote ones", async () => {
    const { result } = renderHook(() => useViewerIds(["ws-1", "away", "away"]), { wrapper });
    expect(result.current("away")).toBeUndefined();
    await waitFor(() => expect(result.current("away")).toBe(REMOTE_USER_ID));
    expect(result.current("ws-1")).toBe(HOME_USER_ID);
    expect(memberReads().map((v) => v.serverId)).toEqual(["away"]);
  });

  it("becomes known in a mounted component when the relay lists the space", async () => {
    const { result } = renderHook(() => useViewerId("late"), { wrapper });
    expect(result.current).toBe(HOME_USER_ID);
    act(() => startWithRemoteSpaces({ late: "workspace" }));
    await waitFor(() => expect(result.current).toBe(REMOTE_USER_ID));
  });
});

describe("the viewer's entry in a member list", () => {
  it("is matched by user id or key identity, never by what is not known", () => {
    const passwordOnly = { userId: "u", principalId: null };
    expect(isOwnEntry(passwordOnly, {})).toBe(false);
    expect(isOwnEntry(passwordOnly, { userId: "u" })).toBe(true);
    expect(isOwnEntry(ownRemoteMember, { userId: "me", principalId: "rimp1_me" })).toBe(true);
    expect(isOwnEntry(bob, { userId: "me", principalId: "rimp1_me" })).toBe(false);
  });

  it("is found for the viewer's membership of this server's workspace", async () => {
    listed = [bob, { ...ownRemoteMember, userId: HOME_USER_ID }];
    const { result } = renderHook(() => useMyMembership("ws-1"), { wrapper });
    await waitFor(() => expect(result.current?.userId).toBe(HOME_USER_ID));
  });
});
