import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { useShellStore } from "../state/useShellStore";
import { useOpenHomeOnce } from "./useOpenHomeOnce";

describe("opening Home after sign-up", () => {
  beforeEach(() => {
    useShellStore.getState().reset();
  });

  it("opens Home once and clears the flag", () => {
    useShellStore.getState().setOpenHomeOnce(true);
    renderHook(() => useOpenHomeOnce());
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "home" });
    expect(useShellStore.getState().openHomeOnce).toBe(false);
  });

  it("opens nothing on a sign-in, which sets no flag", () => {
    renderHook(() => useOpenHomeOnce());
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "conversation" });
  });

  it("does not open Home again after the person leaves it", () => {
    useShellStore.getState().setOpenHomeOnce(true);
    const { rerender } = renderHook(() => useOpenHomeOnce());
    useShellStore.getState().setMainSurface({ kind: "conversation" });
    rerender();
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "conversation" });
  });

  it("drops the flag when the person picks a conversation first", () => {
    useShellStore.getState().setOpenHomeOnce(true);
    useShellStore.getState().setSelectedConversationId("c-mine");
    renderHook(() => useOpenHomeOnce());
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "conversation" });
    expect(useShellStore.getState().openHomeOnce).toBe(false);
  });
});
