import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";

import { useStatusExpiration } from "./useStatusExpiration";

const mutate = vi.fn();
let statusText = "x";
vi.mock("../api/useUpdateProfile", () => ({
  useUpdateProfileMutation: () => ({ mutate }),
}));
vi.mock("../../workspaces/api/useCurrentUser", () => ({
  useCurrentUser: () => ({ data: { statusText } }),
}));

describe("useStatusExpiration", () => {
  beforeEach(() => {
    localStorage.clear();
    mutate.mockReset();
    statusText = "x";
  });

  it("rewrites an old Czech preset to English once", () => {
    statusText = "\u{1F355} Na ob\u011bd\u011b";
    renderHook(() => useStatusExpiration());
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0][0]).toEqual({ statusText: "\u{1F355} Out for lunch" });
  });

  it("marks an old Nerušit as Do not disturb once the rewrite saved", () => {
    statusText = "\u{1F507} Neru\u0161it";
    renderHook(() => useStatusExpiration());
    expect(mutate.mock.calls[0][0]).toEqual({ statusText: "\u{1F507} Do not disturb" });
    expect(localStorage.getItem("rim_status_dnd")).toBeNull();
    mutate.mock.calls[0][1].onSuccess();
    expect(localStorage.getItem("rim_status_dnd")).toBe("\u{1F507} Do not disturb");
  });

  it("leaves a custom status that is not an old preset", () => {
    statusText = "Na obědě u babičky";
    renderHook(() => useStatusExpiration());
    expect(mutate).not.toHaveBeenCalled();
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
