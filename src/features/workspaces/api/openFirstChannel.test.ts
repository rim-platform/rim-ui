import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchChannels = vi.hoisted(() => vi.fn());
vi.mock("../../conversations/api/useChannels", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../conversations/api/useChannels")>()),
  fetchChannels,
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { useWorkspaceStore } from "../state/useWorkspaceStore";
import { openFirstChannel } from "./openFirstChannel";

beforeEach(() => {
  vi.clearAllMocks();
  useShellStore.getState().reset();
  useWorkspaceStore.getState().setWorkspaceId("ws-1");
});

describe("openFirstChannel", () => {
  it("selects the first channel that is not archived", async () => {
    fetchChannels.mockResolvedValue({
      items: [
        { id: "old", archivedAt: "2026-01-01T00:00:00Z" },
        { id: "general", archivedAt: null },
        { id: "random", archivedAt: null },
      ],
    });
    await openFirstChannel("ws-1");
    expect(fetchChannels).toHaveBeenCalledWith("ws-1", expect.anything());
    expect(useShellStore.getState().selectedConversationId).toBe("general");
  });

  it("shows the conversation when Home was open", async () => {
    useShellStore.getState().setMainSurface({ kind: "home" });
    fetchChannels.mockResolvedValue({ items: [{ id: "general", archivedAt: null }] });
    await openFirstChannel("ws-1");
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "conversation" });
    expect(useShellStore.getState().selectedConversationId).toBe("general");
  });

  it("replaces a selected conversation only when forced", async () => {
    fetchChannels.mockResolvedValue({ items: [{ id: "general", archivedAt: null }] });
    useShellStore.getState().setSelectedConversationId("other");
    await openFirstChannel("ws-1");
    expect(useShellStore.getState().selectedConversationId).toBe("other");
    await openFirstChannel("ws-1", { force: true });
    expect(useShellStore.getState().selectedConversationId).toBe("general");
  });

  it("leaves the selection alone when the fetch fails", async () => {
    fetchChannels.mockRejectedValue(new Error("offline"));
    await openFirstChannel("ws-1");
    expect(useShellStore.getState().selectedConversationId).toBeNull();
  });

  it("leaves the selection alone in a workspace without channels", async () => {
    fetchChannels.mockResolvedValue({ items: [] });
    await openFirstChannel("ws-1");
    expect(useShellStore.getState().selectedConversationId).toBeNull();
  });

  it("leaves the selection alone when the person moved on before the list came", async () => {
    let answer: (page: unknown) => void = () => {};
    fetchChannels.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const opening = openFirstChannel("ws-1");
    useShellStore.getState().setSelectedConversationId("picked");
    answer({ items: [{ id: "general", archivedAt: null }] });
    await opening;
    expect(useShellStore.getState().selectedConversationId).toBe("picked");
  });

  it("leaves the selection alone when another workspace was opened meanwhile", async () => {
    let answer: (page: unknown) => void = () => {};
    fetchChannels.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const opening = openFirstChannel("ws-1");
    useWorkspaceStore.getState().setWorkspaceId("ws-2");
    answer({ items: [{ id: "general", archivedAt: null }] });
    await opening;
    expect(useShellStore.getState().selectedConversationId).toBeNull();
  });
});
