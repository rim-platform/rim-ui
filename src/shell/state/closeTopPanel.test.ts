import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useAgentSessionsMenuStore } from "../../features/agents/state/useAgentSessionsMenuStore";
import { useMembersPanelStore } from "../../features/conversations/state/useMembersPanelStore";
import { useNotificationsPanelStore } from "../../features/notifications/state/useNotificationsPanelStore";
import { useMemberDirectoryStore } from "../../features/workspaces/state/useMemberDirectoryStore";
import { useWorkspaceStore } from "../../features/workspaces/state/useWorkspaceStore";
import { closeTopPanel, hasPanelToClose } from "./closeTopPanel";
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
});
