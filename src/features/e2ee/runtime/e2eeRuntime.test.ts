import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

const groups = vi.hoisted(() => ({
  askToBeReadded: vi.fn(),
  invalidateTimeline: vi.fn(),
  processWelcomes: vi.fn(),
  refreshGroups: vi.fn(),
  refreshKeyPackages: vi.fn(),
  verifyLeaves: vi.fn(),
}));
const fetchConversationGroup = vi.hoisted(() => vi.fn());
const fetchCommits = vi.hoisted(() => vi.fn());
const requestCacheSync = vi.hoisted(() => vi.fn());
const syncMembership = vi.hoisted(() => vi.fn());
const returnAfterAbsence = vi.hoisted(() => vi.fn());
vi.mock("./groups", () => groups);
vi.mock("../api/e2eeApi", () => ({ fetchConversationGroup, fetchCommits }));
vi.mock("../../messages/runtime/messageCacheSync", () => ({
  requestCacheSync,
  setE2eeNoteHandler: vi.fn(),
}));
vi.mock("./membership", () => ({ syncMembership, cancelMembershipSyncs: vi.fn() }));
vi.mock("./webReturn", () => ({ returnAfterAbsence }));
const showMessageNotification = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("../../notifications/runtime/desktopNotification", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../notifications/runtime/desktopNotification")>()),
  showMessageNotification,
}));
vi.mock("./members", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./members")>()),
  workspaceMembers: vi.fn(() => Promise.resolve([])),
}));
vi.mock("./session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./session")>()),
  e2eeSession: async () => session,
  resetE2eeSession: vi.fn(),
}));

import { queryClient } from "../../../core/query/queryClient";
import { queryKeys } from "../../../core/query/keys";
import type { MlsSyncNote } from "../../messages/api/messageCache";
import { ownRemoteMember, REMOTE_USER_ID, startWithRemoteSpaces } from "../../../test/remoteSpace";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { useRelayStore } from "../../relay/state/useRelayStore";
import {
  handleE2eeEvent,
  handleSyncNotes,
  useE2eeRuntime,
  useWorkspaceEncryption,
} from "./e2eeRuntime";
import { deviceKeysChanged } from "./session";

const session = {
  account: { endpoint: "http://x/api", userId: "u-me" },
  userId: "u-me",
  principalId: "rimp1_me",
  deviceId: "dev-me",
};

function note(overrides: Partial<MlsSyncNote>): MlsSyncNote {
  return {
    conversationId: "c",
    stopped: null,
    verify: false,
    removed: false,
    misbehaved: false,
    decrypted: [],
    ...overrides,
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("handleSyncNotes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    groups.refreshGroups.mockResolvedValue([]);
    groups.processWelcomes.mockResolvedValue([]);
    groups.verifyLeaves.mockResolvedValue({});
  });

  it("re-reads the timeline and checks new leaves", async () => {
    await handleSyncNotes(session.account, "ws", [note({ verify: true })]);
    expect(groups.invalidateTimeline).toHaveBeenCalledWith("ws", "c");
    expect(groups.verifyLeaves).toHaveBeenCalledWith(session, "ws", "c", false);
  });

  it("checks every leaf afresh after a Commit whose summary lied", async () => {
    await handleSyncNotes(session.account, "ws", [note({ misbehaved: true })]);
    expect(groups.verifyLeaves).toHaveBeenCalledWith(session, "ws", "c", true);
  });

  it("asks to be re-added when the server counts this device in but it holds no state", async () => {
    fetchConversationGroup.mockResolvedValue({
      mlsGroup: { incarnation: 1, devices: [{ deviceId: "DEV-ME" }] },
    });
    await handleSyncNotes(session.account, "ws", [
      note({ stopped: { kind: "noGroupState", incarnation: 1 } }),
    ]);
    expect(groups.processWelcomes).toHaveBeenCalled();
    expect(groups.askToBeReadded).toHaveBeenCalledWith(session, "ws", "c", 1);
    expect(requestCacheSync).not.toHaveBeenCalled();
  });

  it("syncs again with placeholders when this device is not in the group", async () => {
    fetchConversationGroup.mockResolvedValue({
      mlsGroup: { incarnation: 1, devices: [{ deviceId: "dev-other" }] },
    });
    await handleSyncNotes(session.account, "ws", [
      note({ stopped: { kind: "noGroupState", incarnation: 1 } }),
    ]);
    expect(groups.askToBeReadded).not.toHaveBeenCalled();
    expect(requestCacheSync).toHaveBeenCalledWith("ws", ["c"]);
  });

  it("syncs again when the missing Commit is there now, else asks to be re-added", async () => {
    fetchCommits.mockResolvedValueOnce([{ epoch: 4 }]);
    await handleSyncNotes(session.account, "ws", [
      note({ stopped: { kind: "needCommits", incarnation: 1, epoch: 4 } }),
    ]);
    expect(requestCacheSync).toHaveBeenCalledWith("ws", ["c"]);
    expect(groups.askToBeReadded).not.toHaveBeenCalled();

    fetchCommits.mockResolvedValueOnce([]);
    await handleSyncNotes(session.account, "ws", [
      note({ stopped: { kind: "needCommits", incarnation: 1, epoch: 4 } }),
    ]);
    expect(groups.askToBeReadded).toHaveBeenCalledWith(session, "ws", "c", 1);
  });

  it("sends a re-add request once when a Commit cannot be processed", async () => {
    groups.refreshGroups.mockResolvedValueOnce([{ readdRequestedAt: null }]);
    await handleSyncNotes(session.account, "ws", [
      note({ stopped: { kind: "awaitingReadd", incarnation: 1, epoch: 7 } }),
    ]);
    expect(groups.askToBeReadded).toHaveBeenCalledWith(session, "ws", "c", 1);

    vi.clearAllMocks();
    groups.refreshGroups.mockResolvedValue([{ readdRequestedAt: 1 }]);
    await handleSyncNotes(session.account, "ws", [
      note({ stopped: { kind: "awaitingReadd", incarnation: 1, epoch: 7 } }),
    ]);
    expect(groups.askToBeReadded).not.toHaveBeenCalled();
  });
});

describe("keyword notifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryClient.setQueryData(queryKeys.conversation("ws", "c"), {
      conversationType: "GROUP",
      effectiveNotificationLevel: "MENTIONS",
      title: "Team",
    });
    queryClient.setQueryData(queryKeys.notificationSettings("ws"), { keywords: ["deploy"] });
  });

  afterEach(() => {
    queryClient.clear();
  });

  function decrypted(threadId: string | null) {
    return {
      messageId: "m-1",
      authorId: "u-other",
      threadId,
      sentAt: new Date().toISOString(),
      body: "the deploy is done",
    };
  }

  it.each([
    ["a thread reply, with its thread", "t-1"],
    ["any other message, with no thread", null],
  ])("carries the target of %s", async (_name, threadId) => {
    await handleSyncNotes(session.account, "ws", [note({ decrypted: [decrypted(threadId)] })]);
    expect(showMessageNotification).toHaveBeenCalledTimes(1);
    expect(showMessageNotification).toHaveBeenCalledWith(
      expect.objectContaining({ channelName: "Team" }),
      expect.anything(),
      expect.anything(),
      { workspaceId: "ws", conversationId: "c", messageId: "m-1", threadId },
    );
  });
});

describe("keyword notifications of a group on another server", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    startWithRemoteSpaces({ ws: "direct" });
    queryClient.setQueryData(queryKeys.conversation("ws", "c"), {
      conversationType: "GROUP",
      effectiveNotificationLevel: "MENTIONS",
      title: "Team",
    });
    queryClient.setQueryData(queryKeys.notificationSettings("ws"), { keywords: ["deploy"] });
  });

  afterEach(() => {
    queryClient.clear();
    useRelayStore.getState().reset();
    useAuthStore.setState({ session: null });
  });

  const from = (messageId: string, authorId: string) => ({
    messageId,
    authorId,
    threadId: null,
    sentAt: new Date().toISOString(),
    body: "the deploy is done",
  });
  const bob = { userId: "bob", username: "bob", principalId: "rimp1_bob" };
  const arrive = () =>
    handleSyncNotes(session.account, "ws", [
      note({ decrypted: [from("m-own", REMOTE_USER_ID), from("m-bob", "bob")] }),
    ]);

  it("are for the others' messages, not for the viewer's own", async () => {
    queryClient.setQueryData(queryKeys.serverMembers("ws"), [bob, ownRemoteMember]);
    await arrive();
    expect(showMessageNotification).toHaveBeenCalledTimes(1);
    expect(showMessageNotification).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ messageId: "m-bob" }),
    );
  });

  it("are not shown while nothing tells whose a message is", async () => {
    queryClient.setQueryData(queryKeys.serverMembers("ws"), [bob]);
    await arrive();
    expect(showMessageNotification).not.toHaveBeenCalled();
  });
});

describe("handleE2eeEvent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    groups.processWelcomes.mockResolvedValue([]);
    groups.verifyLeaves.mockResolvedValue({});
    syncMembership.mockResolvedValue(undefined);
  });

  it("joins on a Welcome for this device only", async () => {
    handleE2eeEvent(
      {
        type: "MlsWelcomeAvailable",
        workspace_id: "ws",
        conversation_id: "c",
        user_id: "u-me",
        device_id: "dev-other",
      },
      "ws",
    );
    await flush();
    expect(groups.processWelcomes).not.toHaveBeenCalled();

    handleE2eeEvent(
      {
        type: "MlsWelcomeAvailable",
        workspace_id: "ws",
        conversation_id: "c",
        user_id: "u-me",
        device_id: "dev-me",
      },
      "ws",
    );
    await flush();
    expect(groups.processWelcomes).toHaveBeenCalledWith(session);
  });

  it("only starts the loop on an accepted Commit", async () => {
    handleE2eeEvent(
      {
        type: "MlsCommitAccepted",
        workspace_id: "ws",
        conversation_id: "c",
        incarnation: 1,
        epoch: 3,
      },
      "ws",
    );
    await flush();
    expect(requestCacheSync).toHaveBeenCalledWith("ws", ["c"]);
  });

  it("rechecks the device list and schedules the commit on a membership change", async () => {
    handleE2eeEvent(
      { type: "MlsMembershipChanged", workspace_id: "ws", conversation_id: "c" },
      "ws",
    );
    await flush();
    await flush();
    expect(groups.verifyLeaves).toHaveBeenCalledWith(session, "ws", "c", true);
    expect(syncMembership).toHaveBeenCalledWith(session, "ws", "c");
  });
});

/** What runs for the account and for its live workspace `ws`. */
function renderEncryption() {
  return renderHook(() => {
    useE2eeRuntime();
    useWorkspaceEncryption("ws");
  });
}

describe("useE2eeRuntime and useWorkspaceEncryption", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    groups.refreshGroups.mockResolvedValue([{ conversationId: "c" }]);
    groups.refreshKeyPackages.mockResolvedValue(undefined);
    groups.processWelcomes.mockResolvedValue([]);
    returnAfterAbsence.mockResolvedValue(false);
    syncMembership.mockResolvedValue(undefined);
    useAuthStore.setState({ session: { userId: "u-me" } });
  });

  afterEach(() => {
    useAuthStore.setState({ session: null });
  });

  it("uploads key packages, joins and syncs the groups on start", async () => {
    renderEncryption();
    await flush();

    expect(returnAfterAbsence).toHaveBeenCalledWith(session);
    expect(groups.refreshKeyPackages).toHaveBeenCalledWith(session);
    expect(groups.processWelcomes).toHaveBeenCalledWith(session);
    expect(groups.refreshGroups).toHaveBeenCalledWith(session, "ws", []);
    expect(syncMembership).toHaveBeenCalledWith(session, "ws", "c");
  });

  it("does the start-up work again when this device's keys change", async () => {
    const { unmount } = renderEncryption();
    await flush();
    vi.clearAllMocks();

    act(() => deviceKeysChanged());
    await flush();
    expect(returnAfterAbsence).toHaveBeenCalledWith(session);
    expect(groups.refreshKeyPackages).toHaveBeenCalledTimes(1);
    expect(groups.processWelcomes).toHaveBeenCalledTimes(1);
    expect(groups.refreshGroups).toHaveBeenCalledWith(session, "ws", []);
    expect(syncMembership).toHaveBeenCalledWith(session, "ws", "c");

    // Unmounted, the signal reaches nobody.
    unmount();
    vi.clearAllMocks();
    act(() => deviceKeysChanged());
    await flush();
    expect(groups.refreshKeyPackages).not.toHaveBeenCalled();
  });

  it("does nothing on a keys change without a signed-in user", async () => {
    useAuthStore.setState({ session: null });
    renderEncryption();

    act(() => deviceKeysChanged());
    await flush();
    expect(groups.refreshKeyPackages).not.toHaveBeenCalled();
    expect(groups.refreshGroups).not.toHaveBeenCalled();
  });
});
