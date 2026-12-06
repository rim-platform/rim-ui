import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { BUS_EVENTS, type PresenceChangedEvent } from "../../../core/events/busEvents";
import { eventBus } from "../../../core/events/eventBus";
import { usePresenceEventHandler } from "./usePresenceEventHandler";
import { usePresenceStore } from "./usePresenceStore";

describe("usePresenceEventHandler", () => {
  beforeEach(() => {
    usePresenceStore.setState({ presenceMap: {}, sourceOf: {}, selfId: null });
  });

  it("records the status and the space whose event reported it", () => {
    const { unmount } = renderHook(() => usePresenceEventHandler());
    eventBus.emit<PresenceChangedEvent>(BUS_EVENTS.PRESENCE_CHANGED, {
      userId: "dana",
      status: "Online",
      workspaceId: "direct",
    });

    const state = usePresenceStore.getState();
    expect(state.presenceMap.dana).toBe("ONLINE");
    expect(state.sourceOf.dana).toBe("direct");
    unmount();
  });
});
