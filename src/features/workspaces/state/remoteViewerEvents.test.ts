import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
vi.mock("../../../shared/toast", () => ({ toast: { info: vi.fn(), error: vi.fn() } }));

import {
  BUS_EVENTS,
  type TypingStartedEvent,
  type UnreadIncrementEvent,
} from "../../../core/events/busEvents";
import { eventBus } from "../../../core/events/eventBus";
import { ServerMemberRoleGql } from "../../../core/graphql/generated/schema-types";
import { queryClient } from "../../../core/query/queryClient";
import { queryKeys } from "../../../core/query/keys";
import { toast } from "../../../shared/toast";
import { useShellStore } from "../../../shell/state/useShellStore";
import {
  HOME_USER_ID,
  ownRemoteMember,
  REMOTE_USER_ID,
  startWithRemoteSpaces,
} from "../../../test/remoteSpace";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { routeRequests } from "../../conversations/__fixtures__/conversations";
import { handleMemberRemovedFromConversation } from "../../conversations/state/membershipEvents";
import { useRecentActivityStore } from "../../conversations/state/useRecentActivityStore";
import { useUnreadEventHandler } from "../../conversations/state/useUnreadEventHandler";
import { useUnreadStore } from "../../conversations/state/useUnreadStore";
import { useTypingEventHandler } from "../../messages/state/useTypingEventHandler";
import { useTypingStore } from "../../messages/state/useTypingStore";
import { handleViewerMembershipChange } from "../../notifications/state/notificationEvents";
import type { DirectReadReceiptView } from "../../read-receipts/api/readReceipts";
import { handleReadReceiptAdvanced } from "../../read-receipts/state/receiptEvents";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { handleMemberRoleChanged, handleMemberTimeoutChanged } from "./memberEvents";

const bob = { userId: "bob", username: "bob", displayName: "Bob", principalId: "rimp1_bob" };
/** Releases the answer to the member list the handlers ask for. */
let answer: () => void;

beforeEach(() => {
  vi.clearAllMocks();
  queryClient.clear();
  startWithRemoteSpaces({ away: "workspace" });
  const held = new Promise<void>((resolve) => (answer = resolve));
  routeRequests(requestMock, {
    "query ServerMembers": () => held.then(() => ({ serverMembers: [bob, ownRemoteMember] })),
  });
});

afterEach(() => {
  queryClient.clear();
  useRelayStore.getState().reset();
  useAuthStore.setState({ session: null });
  useShellStore.getState().reset();
});

/** Lets the member list arrive, and what waits for it run. */
async function membersArrive() {
  answer();
  await vi.waitFor(() =>
    expect(queryClient.getQueryData(queryKeys.serverMembers("away"))).toBeDefined(),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("events of a space on another server, before its members are read", () => {
  it("count only the others' messages as unread and as recent activity", async () => {
    useUnreadStore.setState({ counts: {}, spaceOf: {}, markers: {} });
    useRecentActivityStore.getState().reset();
    const { unmount } = renderHook(() => useUnreadEventHandler());
    for (const [conversationId, authorId] of [
      ["mine", REMOTE_USER_ID],
      ["theirs", "bob"],
    ]) {
      const place = { workspaceId: "away", conversationId, authorId };
      eventBus.emit<UnreadIncrementEvent>(BUS_EVENTS.UNREAD_INCREMENT, place);
      useRecentActivityStore.getState().record({ ...place, threadId: null });
    }
    expect(useUnreadStore.getState().counts).toEqual({});

    await membersArrive();
    expect(useUnreadStore.getState().counts).toEqual({ theirs: 1 });
    expect(useRecentActivityStore.getState().entries.map((e) => e.conversationId)).toEqual([
      "theirs",
    ]);
    unmount();
  });

  it("show nobody typing until the viewer can be told from the others", async () => {
    useTypingStore.setState({ typingByConversation: {} });
    const typists = () =>
      (useTypingStore.getState().typingByConversation.c ?? []).map((e) => e.userId);
    const type = (userId: string) =>
      eventBus.emit<TypingStartedEvent>(BUS_EVENTS.TYPING_STARTED, {
        workspaceId: "away",
        conversationId: "c",
        userId,
        username: userId,
      });
    const { unmount } = renderHook(() => useTypingEventHandler());
    type(REMOTE_USER_ID);
    type("bob");
    expect(typists()).toEqual([]);

    await membersArrive();
    type(REMOTE_USER_ID);
    type("bob");
    expect(typists()).toEqual(["bob"]);
    unmount();
  });

  it("move the viewer's own receipt or the other person's, never the wrong one", async () => {
    const key = queryKeys.directReadReceipt("away", "dm");
    queryClient.setQueryData<DirectReadReceiptView>(key, { myReadUpTo: null, peerReadUpTo: null });
    const read = (userId: string, upTo: string) =>
      handleReadReceiptAdvanced(queryClient, "away", {
        type: "ReadReceiptAdvanced",
        workspace_id: "away",
        conversation_id: "dm",
        user_id: userId,
        read_up_to: upTo,
      });
    read(REMOTE_USER_ID, "2026-01-01T00:00:01Z");
    read("bob", "2026-01-01T00:00:02Z");
    expect(queryClient.getQueryData(key)).toEqual({ myReadUpTo: null, peerReadUpTo: null });

    await membersArrive();
    expect(queryClient.getQueryData(key)).toEqual({
      myReadUpTo: "2026-01-01T00:00:01Z",
      peerReadUpTo: "2026-01-01T00:00:02Z",
    });
  });
});

describe("events about the viewer in a space on another server", () => {
  beforeEach(() => {
    queryClient.setQueryData(queryKeys.serverMembers("away"), [bob, ownRemoteMember]);
  });

  it("apply a role and a timeout given to the id that server knows them under", () => {
    queryClient.setQueryData(queryKeys.server("away"), { viewerRole: ServerMemberRoleGql.MEMBER });
    const role = () =>
      queryClient.getQueryData<{ viewerRole: string }>(queryKeys.server("away"))?.viewerRole;
    handleMemberRoleChanged(queryClient, "away", "bob", "moderator");
    handleMemberRoleChanged(queryClient, "away", HOME_USER_ID, "moderator");
    expect(role()).toBe(ServerMemberRoleGql.MEMBER);
    handleMemberRoleChanged(queryClient, "away", REMOTE_USER_ID, "moderator");
    expect(role()).toBe(ServerMemberRoleGql.MODERATOR);

    const until = "2030-01-01T10:00:00Z";
    handleMemberTimeoutChanged(queryClient, "away", REMOTE_USER_ID, until, "flooding");
    expect(queryClient.getQueryData(queryKeys.myTimeoutReason("away", until))).toBe("flooding");
  });

  it("close a conversation they were removed from, and not one somebody else left", () => {
    useShellStore.setState({ selectedConversationId: "c" });
    handleMemberRemovedFromConversation(queryClient, "away", "c", "bob");
    expect(useShellStore.getState().selectedConversationId).toBe("c");
    handleMemberRemovedFromConversation(queryClient, "away", "c", REMOTE_USER_ID);
    expect(useShellStore.getState().selectedConversationId).toBeNull();
    expect(toast.info).toHaveBeenCalledTimes(1);
  });

  it("read the notification inbox again only when it was the viewer who left", () => {
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    handleViewerMembershipChange(queryClient, "away", "bob");
    expect(invalidate).not.toHaveBeenCalled();
    handleViewerMembershipChange(queryClient, "away", REMOTE_USER_ID);
    expect(invalidate).toHaveBeenCalled();
    invalidate.mockRestore();
  });
});
