import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";

import { useShellStore } from "../../shell/state/useShellStore";
import { registerAppWindow, setActiveWindow } from "../../shared/utils/appWindows";
import { asked } from "../../test/fakeDesktopWindows";
import {
  allowSmallWindows,
  openedSmallWindow,
  resetSmallWindows,
} from "../../test/fakeSmallWindows";
import { otherWindow, removeOtherWindows } from "../../test/otherWindow";
import { useMembersPanelStore } from "../conversations/state/useMembersPanelStore";
import { isShownConversation } from "../conversations/hooks/useOpenConversation";
import { useLensStore } from "../lenses/state/useLensStore";
import { openMessage } from "../messages/runtime/openMessage";
import { useSearchOverlayStore } from "../messages/state/useSearchOverlayStore";
import { openSmallWindow } from "../windows/runtime/smallWindows";
import { useWorkspaceStore } from "../workspaces/state/useWorkspaceStore";
import {
  activeChatView,
  addChatView,
  chatViews,
  createChatView,
  viewOfChat,
  type ChatView,
} from "./chatView";
import { mainChatView } from "./mainChatView";
import { ChatViewContext, useChatView } from "./useChatView";

vi.mock("@tauri-apps/api/window", async () => {
  const { fakeWindowModule } = await import("../../test/fakeDesktopWindows");
  return fakeWindowModule;
});

vi.mock("@tauri-apps/api/event", async () => {
  const { fakeEventModule } = await import("../../test/fakeDesktopWindows");
  return fakeEventModule;
});

const SMALL = { workspaceId: "ws-2", conversationId: "c-small" };
const cleanups: (() => void)[] = [];

/** The view of a small window that shows `c-small`, which commands find. */
function smallView(): ChatView {
  const win = otherWindow();
  const view = createChatView({ ...SMALL, windowId: "small-1", win });
  cleanups.push(registerAppWindow("small-1", win), addChatView(view));
  return view;
}

beforeEach(() => {
  useShellStore.getState().reset();
  useWorkspaceStore.setState({ workspaceId: "ws-1" });
  useShellStore.getState().setSelectedConversationId("c-main");
});

afterEach(() => {
  act(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    setActiveWindow(null);
    useShellStore.getState().reset();
    useWorkspaceStore.setState({ workspaceId: null });
    useMembersPanelStore.setState({ open: false, invitingIn: null });
    useLensStore.setState({ lensPickerOpen: false });
    useSearchOverlayStore.getState().close();
  });
  resetSmallWindows();
  removeOtherWindows();
});

describe("the views' actions", () => {
  const VIEWS = [
    ["main window", () => mainChatView],
    ["small window", smallView],
  ] as const;

  it.each(VIEWS)("open and close a thread in the %s, and remember it", (_name, make) => {
    const view = make();
    view.openThreadForMessage("m-1");
    expect(view.getState()).toMatchObject({ isThreadOpen: true, selectedRootMessageId: "m-1" });
    view.closeThread();
    expect(view.getState()).toMatchObject({
      isThreadOpen: false,
      selectedRootMessageId: null,
      lastClosedThreadId: "m-1",
    });
  });

  it.each(VIEWS)("show one side panel at a time in the %s", (_name, make) => {
    const view = make();
    view.setPinnedPanelOpen(true);
    view.setBotsPanelOpen(true);
    expect(view.getState()).toMatchObject({ pinnedPanelOpen: false, botsPanelOpen: true });
    view.setPinnedPanelOpen(true);
    expect(view.getState()).toMatchObject({ pinnedPanelOpen: true, botsPanelOpen: false });
  });

  it.each(VIEWS)("close the invite picker with the members list in the %s", (_name, make) => {
    const view = make();
    view.openInvite("c-1");
    expect(view.getState()).toMatchObject({ membersOpen: true, invitingIn: "c-1" });
    view.setMembersOpen(false);
    expect(view.getState()).toMatchObject({ membersOpen: false, invitingIn: null });
  });

  it.each(VIEWS)("open and close the search in the %s", (_name, make) => {
    const view = make();
    view.openSearch({ kind: "conversation", conversationId: "c-1" }, "plan");
    view.setSearchQuery("plans");
    expect(view.getState()).toMatchObject({
      searchOpen: true,
      searchQuery: "plans",
      searchScope: { kind: "conversation", conversationId: "c-1" },
    });
    view.closeSearch();
    expect(view.getState()).toMatchObject({ searchOpen: false, searchQuery: "" });
  });
});

describe("mainChatView", () => {
  it("is the shell's stores, whoever writes them", () => {
    expect(mainChatView.getState()).toMatchObject({
      workspaceId: "ws-1",
      conversationId: "c-main",
      shown: true,
      lensPickerOpen: false,
    });
    useLensStore.getState().setLensPickerOpen(true);
    useShellStore.getState().setNavigationMode(true);
    expect(mainChatView.getState()).toMatchObject({ lensPickerOpen: true, navigationMode: true });
    mainChatView.setEditingMessageId("m-1");
    expect(useShellStore.getState().editingMessageId).toBe("m-1");
  });

  it("keeps the conversation selected while another page hides it", () => {
    useShellStore.getState().setMainSurface({ kind: "settings" });
    expect(mainChatView.getState()).toMatchObject({ conversationId: "c-main", shown: false });
    mainChatView.showChat();
    expect(mainChatView.getState().shown).toBe(true);
  });

  it("is the same state until something in it changes", () => {
    const before = mainChatView.getState();
    expect(mainChatView.getState()).toBe(before);
    const listener = vi.fn();
    const stop = mainChatView.subscribe(listener);
    mainChatView.setHighlightedMessageId("m-1");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ highlightedMessageId: "m-1" }),
      before,
    );
    stop();
    mainChatView.setHighlightedMessageId(null);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("finding a view", () => {
  it("gives a conversation's small window, else the main window", () => {
    const view = smallView();
    expect(chatViews()).toEqual([mainChatView, view]);
    expect(viewOfChat(SMALL)).toBe(view);
    expect(viewOfChat({ conversationId: "c-small" })).toBe(view);
    expect(viewOfChat({ workspaceId: "ws-1", conversationId: "c-small" })).toBe(mainChatView);
    expect(viewOfChat({ workspaceId: "ws-2" })).toBe(mainChatView);
    expect(viewOfChat(undefined)).toBe(mainChatView);
    cleanups.pop()?.();
    expect(viewOfChat(SMALL)).toBe(mainChatView);
  });

  it("gives the view of the window used last", () => {
    const view = smallView();
    expect(activeChatView()).toBe(mainChatView);
    setActiveWindow("small-1");
    expect(activeChatView()).toBe(view);
    cleanups.push(registerAppWindow("session-1", otherWindow()));
    setActiveWindow("session-1");
    expect(activeChatView()).toBe(mainChatView);
  });

  it("knows a conversation is shown in either window", () => {
    smallView();
    expect(isShownConversation("ws-1", "c-main")).toBe(true);
    expect(isShownConversation("ws-2", "c-small")).toBe(true);
    useShellStore.getState().setMainSurface({ kind: "settings" });
    expect(isShownConversation("ws-1", "c-main")).toBe(false);
    expect(isShownConversation("ws-2", "c-small")).toBe(true);
  });
});

describe("openMessage", () => {
  /** Opens the window of `c-small`, with its view. */
  async function ownWindow() {
    allowSmallWindows();
    openSmallWindow({ kind: "chat", ...SMALL });
    const { id, win } = await openedSmallWindow();
    const view = createChatView({ ...SMALL, windowId: id, win });
    cleanups.push(addChatView(view));
    return { id, view };
  }

  it.each([
    ["a small window", "main keeps its chat", { workspaceId: "ws-1", conversationId: "c-main" }],
    ["the main window", "main selects it too", SMALL],
  ])("highlights a message in the window of its chat, asked in %s: %s", async (from, _, main) => {
    const { id, view } = await ownWindow();
    setActiveWindow(from === "a small window" ? id : null);
    openMessage({ ...SMALL, messageId: "m-2", rootMessageId: "m-1" });
    expect(view.getState()).toMatchObject({
      highlightedMessageId: "m-2",
      isThreadOpen: true,
      selectedRootMessageId: "m-1",
    });
    expect(mainChatView.getState()).toMatchObject({
      ...main,
      highlightedMessageId: null,
      isThreadOpen: false,
    });
    await vi.waitFor(() => expect(asked).toContain(`${id} setFocus`));
  });

  it("opens any other conversation in the main window", () => {
    const view = smallView();
    setActiveWindow("small-1");
    openMessage({ workspaceId: "ws-3", conversationId: "c-3", messageId: "m-3" });
    expect(mainChatView.getState()).toMatchObject({
      workspaceId: "ws-3",
      conversationId: "c-3",
      highlightedMessageId: "m-3",
    });
    expect(view.getState().highlightedMessageId).toBeNull();
    expect(activeChatView()).toBe(mainChatView);
  });
});

describe("useChatView", () => {
  function Conversation() {
    return <p>{useChatView((s) => s.conversationId)}</p>;
  }

  it("reads the main window's view unless another is given", () => {
    const view = smallView();
    render(
      <>
        <Conversation />
        <ChatViewContext value={view}>
          <Conversation />
        </ChatViewContext>
      </>,
    );
    expect(screen.getByText("c-main")).toBeInTheDocument();
    expect(screen.getByText("c-small")).toBeInTheDocument();
    act(() => useShellStore.getState().setSelectedConversationId("c-next"));
    expect(screen.getByText("c-next")).toBeInTheDocument();
    expect(screen.getByText("c-small")).toBeInTheDocument();
  });
});
