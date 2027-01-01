import { StrictMode, type ReactNode } from "react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "@tauri-apps/api/window",
  async () => (await import("../../../test/fakeDesktopWindows")).fakeWindowModule,
);
vi.mock(
  "@tauri-apps/api/event",
  async () => (await import("../../../test/fakeDesktopWindows")).fakeEventModule,
);
const platform = vi.hoisted(() => ({ value: "desktop" }));
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => platform.value,
}));
const request = vi.hoisted(() => vi.fn());
vi.mock("../../conversations/api/useConversation", () => ({ requestConversation: request }));
vi.mock("../components/ChatWindow", () => ({ ChatWindow: () => null }));
const servers = vi.hoisted(() => ({ data: undefined as { id: string }[] | undefined }));
vi.mock("../../workspaces/api/useMyServers", () => ({ useMyServers: () => servers }));

import { queryKeys } from "../../../core/query/keys";
import { useToastStore } from "../../../shared/toast/useToastStore";
import { asked } from "../../../test/fakeDesktopWindows";
import {
  allowSmallWindows,
  onlySmallWindow,
  resetSmallWindows,
} from "../../../test/fakeSmallWindows";
import { createTestQueryClient } from "../../../test/utils";
import { useOfflineStore } from "../../offline/state/useOfflineStore";
import type { SpaceRecord } from "../../relay/state/relayDb";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { SmallWindowsHost } from "../components/SmallWindowsHost";
import { useChatWindowsStore, willReopen } from "../state/useChatWindowsStore";
import { useSmallWindowsStore } from "../state/useSmallWindowsStore";
import { closeSmallWindow, openSmallWindow } from "./smallWindows";
import { useReopenChatWindows } from "./useReopenChatWindows";

/** Whether a chat's window is about to open again. */
function waits(workspaceId: string, conversationId: string): boolean {
  return willReopen(useChatWindowsStore.getState().waiting, { workspaceId, conversationId });
}

const entry = (conversationId: string, workspaceId = "ws-1") => ({
  workspaceId,
  conversationId,
  width: 700,
  height: 800,
});
const refusal = (code: string) =>
  Object.assign(new Error(code), { response: { errors: [{ extensions: { code } }] } });

/** The chats whose windows are open, in the order they opened. */
const opened = () =>
  useSmallWindowsStore
    .getState()
    .windows.map(({ content }) => (content.kind === "chat" ? content.conversationId : null));
const listed = () => useChatWindowsStore.getState().chats.map((chat) => chat.conversationId);

function Shell() {
  useReopenChatWindows();
  return <SmallWindowsHost />;
}

describe("reopening the chat windows", () => {
  let qc: QueryClient;
  let open: ReturnType<typeof allowSmallWindows>;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <StrictMode>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </StrictMode>
  );

  /** Starts the app with `chats` stored, and waits until nothing more happens. */
  async function start(...chats: ReturnType<typeof entry>[]) {
    useChatWindowsStore.setState({ chats, waiting: chats });
    const shell = render(<Shell />, { wrapper });
    await settle();
    return { again: () => shell.rerender(<Shell />), unmount: shell.unmount };
  }
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  /** Holds the answers about chats back; the returned function gives those asked for so far. */
  function answerLater() {
    const answers: (() => void)[] = [];
    request.mockImplementation(
      (_ws: string, id: string) => new Promise((resolve) => answers.push(() => resolve({ id }))),
    );
    return async () => {
      for (const give of answers.splice(0)) give();
      await settle();
    };
  }
  const relayKnows = (spaces: Record<string, SpaceRecord> = {}) =>
    useRelayStore.setState({
      status: "ready",
      info: { serverId: "srv", roles: [], directSpaceId: "direct" },
      spaces,
    });

  beforeEach(() => {
    qc = createTestQueryClient();
    qc.setDefaultOptions({ queries: { gcTime: Infinity } });
    open = allowSmallWindows();
    platform.value = "desktop";
    servers.data = [{ id: "ws-1" }];
    request.mockReset().mockImplementation(async (_ws: string, id: string) => ({ id }));
    relayKnows();
  });

  afterEach(() => {
    resetSmallWindows();
    useChatWindowsStore.setState({ chats: [], waiting: [] });
    useRelayStore.getState().reset();
    useOfflineStore.setState({ offline: false });
    useToastStore.setState({ toasts: [] });
    vi.restoreAllMocks();
  });

  it("opens each once at its size, in order and without focus", async () => {
    await start(entry("one"), entry("two"));
    expect(opened()).toEqual(["one", "two"]);
    expect(open).toHaveBeenCalledTimes(2);
    for (const call of open.mock.calls) {
      expect(call[0]).toMatch(/^about:blank#small-\d+:700x800:unfocused$/u);
    }
    expect(asked.filter((what) => /show|setFocus/u.test(what))).toEqual([]);
    expect(useChatWindowsStore.getState().chats).toEqual([entry("one"), entry("two")]);
    expect(waits("ws-1", "one")).toBe(false);
    expect(qc.getQueryData(queryKeys.conversation("ws-1", "one"))).toEqual({ id: "one" });
  });

  it("opens the next only once the one before has", async () => {
    const answer = answerLater();
    await start(entry("one"), entry("two"));
    expect(opened()).toEqual([]);
    expect(request.mock.calls.every(([, id]) => id === "one")).toBe(true);
    await answer();
    expect(opened()).toEqual(["one"]);
    expect(request).toHaveBeenLastCalledWith("ws-1", "two");
    await answer();
    expect(opened()).toEqual(["one", "two"]);
  });

  it("waits for the workspace list and the relay", async () => {
    servers.data = undefined;
    useRelayStore.getState().reset();
    const { again } = await start(entry("one"));
    expect(opened()).toEqual([]);
    servers.data = [{ id: "ws-1" }];
    again();
    await settle();
    expect(opened()).toEqual([]);
    expect(waits("ws-1", "one")).toBe(true);
    act(() => relayKnows());
    await settle();
    expect(opened()).toEqual(["one"]);
  });

  it("opens those of the direct space and of workspaces on other servers", async () => {
    relayKnows({ far: { spaceId: "far" } as SpaceRecord });
    await start(entry("dm", "direct"), entry("away", "far"));
    expect(opened()).toEqual(["dm", "away"]);
  });

  it("drops a workspace that is no longer the person's, without a word", async () => {
    await start(entry("old", "left"), entry("one"));
    expect(opened()).toEqual(["one"]);
    expect(listed()).toEqual(["one"]);
    expect(request).not.toHaveBeenCalledWith("left", "old");
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it.each(["NOT_FOUND", "FORBIDDEN"])("drops a chat that answers %s", async (code) => {
    request.mockImplementation(async (_ws: string, id: string) => {
      if (id === "gone") throw refusal(code);
      return { id };
    });
    await start(entry("gone"), entry("one"));
    expect(opened()).toEqual(["one"]);
    expect(listed()).toEqual(["one"]);
    expect(waits("ws-1", "gone")).toBe(false);
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it.each([
    ["the network fails", new TypeError("Failed to fetch")],
    ["the server fails", refusal("INTERNAL")],
  ])("opens a chat when %s", async (_name, error) => {
    request.mockRejectedValue(error);
    await start(entry("one"));
    expect(opened()).toEqual(["one"]);
    expect(listed()).toEqual(["one"]);
  });

  it("opens what it can offline, and the rest once the relay knows its workspaces", async () => {
    useRelayStore.getState().reset();
    useOfflineStore.setState({ offline: true });
    request.mockRejectedValue(new TypeError("Failed to fetch"));
    await start(entry("away", "far"), entry("one"));
    expect(opened()).toEqual(["one"]);
    expect(listed()).toEqual(["away", "one"]);
    act(() => relayKnows({ far: { spaceId: "far" } as SpaceRecord }));
    await settle();
    expect(opened()).toEqual(["one", "away"]);
  });

  it("keeps a chat whose window is refused, and says nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    open.mockReturnValue(null);
    await start(entry("one"));
    expect(opened()).toEqual([]);
    expect(listed()).toEqual(["one"]);
    expect(waits("ws-1", "one")).toBe(false);
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it("leaves one the person opened and closed meanwhile alone", async () => {
    const answer = answerLater();
    await start(entry("one"));
    act(() => void openSmallWindow({ kind: "chat", workspaceId: "ws-1", conversationId: "one" }));
    act(() => closeSmallWindow(onlySmallWindow().id));
    await answer();
    expect(opened()).toEqual([]);
    expect(listed()).toEqual([]);
  });

  it("opens nothing after the app locked while it asked", async () => {
    const answer = answerLater();
    const { unmount } = await start(entry("one"));
    unmount();
    await answer();
    expect(open).not.toHaveBeenCalled();
    expect(listed()).toEqual(["one"]);
  });

  it("does not open one again that was closed after the start", async () => {
    const { again } = await start(entry("one"));
    act(() => closeSmallWindow(onlySmallWindow().id));
    servers.data = [{ id: "ws-1" }, { id: "ws-2" }];
    again();
    await settle();
    expect(opened()).toEqual([]);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("opens none off the desktop app", async () => {
    platform.value = "web";
    await start(entry("one"));
    expect(open).not.toHaveBeenCalled();
  });
});
