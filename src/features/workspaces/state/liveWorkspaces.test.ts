import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { liveWorkspaces, useLiveWorkspaces } from "./liveWorkspaces";
import { useWorkspaceStore } from "./useWorkspaceStore";

describe("liveWorkspaces", () => {
  afterEach(() => useWorkspaceStore.setState({ workspaceId: null }));

  it("holds the workspace open in the main window, the same array until it changes", () => {
    expect(liveWorkspaces()).toEqual([]);
    const { result } = renderHook(() => useLiveWorkspaces());
    act(() => useWorkspaceStore.setState({ workspaceId: "ws-1" }));
    const first = result.current;
    expect(first).toEqual(["ws-1"]);
    act(() => useWorkspaceStore.setState({ workspaceId: "ws-1" }));
    expect(liveWorkspaces()).toBe(first);
    act(() => useWorkspaceStore.setState({ workspaceId: "ws-2" }));
    expect(result.current).toEqual(["ws-2"]);
  });
});
