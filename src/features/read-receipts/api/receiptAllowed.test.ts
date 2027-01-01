import { beforeEach, describe, expect, it, vi } from "vitest";

const relayApi = vi.hoisted(() => ({ fetchDmRequests: vi.fn(), fetchBlockedPrincipals: vi.fn() }));
vi.mock("../../relay/api/relayApi", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...relayApi,
}));
const fetchServerMembers = vi.hoisted(() => vi.fn());
vi.mock("../../workspaces/api/useServerMembers", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchServerMembers,
}));

import { DmRequestStatus } from "../../../core/graphql/generated/schema-types";
import { queryKeys } from "../../../core/query/keys";
import { queryClient } from "../../../core/query/queryClient";
import { makeDmRequest } from "../../relay/__fixtures__/dmRequests";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { receiptAllowed } from "./receiptAllowed";

const blockedBob = { principalId: "rimp1_bob", blockedAt: "2026-12-01T00:00:00Z" };
/** The requests the person's server holds, by status. */
let requests: Partial<Record<DmRequestStatus, unknown[]>>;

function request(conversationId: string) {
  return makeDmRequest("r-1", "rims1_host", "remote", { conversationId });
}

beforeEach(() => {
  queryClient.clear();
  // A failed read is not tried again within a test.
  queryClient.setDefaultOptions({ queries: { retry: false } });
  requests = {};
  relayApi.fetchDmRequests.mockReset();
  relayApi.fetchDmRequests.mockImplementation(async (status: DmRequestStatus) => [
    ...(requests[status] ?? []),
  ]);
  relayApi.fetchBlockedPrincipals.mockReset();
  relayApi.fetchBlockedPrincipals.mockResolvedValue([{ ...blockedBob, principalId: "rimp1_eve" }]);
  fetchServerMembers.mockReset();
  fetchServerMembers.mockResolvedValue([
    { userId: "me", principalId: "rimp1_me" },
    { userId: "bob", principalId: "rimp1_bob" },
    { userId: "carl", principalId: null },
  ]);
  useRelayStore.getState().reset();
  useRelayStore.setState({
    spaces: { remote: { id: "remote", hostServerId: "rims1_host", kind: "direct" } as never },
  });
});

describe("receiptAllowed", () => {
  it("leaves a conversation this server hosts to the server, and asks nothing", async () => {
    await expect(receiptAllowed("local", "conv-1", "bob")).resolves.toBe(true);
    await expect(receiptAllowed("local", "conv-1", undefined)).resolves.toBe(true);
    expect(relayApi.fetchDmRequests).not.toHaveBeenCalled();
    expect(relayApi.fetchBlockedPrincipals).not.toHaveBeenCalled();
  });

  it("allows one on another server with no request and nobody blocked", async () => {
    requests = {
      [DmRequestStatus.PENDING]: [request("another")],
      [DmRequestStatus.IGNORED]: [request("another")],
    };
    await expect(receiptAllowed("remote", "conv-1", "bob")).resolves.toBe(true);
  });

  it.each([DmRequestStatus.PENDING, DmRequestStatus.IGNORED])(
    "refuses while its request is %s",
    async (status) => {
      requests = { [status]: [request("conv-1")] };
      await expect(receiptAllowed("remote", "conv-1", "bob")).resolves.toBe(false);
    },
  );

  it("refuses when the person blocked the other member", async () => {
    relayApi.fetchBlockedPrincipals.mockResolvedValue([blockedBob]);
    await expect(receiptAllowed("remote", "conv-1", "bob")).resolves.toBe(false);
  });

  it.each([
    ["not given", undefined],
    ["not in the member list", "zoe"],
    ["without a principal id", "carl"],
  ])("refuses when the other member is %s", async (_name, peer) => {
    await expect(receiptAllowed("remote", "conv-1", peer)).resolves.toBe(false);
  });

  it.each([
    ["pending requests", DmRequestStatus.PENDING],
    ["ignored requests", DmRequestStatus.IGNORED],
  ])("refuses when the %s cannot be read", async (_name, failing) => {
    relayApi.fetchDmRequests.mockImplementation(async (status: DmRequestStatus) => {
      if (status === failing) throw new Error("unreachable");
      return [];
    });
    await expect(receiptAllowed("remote", "conv-1", "bob")).resolves.toBe(false);
  });

  it("refuses when the members or the blocked people cannot be read", async () => {
    fetchServerMembers.mockRejectedValueOnce(new Error("unreachable"));
    await expect(receiptAllowed("remote", "conv-1", "bob")).resolves.toBe(false);
    // The answer of a server that does not know the list.
    relayApi.fetchBlockedPrincipals.mockRejectedValue(
      Object.assign(new Error("refused"), {
        response: { errors: [{ message: 'Unknown field "myBlockedPrincipals" on type "Query".' }] },
      }),
    );
    await expect(receiptAllowed("remote", "conv-1", "bob")).resolves.toBe(false);
  });

  it("reads lists older than ten seconds again", async () => {
    const old = { updatedAt: Date.now() - 11_000 };
    queryClient.setQueryData(queryKeys.myBlockedPrincipals, [], old);
    queryClient.setQueryData(queryKeys.dmRequests(DmRequestStatus.PENDING), [], old);
    queryClient.setQueryData(queryKeys.dmRequests(DmRequestStatus.IGNORED), [], old);
    await expect(receiptAllowed("remote", "conv-1", "bob")).resolves.toBe(true);
    expect(relayApi.fetchDmRequests).toHaveBeenCalledTimes(2);
    expect(relayApi.fetchBlockedPrincipals).toHaveBeenCalledTimes(1);

    await receiptAllowed("remote", "conv-1", "bob");
    expect(relayApi.fetchDmRequests).toHaveBeenCalledTimes(2);
    expect(relayApi.fetchBlockedPrincipals).toHaveBeenCalledTimes(1);
  });
});
