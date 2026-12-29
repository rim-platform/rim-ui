import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";

import { useWorkspaceStore } from "../../features/workspaces/state/useWorkspaceStore";
import { useShellStore, type MainSurface } from "../state/useShellStore";
import { goBack, openPlace, useNavigationHistory } from "./history";

const shell = () => useShellStore.getState();
/** Lets the history record what the last steps changed. */
const settle = () => act(() => Promise.resolve());

async function show(surface: MainSurface) {
  act(() => shell().setMainSurface(surface));
  await settle();
}

async function openChannel(conversationId: string) {
  act(() => {
    shell().setMainSurface({ kind: "conversation" });
    shell().setSelectedConversationId(conversationId);
  });
  await settle();
}

const session = (key: string): MainSurface => ({ kind: "agent-session", key });

/** Opens the remembered place, as the switch does. */
async function goToRemembered() {
  const place = shell().placeOutsideSessions;
  if (!place) throw new Error("no place remembered");
  act(() => openPlace(place));
  await settle();
}

const where = () => ({
  workspaceId: useWorkspaceStore.getState().workspaceId,
  surface: shell().mainSurface,
  conversationId: shell().selectedConversationId,
});

describe("what was visited last", () => {
  let unmount: () => void;

  beforeEach(async () => {
    shell().reset();
    useWorkspaceStore.setState({ workspaceId: "ws-1" });
    shell().setSelectedConversationId("dev");
    ({ unmount } = renderHook(() => useNavigationHistory()));
    await settle();
  });

  afterEach(() => {
    unmount();
    useWorkspaceStore.setState({ workspaceId: null });
    shell().reset();
  });

  it("returns to the latest place: session, #dev, #general, session, #general", async () => {
    await show(session("s1"));
    await openChannel("dev");
    await openChannel("general");
    await show(session("s1"));
    await goToRemembered();
    expect(where().conversationId).toBe("general");
    expect(shell().lastSessionKey).toBe("s1");
    expect(shell().previousSessionKey).toBeNull();
  });

  it("remembers the session before the last one", async () => {
    await show(session("s1"));
    await show(session("s2"));
    await openChannel("dev");
    await show(session("s2"));
    expect(shell().lastSessionKey).toBe("s2");
    expect(shell().previousSessionKey).toBe("s1");
    await show(session("s1"));
    expect(shell().lastSessionKey).toBe("s1");
    expect(shell().previousSessionKey).toBe("s2");
    act(() => shell().forgetSessionVisits(["s1"]));
    expect(shell().lastSessionKey).toBeNull();
    expect(shell().previousSessionKey).toBe("s2");
  });

  it("does not remember the Agent sessions list as a place to return to", async () => {
    await openChannel("general");
    await show({ kind: "agent-sessions" });
    await show(session("s1"));
    expect(shell().placeOutsideSessions?.conversationId).toBe("general");
  });

  it("returns to Home and to a project", async () => {
    await show({ kind: "home" });
    await show(session("s1"));
    await goToRemembered();
    expect(where().surface).toEqual({ kind: "home" });

    await show({ kind: "project", id: "p" });
    await show(session("s1"));
    await goToRemembered();
    expect(where().surface).toEqual({ kind: "project", id: "p" });
  });

  it("returns across workspaces to the conversation left", async () => {
    await openChannel("general");
    act(() => {
      useWorkspaceStore.setState({ workspaceId: "ws-2" });
      shell().setSelectedConversationId(null);
      shell().setMainSurface(session("s1"));
    });
    await settle();
    await goToRemembered();
    expect(where()).toEqual({
      workspaceId: "ws-1",
      surface: { kind: "conversation" },
      conversationId: "general",
    });
  });

  it("Back to a place makes it the one returned to", async () => {
    await openChannel("general");
    await openChannel("releases");
    await show(session("s1"));
    act(() => {
      goBack();
    });
    await settle();
    act(() => {
      goBack();
    });
    await settle();
    expect(where().conversationId).toBe("general");
    await show(session("s1"));
    expect(shell().placeOutsideSessions?.conversationId).toBe("general");
  });

  it("forgets a place that is gone, and only that one", async () => {
    await openChannel("general");
    await show(session("s1"));
    act(() => shell().forgetPlaceOutside((place) => place.conversationId === "dev"));
    expect(shell().placeOutsideSessions?.conversationId).toBe("general");
    act(() => shell().forgetPlaceOutside((place) => place.conversationId === "general"));
    expect(shell().placeOutsideSessions).toBeNull();
  });

  it("forgets everything on reset", async () => {
    await show(session("s1"));
    await show(session("s2"));
    act(() => shell().reset());
    expect(shell().placeOutsideSessions).toBeNull();
    expect(shell().lastSessionKey).toBeNull();
    expect(shell().previousSessionKey).toBeNull();
  });
});
