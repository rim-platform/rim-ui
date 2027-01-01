import { describe, it, expect, beforeEach } from "vitest";
import { usePresenceStore } from "./usePresenceStore";
import type { PresenceStatus } from "./usePresenceStore";

describe("usePresenceStore", () => {
  beforeEach(() => {
    usePresenceStore.setState({ presenceMap: {}, sourceOf: {}, selfId: null });
  });

  it("keeps the viewer's own status over the server's list and events", () => {
    const store = usePresenceStore.getState();
    store.setSelf("me", "ONLINE");
    store.setFromList("ws-1", [
      { userId: "me", status: "OFFLINE" },
      { userId: "bob", status: "ONLINE" },
    ]);
    store.setPresence("me", "OFFLINE");

    expect(usePresenceStore.getState().presenceMap).toMatchObject({ me: "ONLINE", bob: "ONLINE" });
  });

  it("starts with empty presence map", () => {
    expect(usePresenceStore.getState().presenceMap).toEqual({});
  });

  it("sets a user presence", () => {
    usePresenceStore.getState().setPresence("user-1", "ONLINE");
    expect(usePresenceStore.getState().presenceMap["user-1"]).toBe("ONLINE");
  });

  it("updates an existing user presence", () => {
    usePresenceStore.getState().setPresence("user-1", "ONLINE");
    usePresenceStore.getState().setPresence("user-1", "AWAY");
    expect(usePresenceStore.getState().presenceMap["user-1"]).toBe("AWAY");
  });

  it("tracks multiple users", () => {
    usePresenceStore.getState().setPresence("user-1", "ONLINE");
    usePresenceStore.getState().setPresence("user-2", "OFFLINE");
    expect(usePresenceStore.getState().presenceMap["user-1"]).toBe("ONLINE");
    expect(usePresenceStore.getState().presenceMap["user-2"]).toBe("OFFLINE");
  });

  it("sets presence in bulk", () => {
    const entries: { userId: string; status: PresenceStatus }[] = [
      { userId: "user-1", status: "ONLINE" },
      { userId: "user-2", status: "AWAY" },
      { userId: "user-3", status: "OFFLINE" },
    ];
    usePresenceStore.getState().setFromList("ws-1", entries);
    const map = usePresenceStore.getState().presenceMap;
    expect(map["user-1"]).toBe("ONLINE");
    expect(map["user-2"]).toBe("AWAY");
    expect(map["user-3"]).toBe("OFFLINE");
  });

  it("a list marks offline someone shown online who is missing from it", () => {
    usePresenceStore.getState().setPresence("user-1", "ONLINE");
    usePresenceStore.getState().setFromList("ws-1", [{ userId: "user-2", status: "AWAY" }]);
    const map = usePresenceStore.getState().presenceMap;
    expect(map["user-1"]).toBe("OFFLINE");
    expect(map["user-2"]).toBe("AWAY");
  });

  it("a list overwrites existing entries", () => {
    usePresenceStore.getState().setPresence("user-1", "ONLINE");
    usePresenceStore.getState().setFromList("ws-1", [{ userId: "user-1", status: "OFFLINE" }]);
    expect(usePresenceStore.getState().presenceMap["user-1"]).toBe("OFFLINE");
  });

  it("clears a status left over from a missed offline event", () => {
    const store = usePresenceStore.getState();
    store.setSelf("me", "ONLINE");
    store.setFromList("ws-1", [
      { userId: "carol", status: "ONLINE" },
      { userId: "bob", status: "ONLINE" },
    ]);
    // The offline event for carol never arrives; the server later drops her from its list.
    store.setFromList("ws-1", [{ userId: "bob", status: "ONLINE" }]);

    expect(usePresenceStore.getState().presenceMap).toEqual({
      me: "ONLINE",
      carol: "OFFLINE",
      bob: "ONLINE",
    });
  });

  it("keeps the viewer's own status when the list leaves them out", () => {
    const store = usePresenceStore.getState();
    store.setSelf("me", "AWAY");
    store.setFromList("ws-1", []);
    expect(usePresenceStore.getState().presenceMap.me).toBe("AWAY");
  });

  it("keeps someone the direct space reported when a workspace's list leaves them out", () => {
    const store = usePresenceStore.getState();
    store.setPresence("dana", "ONLINE", "direct");
    store.setPresence("erin", "ONLINE", "ws-2");
    store.setFromList("ws-1", [], ["direct"]);

    expect(usePresenceStore.getState().presenceMap).toEqual({ dana: "ONLINE", erin: "OFFLINE" });
  });

  it("keeps the people of every space whose events arrive, each cleared by its own list", () => {
    const store = usePresenceStore.getState();
    store.setFromList("ws-2", [{ userId: "erin", status: "ONLINE" }]);
    store.setPresence("dana", "ONLINE", "direct");
    store.setFromList("ws-1", [], ["ws-1", "ws-2", "direct"]);
    expect(usePresenceStore.getState().presenceMap).toEqual({ dana: "ONLINE", erin: "ONLINE" });

    store.setFromList("ws-2", [], ["ws-1", "ws-2", "direct"]);
    expect(usePresenceStore.getState().presenceMap).toEqual({ dana: "ONLINE", erin: "OFFLINE" });
  });

  it("lets the direct space's own list clear the people missing from it", () => {
    const store = usePresenceStore.getState();
    store.setFromList("direct", [{ userId: "dana", status: "ONLINE" }], ["direct"]);
    store.setFromList("direct", [], ["direct"]);

    expect(usePresenceStore.getState().presenceMap.dana).toBe("OFFLINE");
  });

  it("clears someone the direct space reported once a workspace's list or event took over", () => {
    const store = usePresenceStore.getState();
    store.setPresence("dana", "ONLINE", "direct");
    store.setPresence("dana", "ONLINE", "ws-1");
    store.setFromList("ws-1", [], ["direct"]);

    expect(usePresenceStore.getState().presenceMap.dana).toBe("OFFLINE");
  });
});
