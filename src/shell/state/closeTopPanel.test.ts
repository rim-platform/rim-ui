import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useAgentSessionsMenuStore } from "../../features/agents/state/useAgentSessionsMenuStore";
import { createChatView } from "../../features/chat-view/chatView";
import { useMembersPanelStore } from "../../features/conversations/state/useMembersPanelStore";
import { useNotificationsPanelStore } from "../../features/notifications/state/useNotificationsPanelStore";
import { useMemberDirectoryStore } from "../../features/workspaces/state/useMemberDirectoryStore";
import { useWorkspaceStore } from "../../features/workspaces/state/useWorkspaceStore";
import { useWrapUpStore } from "../../features/projects/state/useWrapUpStore";
import { EMPTY_NOTE_FIELDS } from "../../features/projects/state/handoffNote";
import { closeTopPanel, hasPanelToClose, pageInFront } from "./closeTopPanel";
import { useShellStore } from "./useShellStore";

describe("closeTopPanel", () => {
  beforeEach(() => {
    useShellStore.getState().reset();
    useWorkspaceStore.setState({ workspaceId: "ws-1" });
  });

  afterEach(() => {
    useShellStore.setState({ shellWidth: "wide" });
    useWorkspaceStore.setState({ workspaceId: null });
    useNotificationsPanelStore.getState().setOpen(false);
    useMembersPanelStore.getState().setOpen(false);
    useMemberDirectoryStore.getState().setOpen(false);
    useAgentSessionsMenuStore.getState().setOpen(false);
    useWrapUpStore.setState({ wrapUps: {} });
  });

  describe("pageInFront", () => {
    const shell = () => useShellStore.getState();
    const onSession = () => shell().setMainSurface({ kind: "agent-session", key: "s1" });

    it("is true on a session page with nothing in front, not in the conversation", () => {
      expect(pageInFront()).toBe(false);
      onSession();
      expect(pageInFront()).toBe(true);
    });

    it.each([
      ["the navigation drawer", () => shell().setNavDrawerOpen(true)],
      ["the sessions menu", () => useAgentSessionsMenuStore.getState().setOpen(true)],
      ["the notification inbox", () => useNotificationsPanelStore.getState().setOpen(true)],
      [
        "a plugin panel over the page",
        () => shell().openPluginPanel("chat.rim.github-prs", "prs", "main_area"),
      ],
    ])("is false with %s in front", (_name, open) => {
      onSession();
      open();
      expect(pageInFront()).toBe(false);
    });

    it("is true with a thread the session page doesn't draw, which stays open", () => {
      shell().setSelectedConversationId("conv-1");
      shell().openThreadForMessage("root-1");
      expect(pageInFront()).toBe(false);
      onSession();
      useShellStore.setState({ isThreadOpen: true });
      expect(pageInFront()).toBe(true);
      expect(closeTopPanel()).toBe(true);
      expect(shell().mainSurface).toEqual({ kind: "conversation" });
    });

    it("is false while the handoff note lies over the page, which closes first", () => {
      onSession();
      useWrapUpStore.setState({
        wrapUps: {
          s1: {
            projectId: "a",
            start: 0,
            state: "answering",
            draft: EMPTY_NOTE_FIELDS,
            shown: true,
          },
        },
      });
      expect(pageInFront()).toBe(true);
      useShellStore.setState({ shellWidth: "narrow" });
      expect(pageInFront()).toBe(false);
      expect(closeTopPanel()).toBe(true);
      expect(useWrapUpStore.getState().wrapUps.s1.shown).toBe(false);
      expect(shell().mainSurface).toEqual({ kind: "agent-session", key: "s1" });
    });
  });

  it("closes the menu of agent sessions and keeps the session page", () => {
    useShellStore.getState().setMainSurface({ kind: "agent-session", key: "s1" });
    useAgentSessionsMenuStore.getState().setOpen(true);
    expect(closeTopPanel()).toBe(true);
    expect(useAgentSessionsMenuStore.getState().open).toBe(false);
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key: "s1" });
  });

  it("closes one panel per call, the one in front first, and reports when none is left", () => {
    const shell = () => useShellStore.getState();
    shell().setSelectedConversationId("conv-1");
    shell().openThreadForMessage("root-1");
    shell().openPluginPanel("chat.rim.github-prs", "prs", "tool_panel");
    useNotificationsPanelStore.getState().setOpen(true);
    useMembersPanelStore.getState().setOpen(true);
    useMemberDirectoryStore.getState().setOpen(true);

    expect(hasPanelToClose()).toBe(true);
    expect(closeTopPanel()).toBe(true);
    expect(useNotificationsPanelStore.getState().open).toBe(false);
    expect(shell().isThreadOpen).toBe(true);

    expect(closeTopPanel()).toBe(true);
    expect(shell().isThreadOpen).toBe(false);
    expect(shell().activePluginPanel).not.toBeNull();

    expect(closeTopPanel()).toBe(true);
    expect(shell().activePluginPanel).toBeNull();
    expect(useMembersPanelStore.getState().open).toBe(true);

    expect(closeTopPanel()).toBe(true);
    expect(useMembersPanelStore.getState().open).toBe(false);
    expect(useMemberDirectoryStore.getState().open).toBe(true);

    expect(closeTopPanel()).toBe(true);
    expect(useMemberDirectoryStore.getState().open).toBe(false);

    expect(closeTopPanel()).toBe(false);
    expect(hasPanelToClose()).toBe(false);
  });

  it("closes a main-area plugin panel over another page before leaving the page", () => {
    const shell = () => useShellStore.getState();
    shell().setMainSurface({ kind: "home" });
    shell().openPluginPanel("chat.rim.k8s-pods", "pods", "main_area");

    expect(closeTopPanel()).toBe(true);
    expect(shell().activePluginPanel).toBeNull();
    expect(shell().mainSurface).toEqual({ kind: "home" });

    expect(closeTopPanel()).toBe(true);
    expect(shell().mainSurface).toEqual({ kind: "conversation" });
  });

  it("closes the navigation drawer before anything behind it", () => {
    const shell = () => useShellStore.getState();
    shell().setSelectedConversationId("conv-1");
    shell().openThreadForMessage("root-1");
    useShellStore.setState({ shellWidth: "narrow" });
    shell().setNavDrawerOpen(true);

    expect(closeTopPanel()).toBe(true);
    expect(shell().navDrawerOpen).toBe(false);
    expect(shell().isThreadOpen).toBe(true);
  });

  it("closes the pinned panel only where it opens over the conversation", () => {
    const shell = () => useShellStore.getState();
    shell().setSelectedConversationId("conv-1");
    shell().setPinnedPanelOpen(true);

    expect(closeTopPanel()).toBe(false);
    expect(shell().pinnedPanelOpen).toBe(true);

    useShellStore.setState({ shellWidth: "medium" });
    expect(closeTopPanel()).toBe(true);
    expect(shell().pinnedPanelOpen).toBe(false);
  });

  it("leaves the drawer alone in zen mode, where it is not drawn", () => {
    const shell = () => useShellStore.getState();
    shell().setSelectedConversationId("conv-1");
    shell().openThreadForMessage("root-1");
    useShellStore.setState({ shellWidth: "narrow", zenMode: true });
    shell().setNavDrawerOpen(true);

    expect(closeTopPanel()).toBe(true);
    expect(shell().isThreadOpen).toBe(false);
    expect(shell().navDrawerOpen).toBe(true);
  });

  it("closes a small window's chat panels one at a time, and none of the main window's", () => {
    const view = createChatView({
      workspaceId: "ws-1",
      conversationId: "conv-2",
      windowId: "small-1",
      win: window,
    });
    const openPanels = () => {
      const chat = view.getState();
      return {
        search: chat.searchOpen,
        members: chat.membersOpen,
        thread: chat.isThreadOpen,
        pinned: chat.pinnedPanelOpen,
      };
    };
    useShellStore.getState().setSelectedConversationId("conv-1");
    useShellStore.getState().openThreadForMessage("root-1");
    expect(hasPanelToClose(view)).toBe(false);
    view.setPinnedPanelOpen(true);
    view.openThreadForMessage("root-2");
    view.setMembersOpen(true);
    view.openSearch({ kind: "all" });

    const open = { search: true, members: true, thread: true, pinned: true };
    for (const panel of ["search", "members", "thread", "pinned"] as const) {
      expect(openPanels()).toEqual(open);
      expect(closeTopPanel(view)).toBe(true);
      open[panel] = false;
    }
    expect(openPanels()).toEqual(open);
    expect(closeTopPanel(view)).toBe(false);
    expect(useShellStore.getState().isThreadOpen).toBe(true);
  });
});
