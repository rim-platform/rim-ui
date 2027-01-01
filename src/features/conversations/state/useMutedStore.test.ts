import { describe, it, expect, beforeEach } from "vitest";
import { useMutedStore } from "./useMutedStore";

describe("useMutedStore", () => {
  beforeEach(() => {
    useMutedStore.getState().reset();
  });

  it("starts with no muted conversations", () => {
    expect(useMutedStore.getState().mutedIds.size).toBe(0);
  });

  it("mutes a conversation", () => {
    useMutedStore.getState().mute("ws-1", "conv-1");
    expect(useMutedStore.getState().isMuted("conv-1")).toBe(true);
  });

  it("unmutes a conversation", () => {
    useMutedStore.getState().mute("ws-1", "conv-1");
    useMutedStore.getState().unmute("conv-1");
    expect(useMutedStore.getState().isMuted("conv-1")).toBe(false);
  });

  it("isMuted returns false for non-muted conversation", () => {
    expect(useMutedStore.getState().isMuted("conv-unknown")).toBe(false);
  });

  it("muting the same conversation twice is idempotent", () => {
    useMutedStore.getState().mute("ws-1", "conv-1");
    useMutedStore.getState().mute("ws-1", "conv-1");
    expect(useMutedStore.getState().mutedIds.size).toBe(1);
  });

  it("sets muted ids in bulk from an array", () => {
    useMutedStore.getState().setMutedIds("ws-1", ["conv-1", "conv-2", "conv-3"]);
    expect(useMutedStore.getState().isMuted("conv-1")).toBe(true);
    expect(useMutedStore.getState().isMuted("conv-2")).toBe(true);
    expect(useMutedStore.getState().isMuted("conv-3")).toBe(true);
    expect(useMutedStore.getState().mutedIds.size).toBe(3);
  });

  it("keeps the mutes of the other workspaces when one workspace's list is read", () => {
    const store = useMutedStore.getState();
    store.setMutedIds("ws-1", ["a", "b"]);
    store.setMutedIds("ws-2", ["c"]);
    store.mute("ws-2", "d");
    store.setMutedIds("ws-1", ["b"]);
    expect([...useMutedStore.getState().mutedIds].sort()).toEqual(["b", "c", "d"]);
    store.setMutedIds("ws-2", []);
    expect([...useMutedStore.getState().mutedIds]).toEqual(["b"]);
  });

  it("setMutedIds replaces the workspace's muted set", () => {
    useMutedStore.getState().mute("ws-1", "old-conv");
    useMutedStore.getState().setMutedIds("ws-1", ["new-conv"]);
    expect(useMutedStore.getState().isMuted("old-conv")).toBe(false);
    expect(useMutedStore.getState().isMuted("new-conv")).toBe(true);
  });
});
