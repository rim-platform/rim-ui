import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";

import { useStatusExpiration } from "./useStatusExpiration";

const mutate = vi.fn();
vi.mock("../api/useUpdateProfile", () => ({
  useUpdateProfileMutation: () => ({ mutate }),
}));
vi.mock("../../workspaces/api/useCurrentUser", () => ({
  useCurrentUser: () => ({ data: { statusText: "x" } }),
}));

describe("useStatusExpiration", () => {
  beforeEach(() => {
    localStorage.clear();
    mutate.mockReset();
  });

  it("clears an expired status and its Do not disturb mark", () => {
    localStorage.setItem("rim_status_dnd", "x");
    localStorage.setItem("rim_status_expires_at", new Date(Date.now() - 1000).toISOString());
    renderHook(() => useStatusExpiration());
    expect(mutate).toHaveBeenCalledWith({ statusText: "" });
    expect(localStorage.getItem("rim_status_dnd")).toBeNull();
  });

  it("leaves a running status alone", () => {
    localStorage.setItem("rim_status_dnd", "x");
    localStorage.setItem("rim_status_expires_at", new Date(Date.now() + 60_000).toISOString());
    renderHook(() => useStatusExpiration());
    expect(mutate).not.toHaveBeenCalled();
    expect(localStorage.getItem("rim_status_dnd")).toBe("x");
  });
});
