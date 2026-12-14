import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";

import * as runtime from "../../../core/runtime/runtime";
import { useKeybindDisplay } from "./useKeybindLabel";

vi.mock("../api/useKeybinds", () => ({
  useResolvedKeybinds: () => ({
    data: [{ commandId: "admin.invite_member", isEnabled: true, keystroke: "Ctrl+Shift+I" }],
  }),
}));

describe("useKeybindDisplay", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows the stored keystroke as written elsewhere on Windows and Linux", () => {
    vi.spyOn(runtime, "detectOs").mockReturnValue("linux");
    const { result } = renderHook(() => useKeybindDisplay("admin.invite_member"));
    expect(result.current).toBe("Ctrl+Shift+I");
  });

  it("shows it with macOS symbols on a Mac", () => {
    vi.spyOn(runtime, "detectOs").mockReturnValue("macos");
    const { result } = renderHook(() => useKeybindDisplay("admin.invite_member"));
    expect(result.current).toBe("\u21E7\u2318I");
  });

  it("is null when nothing is bound", () => {
    const { result } = renderHook(() => useKeybindDisplay("no.such.command"));
    expect(result.current).toBeNull();
  });
});
