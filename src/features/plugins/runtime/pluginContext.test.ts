import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";

import { useShellStore } from "../../../shell/state/useShellStore";
import { registerAppWindow, setActiveWindow } from "../../../shared/utils/appWindows";
import { otherWindow, removeOtherWindows } from "../../../test/otherWindow";
import { addChatView, createChatView } from "../../chat-view/chatView";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import { currentPluginContext, useRunnableHere, withContextArguments } from "./pluginContext";

describe("useRunnableHere", () => {
  afterEach(() => {
    useShellStore.getState().reset();
    useWorkspaceStore.setState({ workspaceId: null });
  });

  it("lets a conversation command run once a conversation is open", () => {
    useWorkspaceStore.setState({ workspaceId: "ws-1" });
    const { result } = renderHook(() => useRunnableHere());
    expect(result.current(["conversation"])).toBe(false);

    act(() => useShellStore.setState({ selectedConversationId: "conv-1" }));

    expect(result.current(["conversation"])).toBe(true);
    expect(result.current(["workspace"])).toBe(true);
  });

  it("offers no conversation command while another page is shown", () => {
    useWorkspaceStore.setState({ workspaceId: "ws-1" });
    useShellStore.setState({ selectedConversationId: "conv-1" });
    const { result } = renderHook(() => useRunnableHere());
    expect(result.current(["conversation"])).toBe(true);

    act(() => useShellStore.getState().setMainSurface({ kind: "home" }));

    expect(result.current(["conversation"])).toBe(false);
    expect(result.current(["workspace"])).toBe(true);
  });

  it("never offers a message command, whose message only a context menu names", () => {
    useWorkspaceStore.setState({ workspaceId: "ws-1" });
    useShellStore.setState({ selectedConversationId: "conv-1" });
    const { result } = renderHook(() => useRunnableHere());

    expect(result.current(["message"])).toBe(false);
  });

  it("offers a command that requires no context, or only kinds the host does not know", () => {
    const { result } = renderHook(() => useRunnableHere());

    expect(result.current([])).toBe(true);
    expect(result.current(["selected_pod"])).toBe(true);
    expect(result.current(["workspace"])).toBe(false);
  });
});

describe("currentPluginContext", () => {
  afterEach(() => {
    useShellStore.getState().reset();
    useWorkspaceStore.setState({ workspaceId: null });
  });

  it("names the selected conversation only while it is the page shown", () => {
    useWorkspaceStore.setState({ workspaceId: "ws-1" });
    useShellStore.setState({ selectedConversationId: "conv-1" });
    expect(currentPluginContext()).toEqual({ workspaceId: "ws-1", conversationId: "conv-1" });

    useShellStore.getState().setMainSurface({ kind: "home" });

    expect(currentPluginContext()).toEqual({ workspaceId: "ws-1" });
  });

  it("names the chat of the window used last", () => {
    useWorkspaceStore.setState({ workspaceId: "ws-1" });
    useShellStore.setState({ selectedConversationId: "conv-1" });
    const win = otherWindow();
    const chat = { workspaceId: "ws-2", conversationId: "conv-2" };
    const stops = [
      registerAppWindow("small-1", win),
      addChatView(createChatView({ ...chat, windowId: "small-1", win })),
    ];
    setActiveWindow("small-1");
    expect(currentPluginContext()).toEqual(chat);

    setActiveWindow(null);
    expect(currentPluginContext()).toEqual({ workspaceId: "ws-1", conversationId: "conv-1" });
    for (const stop of stops) stop();
    removeOtherWindows();
  });

  it("refuses a command requiring a conversation on Home", () => {
    useWorkspaceStore.setState({ workspaceId: "ws-1" });
    useShellStore.setState({ selectedConversationId: "conv-1", mainSurface: { kind: "home" } });

    expect(withContextArguments(["conversation"], {})).toEqual({
      ok: false,
      message: "Open a conversation first",
    });
  });
});
