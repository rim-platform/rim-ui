import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";

import { useWorkspaceStore } from "../../features/workspaces/state/useWorkspaceStore";
import { HISTORY_LIMIT, useShellStore, type MainSurface } from "../state/useShellStore";
import { goBack, goForward, goUpTo, useNavigationHistory } from "./history";

const shell = () => useShellStore.getState();
/** Lets the history record what the last steps changed. */
const settle = () => act(() => Promise.resolve());
const openConversation = (id: string) => shell().setSelectedConversationId(id);
const where = () => ({
  workspaceId: useWorkspaceStore.getState().workspaceId,
  surface: shell().mainSurface.kind,
  conversationId: shell().selectedConversationId,
});

describe("navigation history", () => {
  beforeEach(() => {
    shell().reset();
    useWorkspaceStore.setState({ workspaceId: "ws-1" });
    shell().setSelectedConversationId("c-1");
  });

  afterEach(() => {
    useWorkspaceStore.setState({ workspaceId: null });
    shell().reset();
  });

  it("records each place opened, and goes back and forward through them", async () => {
    const { unmount } = renderHook(() => useNavigationHistory());
    await settle();
    openConversation("c-2");
    await settle();
    shell().setMainSurface({ kind: "settings" });
    await settle();
    expect(shell().history).toHaveLength(3);

    expect(goBack()).toBe(true);
    await settle();
    expect(where()).toEqual({
      workspaceId: "ws-1",
      surface: "conversation",
      conversationId: "c-2",
    });
    expect(goBack()).toBe(true);
    await settle();
    expect(where()).toEqual({
      workspaceId: "ws-1",
      surface: "conversation",
      conversationId: "c-1",
    });
    expect(goBack()).toBe(false);
    await settle();

    expect(goForward()).toBe(true);
    await settle();
    expect(goForward()).toBe(true);
    await settle();
    expect(where().surface).toBe("settings");
    expect(goForward()).toBe(false);
    await settle();
    // Going back and forward records nothing new.
    expect(shell().history).toHaveLength(3);
    unmount();
  });

  it("drops what was forward when a new place opens after Back", async () => {
    const { unmount } = renderHook(() => useNavigationHistory());
    await settle();
    openConversation("c-2");
    await settle();
    openConversation("c-3");
    await settle();
    goBack();
    await settle();
    goBack();
    await settle();
    openConversation("c-9");
    await settle();
    expect(shell().history.map((p) => p.conversationId)).toEqual(["c-1", "c-9"]);
    expect(goForward()).toBe(false);
    await settle();
    unmount();
  });

  it("goes back across workspaces, to the conversation that was open there", async () => {
    const { unmount } = renderHook(() => useNavigationHistory());
    await settle();
    useWorkspaceStore.getState().setWorkspaceId("ws-2");
    await settle();
    openConversation("c-20");
    await settle();
    // The workspace and the conversation it opens on are one place.
    expect(shell().history).toHaveLength(2);

    goBack();
    await settle();
    expect(where()).toEqual({
      workspaceId: "ws-1",
      surface: "conversation",
      conversationId: "c-1",
    });
    goForward();
    await settle();
    expect(where()).toEqual({
      workspaceId: "ws-2",
      surface: "conversation",
      conversationId: "c-20",
    });
    unmount();
  });

  it("keeps at most the newest places, dropping the oldest", async () => {
    const { unmount } = renderHook(() => useNavigationHistory());
    await settle();
    for (let i = 0; i < HISTORY_LIMIT + 10; i += 1) {
      openConversation(`c-x${i}`);
      await settle();
    }
    expect(shell().history).toHaveLength(HISTORY_LIMIT);
    expect(shell().history[0].conversationId).toBe("c-x10");
    expect(shell().historyIndex).toBe(HISTORY_LIMIT - 1);
    unmount();
  });

  describe("the agent session pages", () => {
    const AGENTS = { kind: "settings", tab: "agents" } as const;
    const LIST = { kind: "agent-sessions" } as const;
    const SESSION = { kind: "agent-session", key: "k1" } as const;
    /** Shows `surface` and lets the history record it. */
    const visit = async (surface: MainSurface) => {
      shell().setMainSurface(surface);
      await settle();
    };
    const back = async () => {
      expect(goBack()).toBe(true);
      await settle();
      return shell().mainSurface;
    };

    it("goes back from the list to the page it was opened from", async () => {
      const { unmount } = renderHook(() => useNavigationHistory());
      await settle();
      await visit(AGENTS);
      await visit(LIST);
      expect(await back()).toEqual(AGENTS);
      expect(await back()).toEqual({ kind: "conversation" });
      expect(shell().selectedConversationId).toBe("c-1");
      unmount();
    });

    it("goes back from a session opened from the list to the list, then before it", async () => {
      const { unmount } = renderHook(() => useNavigationHistory());
      await settle();
      await visit(AGENTS);
      await visit(LIST);
      await visit(SESSION);
      expect(await back()).toEqual(LIST);
      expect(await back()).toEqual(AGENTS);
      unmount();
    });

    it("goes back from a session opened from a channel to that channel", async () => {
      const { unmount } = renderHook(() => useNavigationHistory());
      await settle();
      openConversation("c-2");
      await settle();
      await visit(SESSION);
      expect(await back()).toEqual({ kind: "conversation" });
      expect(where().conversationId).toBe("c-2");
      unmount();
    });

    it("steps back to the list it came from, so Back does not return to the session", async () => {
      const { unmount } = renderHook(() => useNavigationHistory());
      await settle();
      await visit(AGENTS);
      await visit(LIST);
      await visit(SESSION);
      goUpTo(LIST);
      await settle();
      expect(shell().mainSurface).toEqual(LIST);
      expect(shell().history.map((place) => place.surface.kind)).toEqual([
        "conversation",
        "settings",
        "agent-sessions",
        "agent-session",
      ]);
      expect(await back()).toEqual(AGENTS);
      expect(goForward()).toBe(true);
      await settle();
      expect(goForward()).toBe(true);
      await settle();
      expect(shell().mainSurface).toEqual(SESSION);
      unmount();
    });

    it("opens the list as a new place from a session that came from a channel", async () => {
      const { unmount } = renderHook(() => useNavigationHistory());
      await settle();
      await visit(SESSION);
      goUpTo(LIST);
      await settle();
      expect(shell().mainSurface).toEqual(LIST);
      expect(await back()).toEqual(SESSION);
      expect(await back()).toEqual({ kind: "conversation" });
      expect(where().conversationId).toBe("c-1");
      unmount();
    });
  });

  it("goes back from a project's settings to its page, then to the project before it", async () => {
    const { unmount } = renderHook(() => useNavigationHistory());
    await settle();
    const places: MainSurface[] = [
      { kind: "project", id: "a" },
      { kind: "project", id: "b" },
      { kind: "project", id: "b", page: "settings" },
    ];
    for (const place of places) {
      shell().setMainSurface(place);
      await settle();
    }
    goBack();
    await settle();
    expect(shell().mainSurface).toEqual({ kind: "project", id: "b" });
    goBack();
    await settle();
    expect(shell().mainSurface).toEqual({ kind: "project", id: "a" });
    unmount();
  });

  it("records nothing for a place that did not change", async () => {
    const { unmount } = renderHook(() => useNavigationHistory());
    await settle();
    shell().setMainSurface({ kind: "conversation" });
    await settle();
    openConversation("c-1");
    await settle();
    expect(shell().history).toHaveLength(1);
    unmount();
  });
});
