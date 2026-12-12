import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchChannels = vi.hoisted(() => vi.fn());
vi.mock("../../conversations/api/useChannels", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../conversations/api/useChannels")>()),
  fetchChannels,
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { openFirstChannel } from "./openFirstChannel";

beforeEach(() => {
  vi.clearAllMocks();
  useShellStore.getState().reset();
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
});
