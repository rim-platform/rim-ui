/** A chat in a window of its own, beside the main window. */

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "@tauri-apps/api/window",
  async () => (await import("../../../test/fakeDesktopWindows")).fakeWindowModule,
);
vi.mock(
  "@tauri-apps/api/event",
  async () => (await import("../../../test/fakeDesktopWindows")).fakeEventModule,
);
const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
const platform = vi.hoisted(() => ({ current: "desktop" }));
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => platform.current,
}));
const shell = vi.hoisted(() => ({ show: vi.fn(() => Promise.resolve(null)) }));
vi.mock("../../desktop-shell/api/desktopShell", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../desktop-shell/api/desktopShell")>()),
  desktopShowWindow: shell.show,
}));
vi.mock("../../plugins/api/usePluginCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../plugins/api/usePluginCommands")>()),
  usePluginCommands: () => [],
  usePluginContextMenuCommands: () => [],
}));

import { ConversationTypeEnum } from "../../../core/graphql/generated/schema-types";
import { queryKeys } from "../../../core/query/keys";
import { queryClient } from "../../../core/query/queryClient";
import { ConversationHeader } from "../../../shell/components/ConversationHeader";
import { useShellStore } from "../../../shell/state/useShellStore";
import { ToastContainer } from "../../../shared/toast";
import { useToastStore } from "../../../shared/toast/useToastStore";
import { activeWindowId } from "../../../shared/utils/appWindows";
import {
  backendCommand,
  clearServedCommands,
  commandSucceeded,
  sentCommands,
  serveHostCommands,
} from "../../../test/clickCommands";
import { asked, requestClose } from "../../../test/fakeDesktopWindows";
import {
  allowSmallWindows,
  goToWindow,
  onlySmallWindow,
  openedSmallWindow,
  resetSmallWindows,
} from "../../../test/fakeSmallWindows";
import { RuntimeProvider } from "../../../core/runtime/RuntimeProvider";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { mainChatView } from "../../chat-view/mainChatView";
import { useChatView } from "../../chat-view/useChatView";
import { useChatWindowsStore } from "../state/useChatWindowsStore";
import { KeybindProvider } from "../../commands/runtime/KeybindProvider";
import { runCommandFromClick } from "../../commands/runtime/runFromClick";
import { useDeviceKeybindStore } from "../../commands/state/useDeviceKeybindStore";
import {
  baseReadHandlers,
  callsTo,
  graphqlError,
  makeConversation,
  routeRequests,
} from "../../conversations/__fixtures__/conversations";
import { ConversationSelectionRuntime } from "../../conversations/components/ConversationSelectionRuntime";
import { closeLeftConversation } from "../../conversations/api/useChannelMembership";
import { leaveInvitation } from "../../conversations/api/useConversationInvite";
import { showConversation } from "../../conversations/hooks/useOpenConversation";
import { handleMemberRemovedFromConversation } from "../../conversations/state/membershipEvents";
import { isConversationShown } from "../../conversations/state/useUnreadEventHandler";
import { useUnreadStore } from "../../conversations/state/useUnreadStore";
import { isWatching } from "../../notifications/runtime/useNotificationEventHandler";
import { MessageTimeline } from "../../messages/components/MessageTimeline";
import { useDraftStore } from "../../messages/state/useDraftStore";
import { useReplyTargetStore } from "../../messages/state/useReplyTargetStore";
import { useSelectedMessageStore } from "../../messages/state/useSelectedMessageStore";
import { liveWorkspaces } from "../../workspaces/state/liveWorkspaces";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import type { MessageItem } from "../../../core/types/messages";
import { leaveWorkspace } from "../../workspaces/state/memberEvents";
import { showInChatWindow, useChatWindow } from "../runtime/chatWindow";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { chatWindowItems, openChatWindow } from "../runtime/openChatWindow";
import { closeSmallWindow } from "../runtime/smallWindows";
import { useSmallWindowsStore } from "../state/useSmallWindowsStore";
import { ChatWindowNote } from "./ChatWindowNote";
import { SmallWindowsHost } from "./SmallWindowsHost";

const NOTE = "This chat is in its own window";

/** The workspace of each chat served. */
const WORKSPACES: Record<string, string> = {
  "c-1": "ws-1",
  "c-2": "ws-1",
  "c-3": "ws-1",
  "c-far": "ws-2",
};

function message(conversationId: string, n: number): MessageItem {
  return {
    id: `${conversationId}-m${n}`,
    serverId: WORKSPACES[conversationId],
    conversationId,
    threadId: null,
    authorId: "me",
    author: { id: "me", username: "me", displayName: "Me", avatarUrl: null },
    text: `${conversationId} message ${n}`,
    hasAttachments: false,
    isPinned: false,
    mentionedUserIds: [],
    forwardedFromMessageId: null,
    forwardedFrom: null,
    isDeleted: false,
    sentAt: `2026-10-09T10:0${n}:00Z`,
    reactions: [],
    attachments: [],
    linkPreviews: [],
  };
}

const conversation = (id: string) =>
  makeConversation({ id, serverId: WORKSPACES[id], title: `chat ${id}` });

function serve(overrides: Parameters<typeof routeRequests>[1] = {}) {
  routeRequests(requestMock, {
    "query Conversation(": ({ conversationId }) => ({
      conversation: conversation(String(conversationId)),
    }),
    "query Messages": ({ conversationId }) => ({
      messages: {
        items: [1, 2, 3].map((n) => message(String(conversationId), n)),
        next: null,
        prev: null,
        pageInfo: { hasNext: false, hasPrev: false },
      },
    }),
    "query ThreadByRootMessage": () => ({ threadByRootMessage: null }),
    "mutation SendMessage": () => ({ sendMessage: { id: "sent" } }),
    "mutation EditMessage": () => ({ editMessage: { id: "edited" } }),
    // After "query Messages", which "query Me" is the start of.
    ...baseReadHandlers,
    ...overrides,
  });
}

/** Gives the lists of `win` and their rows a size, which the virtual list needs to draw them. */
function layOut(win: Window) {
  const { HTMLElement, Element } = win as unknown as typeof globalThis;
  const size = (list: number, row: number) =>
    function (this: Element) {
      return this.hasAttribute("data-message-list") ? list : row;
    };
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(size(600, 40));
  vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(size(600, 40));
  vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(size(800, 800));
  Element.prototype.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
}

/** The main window's chat, or what it says of one that is in a window of its own. */
function MainChat() {
  const workspaceId = useChatView((s) => s.workspaceId);
  const conversationId = useChatView((s) => s.conversationId);
  const windowId = useChatWindow(workspaceId, conversationId);
  if (windowId !== null) return <ChatWindowNote windowId={windowId} />;
  return (
    <>
      <ConversationHeader />
      <MessageTimeline />
    </>
  );
}

function renderApp() {
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RuntimeProvider>
        <KeybindProvider>
          <MainChat />
          <ConversationSelectionRuntime />
          <ToastContainer />
          <SmallWindowsHost />
        </KeybindProvider>
      </RuntimeProvider>
    </QueryClientProvider>,
  );
  unmount = view.unmount;
}

let unmount: () => void = () => {};

/** What the small window shows. */
function small() {
  const { id, win } = onlySmallWindow();
  const { body } = win.document;
  return {
    id,
    win,
    ui: within(body),
    list: () => body.querySelector<HTMLElement>("[data-message-list]")!,
    row: (rowId: string) => body.querySelector<HTMLElement>(`[data-message-id="${rowId}"]`),
    composer: () => body.querySelector<HTMLTextAreaElement>("[data-composer-input]")!,
    thread: () => body.querySelector<HTMLElement>("[data-panel='threadPane']"),
  };
}

/** Opens the window of a chat, with its messages and its message box there, and goes to it. */
async function openWindow(workspaceId: string, conversationId: string) {
  act(() => openChatWindow(workspaceId, conversationId));
  goToWindow((await openedSmallWindow()).win);
  await waitFor(() => expect(small().composer()).toBeTruthy());
  await waitFor(() => expect(small().row(`${conversationId}-m3`)).toBeTruthy());
  return small();
}

const mainComposer = () => document.querySelector<HTMLTextAreaElement>("[data-composer-input]");

beforeEach(() => {
  platform.current = "desktop";
  Object.defineProperty(window, "__TAURI_INTERNALS__", { value: {}, configurable: true });
  requestMock.mockReset();
  serve();
  layOut(window);
  const open = allowSmallWindows();
  const openWithSize = open.getMockImplementation()!;
  open.mockImplementation((url) => {
    const win = openWithSize(url)!;
    layOut(win);
    return win;
  });
  useAuthStore.setState({ session: { userId: "me" } });
  useWorkspaceStore.setState({ workspaceId: "ws-1" });
  useShellStore.getState().reset();
  useShellStore.getState().setSelectedConversationId("c-1");
  serveHostCommands("ws-1", []);
  serveHostCommands("ws-2", []);
});

afterEach(() => {
  act(() => unmount());
  resetSmallWindows();
  queryClient.clear();
  clearServedCommands();
  useDraftStore.setState({ drafts: {} });
  useReplyTargetStore.setState({ targets: {} });
  useSelectedMessageStore.setState({ selections: {}, actions: {} });
  useDeviceKeybindStore.setState({ keybinds: [] });
  useToastStore.setState({ toasts: [] });
  useUnreadStore.setState({ counts: {} });
  useShellStore.getState().reset();
  useWorkspaceStore.setState({ workspaceId: null });
  useAuthStore.setState({ session: null });
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  vi.restoreAllMocks();
  shell.show.mockClear();
});

describe("a chat in a window of its own", () => {
  it("moves from the header's button, leaving a note that shows it or brings it back", async () => {
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: "Open in new window" }));
    const { id, win } = await openedSmallWindow();
    expect(screen.getByRole("heading", { name: NOTE })).toBeInTheDocument();
    expect(mainComposer()).toBeNull();
    expect(mainChatView.getState()).toMatchObject({ conversationId: "c-1", shown: false });
    await waitFor(() => expect(small().ui.getByRole("heading", { name: "chat c-1" })).toBeTruthy());
    expect(small().ui.queryByRole("button", { name: "Open in new window" })).toBeNull();
    await waitFor(() => expect(win.document.activeElement).toBe(small().composer()));
    expect(win.document.title).toBe("#chat c-1 · RIM");

    fireEvent.click(screen.getByRole("button", { name: "Show window" }));
    await waitFor(() => expect(asked).toContain(`${id} setFocus`));
    fireEvent.click(screen.getByRole("button", { name: "Bring it back here" }));
    expect(useSmallWindowsStore.getState().windows).toHaveLength(0);
    expect(screen.queryByText(NOTE)).toBeNull();
    await waitFor(() => expect(mainComposer()).not.toBeNull());
  });

  it("sends, edits and opens a thread beside another chat of another workspace", async () => {
    renderApp();
    const chat = await openWindow("ws-2", "c-far");
    const before = mainChatView.getState();

    fireEvent.change(chat.composer(), { target: { value: "hello" } });
    fireEvent.submit(chat.composer().closest("form")!);
    await waitFor(() => expect(callsTo(requestMock, "mutation SendMessage")).toHaveLength(1));
    expect(callsTo(requestMock, "mutation SendMessage")[0]).toMatchObject({
      input: { serverId: "ws-2", conversationId: "c-far", text: "hello" },
    });
    await waitFor(() => expect(chat.composer().value).toBe(""));

    act(() => chat.list().focus());
    fireEvent.keyDown(chat.list(), { key: "e" });
    const editor = chat.list().querySelector("textarea")!;
    fireEvent.change(editor, { target: { value: "changed" } });
    fireEvent.keyDown(editor, { key: "Enter" });
    await waitFor(() => expect(callsTo(requestMock, "mutation EditMessage")).toHaveLength(1));
    await waitFor(() => expect(chat.list().querySelector("textarea")).toBeNull());

    act(() => chat.list().focus());
    fireEvent.keyDown(chat.list(), { key: "t" });
    expect(chat.thread()).not.toBeNull();

    expect(mainChatView.getState()).toEqual(before);
    expect(mainComposer()).not.toBeNull();
    expect(activeWindowId()).toBe(chat.id);
  });

  it("covers the chat with one panel at a time, which Escape closes before anything else", async () => {
    renderApp();
    const chat = await openWindow("ws-1", "c-2");
    const escape = () => fireEvent.keyDown(chat.win.document.body, { key: "Escape" });
    await act(() => runCommandFromClick("workspace.toggle_conversation_members"));
    expect(chat.ui.getByRole("region", { name: "Members" })).toBeTruthy();
    await act(() => runCommandFromClick("workspace.toggle_pinned_messages"));
    expect(chat.ui.queryByRole("region", { name: "Members" })).toBeNull();
    expect(chat.ui.getByRole("region", { name: "Pinned messages" })).toBeTruthy();

    escape();
    await waitFor(() =>
      expect(chat.ui.queryByRole("region", { name: "Pinned messages" })).toBeNull(),
    );
    escape();
    escape();
    expect(onlySmallWindow().id).toBe(chat.id);
    expect(mainChatView.getState()).toMatchObject({ membersOpen: false, pinnedPanelOpen: false });
  });

  it("counts what is new in its title until it has focus", async () => {
    renderApp();
    const { win } = await openWindow("ws-1", "c-2");
    goToWindow(window);
    act(() => win.dispatchEvent(new Event("blur")));
    act(() => useUnreadStore.setState({ counts: { "c-2": 3 } }));
    expect(win.document.title).toBe("(3) #chat c-2 · RIM");
    goToWindow(win);
    expect(win.document.title).toBe("#chat c-2 · RIM");
  });

  it("keeps both workspaces live, each once", async () => {
    renderApp();
    expect(liveWorkspaces()).toEqual(["ws-1"]);
    await openWindow("ws-2", "c-far");
    expect(liveWorkspaces()).toEqual(["ws-1", "ws-2"]);
    act(() => useWorkspaceStore.setState({ workspaceId: "ws-2" }));
    expect(liveWorkspaces()).toEqual(["ws-2"]);
    act(() => closeSmallWindow(onlySmallWindow().id));
    act(() => useWorkspaceStore.setState({ workspaceId: "ws-1" }));
    expect(liveWorkspaces()).toEqual(["ws-1"]);
  });

  it("closes the main window's panels beside the chat when it is taken out", async () => {
    renderApp();
    act(() => {
      mainChatView.openThreadForMessage("c-1-m1");
      mainChatView.setMembersOpen(true);
    });
    await openWindow("ws-1", "c-1");
    expect(mainChatView.getState()).toMatchObject({ isThreadOpen: false, membersOpen: false });
  });

  it("does not open off the desktop, nor for an invitation", () => {
    renderApp();
    platform.current = "web";
    act(() => openChatWindow("ws-1", "c-1"));
    platform.current = "desktop";
    queryClient.setQueryData(
      queryKeys.conversation("ws-1", "c-2"),
      makeConversation({
        id: "c-2",
        conversationType: ConversationTypeEnum.GROUP,
        memberIds: ["u-alice"],
        pendingMemberIds: ["me"],
      }),
    );
    act(() => openChatWindow("ws-1", "c-2"));
    expect(useSmallWindowsStore.getState().windows).toHaveLength(0);
    expect(chatWindowItems("ws-1", "c-2")).toEqual([]);
    expect(chatWindowItems("ws-1", "c-1")).toMatchObject([{ label: "Open in new window" }]);
  });
});

describe("its commands and keys", () => {
  const bind = (keystroke: string, commandId: string) =>
    useDeviceKeybindStore.getState().add({ keystroke, commandId, context: "GLOBAL" });
  const press = (win: Window, key: string) =>
    fireEvent.keyDown(win.document.body, { key, code: `Key${key.toUpperCase()}`, altKey: true });

  it("opens the chat or the session on screen with the command, and says so where it is", async () => {
    bind("Alt+W", "workspace.open_in_window");
    renderApp();
    press(window, "w");
    const { id, win } = await openedSmallWindow();
    expect(onlySmallWindow().content).toEqual({
      kind: "chat",
      workspaceId: "ws-1",
      conversationId: "c-1",
    });
    goToWindow(win);
    press(win, "w");
    await waitFor(() =>
      expect(within(win.document.body).getByText(/already in its own window/u)).toBeTruthy(),
    );
    expect(onlySmallWindow().id).toBe(id);
    expect(shell.show).not.toHaveBeenCalled();

    goToWindow(window);
    act(() => useShellStore.getState().setMainSurface({ kind: "agent-session", key: "s1" }));
    press(window, "w");
    await waitFor(() => expect(useSmallWindowsStore.getState().windows).toHaveLength(2));
    expect(useSmallWindowsStore.getState().windows[1].content).toEqual({
      kind: "agent-session",
      key: "s1",
    });
  });

  it("says to open something first where there is nothing to open", async () => {
    renderApp();
    act(() => useShellStore.getState().setMainSurface({ kind: "home" }));
    await act(() => runCommandFromClick("workspace.open_in_window"));
    expect(await screen.findByText(/Open a conversation or an agent session first/u)).toBeTruthy();
    expect(useSmallWindowsStore.getState().windows).toHaveLength(0);
  });

  it("act on its chat, while those of other pages go on in the main window", async () => {
    bind("Alt+P", "workspace.toggle_pinned_messages");
    bind("Alt+H", "workspace.open_home");
    renderApp();
    const chat = await openWindow("ws-2", "c-far");
    press(chat.win, "p");
    expect(chat.ui.getByRole("region", { name: "Pinned messages" })).toBeTruthy();
    expect(mainChatView.getState().pinnedPanelOpen).toBe(false);
    expect(activeWindowId()).toBe(chat.id);

    press(chat.win, "h");
    expect(useShellStore.getState().mainSurface.kind).toBe("home");
    expect(activeWindowId()).toBeNull();
    expect(shell.show).toHaveBeenCalledTimes(1);
  });

  it("minimize, maximize and close the window they are pressed in", async () => {
    bind("Alt+M", "app.minimize_window");
    bind("Alt+X", "app.toggle_maximize_window");
    bind("Alt+C", "app.close_window");
    renderApp();
    const chat = await openWindow("ws-2", "c-far");
    asked.length = 0;
    press(chat.win, "m");
    await waitFor(() => expect(asked).toEqual([`${chat.id} minimize`]));
    press(chat.win, "x");
    await waitFor(() => expect(asked).toContain(`${chat.id} toggleMaximize`));
    press(chat.win, "c");
    await waitFor(() => expect(useSmallWindowsStore.getState().windows).toHaveLength(0));
    expect(asked.filter((what) => what.startsWith("main"))).toEqual([]);
    expect(shell.show).not.toHaveBeenCalled();
  });

  it("sends a server command with the chat it was started on", async () => {
    serve({ "mutation ExecuteCommand": () => commandSucceeded() });
    serveHostCommands("ws-2", [backendCommand("notifications.clear_mute")]);
    renderApp();
    const chat = await openWindow("ws-2", "c-far");
    await act(() => runCommandFromClick("notifications.clear_mute"));
    expect(sentCommands(requestMock)[0].commandContext).toMatchObject({
      workspaceId: "ws-2",
      conversationId: "c-far",
    });
    expect(activeWindowId()).toBe(chat.id);
  });

  it("go to the chat's window when the main one only says where it is", async () => {
    bind("Alt+P", "workspace.toggle_pinned_messages");
    bind("Alt+U", "chat.mark_conversation_unread");
    renderApp();
    const chat = await openWindow("ws-1", "c-1");
    goToWindow(window);
    press(window, "u");
    expect(activeWindowId()).toBeNull();
    press(window, "p");
    expect(chat.ui.getByRole("region", { name: "Pinned messages" })).toBeTruthy();
    expect(activeWindowId()).toBe(chat.id);
    await waitFor(() => expect(asked).toContain(`${chat.id} setFocus`));
  });
});

describe("choosing a chat that has a window", () => {
  it("in the main window brings it forward and leaves the note", async () => {
    renderApp();
    const { id } = await openWindow("ws-1", "c-2");
    goToWindow(window);
    asked.length = 0;
    expect(screen.queryByText(NOTE)).toBeNull();
    act(() => showConversation("c-2", "ws-1"));
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    await waitFor(() => expect(asked).toContain(`${id} setFocus`));
  });

  it("in a small window leaves the main one as it is", async () => {
    renderApp();
    const { win } = await openWindow("ws-1", "c-2");
    goToWindow(win);
    act(() => showConversation("c-2", "ws-1"));
    expect(mainChatView.getState().conversationId).toBe("c-1");
    act(() => showConversation("c-far", "ws-2"));
    expect(mainChatView.getState()).toMatchObject({
      workspaceId: "ws-2",
      conversationId: "c-far",
    });
    expect(activeWindowId()).toBeNull();
    expect(shell.show).toHaveBeenCalled();
  });

  it("is never the main window's own choice", async () => {
    queryClient.setQueryData(queryKeys.joinedChannels("ws-1"), {
      items: ["c-1", "c-2"].map(conversation),
      pageInfo: { hasNext: false, hasPrev: false },
    });
    renderApp();
    await openWindow("ws-1", "c-1");
    act(() => useShellStore.getState().setSelectedConversationId(null));
    await waitFor(() => expect(mainChatView.getState().conversationId).toBe("c-2"));
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("is not the main window's own choice either while its window is about to open again", async () => {
    queryClient.setQueryData(queryKeys.joinedChannels("ws-1"), {
      items: ["c-1", "c-2"].map(conversation),
      pageInfo: { hasNext: false, hasPrev: false },
    });
    const chat = { workspaceId: "ws-1", conversationId: "c-1", width: 480, height: 640 };
    useChatWindowsStore.setState({ chats: [chat], waiting: [chat] });
    renderApp();
    act(() => useShellStore.getState().setSelectedConversationId(null));
    await waitFor(() => expect(mainChatView.getState().conversationId).toBe("c-2"));
    act(() => {
      useChatWindowsStore.setState({ waiting: [] });
      useShellStore.getState().setSelectedConversationId(null);
    });
    await waitFor(() => expect(mainChatView.getState().conversationId).toBe("c-1"));
  });
});

describe("what is seen in it", () => {
  const unread = () => useUnreadStore.getState().counts["c-2"] ?? 0;

  it("counts only in the window that has focus", async () => {
    renderApp();
    const { win } = await openWindow("ws-1", "c-2");
    goToWindow(win);
    expect(isConversationShown("c-2")).toBe(true);
    expect(isWatching("c-2")).toBe(true);
    expect(isWatching("c-1")).toBe(false);

    goToWindow(window);
    expect(isConversationShown("c-2")).toBe(false);
    expect(isWatching("c-2")).toBe(false);
    expect(isWatching("c-1")).toBe(true);

    // The main window says where the chat is, which shows nobody its messages.
    act(() => useShellStore.getState().setSelectedConversationId("c-2"));
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    expect(isConversationShown("c-2")).toBe(false);
    expect(isWatching("c-2")).toBe(false);
  });

  it("is read on closing the window, and not on leaving the note", async () => {
    renderApp();
    const { id, win } = await openWindow("ws-1", "c-2");
    goToWindow(window);
    act(() => win.dispatchEvent(new Event("blur")));
    act(() => useShellStore.getState().setSelectedConversationId("c-2"));
    act(() => useUnreadStore.setState({ counts: { "c-2": 2 } }));
    act(() => useShellStore.getState().setSelectedConversationId("c-1"));
    expect(unread()).toBe(2);
    act(() => requestClose(id));
    expect(unread()).toBe(0);
  });
});

describe("losing the chat", () => {
  it("closes its window on being removed, and the main window says why", async () => {
    renderApp();
    await openWindow("ws-2", "c-far");
    act(() => handleMemberRemovedFromConversation(queryClient, "ws-2", "c-far", "me"));
    expect(useSmallWindowsStore.getState().windows).toHaveLength(0);
    expect(await screen.findByText(/no longer a member of #?chat c-far/u)).toBeInTheDocument();
  });

  it.each([
    ["leaving the conversation", () => closeLeftConversation("c-far")],
    ["declining an invitation", () => leaveInvitation(queryClient, "ws-2", "c-far")],
    ["leaving the workspace", () => leaveWorkspace(queryClient, "ws-2")],
  ])("closes its window on %s", async (_what, lose) => {
    renderApp();
    await openWindow("ws-2", "c-far");
    act(lose);
    expect(useSmallWindowsStore.getState().windows).toHaveLength(0);
    expect(mainChatView.getState().conversationId).toBe("c-1");
  });

  it("closes its window once the server no longer has it", async () => {
    renderApp();
    await openWindow("ws-2", "c-far");
    serve({
      "query Conversation(": () => {
        throw graphqlError("NOT_FOUND", "conversation not found");
      },
    });
    act(
      () =>
        void queryClient.invalidateQueries({ queryKey: queryKeys.conversation("ws-2", "c-far") }),
    );
    // The query is tried once more before it fails.
    await waitFor(() => expect(useSmallWindowsStore.getState().windows).toHaveLength(0), {
      timeout: 5000,
    });
    expect(await screen.findByText(/chat c-far is no longer there/u)).toBeInTheDocument();
  }, 10_000);

  it("stays open once the channel is archived", async () => {
    renderApp();
    const chat = await openWindow("ws-2", "c-far");
    act(() =>
      queryClient.setQueryData(queryKeys.conversation("ws-2", "c-far"), {
        ...conversation("c-far"),
        isArchived: true,
        archivedAt: "2026-10-10T10:00:00Z",
      }),
    );
    expect(onlySmallWindow().id).toBe(chat.id);
    expect(chat.row("c-far-m3")).not.toBeNull();
  });

  it("goes on in the same window when another chat continues it", async () => {
    renderApp();
    const { id } = await openWindow("ws-1", "c-2");
    act(() => showInChatWindow(id, "ws-2", "c-far"));
    await waitFor(() =>
      expect(small().ui.getByRole("heading", { name: "chat c-far" })).toBeTruthy(),
    );
    expect(small().id).toBe(id);
  });

  it("goes to the chat it continues there, and in the main window only when that names it", async () => {
    useRelayStore.setState({
      info: { serverId: "relay", roles: [], directSpaceId: "ws-1" } as never,
    });
    const earlier = { hostServerId: "relay", conversationId: "c-3" };
    queryClient.setQueryData(["conversationPredecessor", "ws-1", "c-2"], {
      id: "c-2",
      predecessor: earlier,
    });
    queryClient.setQueryData(["conversationPredecessor", "ws-1", "c-3"], { id: "c-3" });
    renderApp();
    const { id, ui } = await openWindow("ws-1", "c-2");
    fireEvent.click(await ui.findByRole("button", { name: "Show earlier messages" }));
    expect(onlySmallWindow()).toMatchObject({ id, content: { conversationId: "c-3" } });
    expect(mainChatView.getState().conversationId).toBe("c-1");

    act(() => useShellStore.getState().setSelectedConversationId("c-3"));
    fireEvent.click(await ui.findByRole("button", { name: "Open it" }));
    expect(onlySmallWindow()).toMatchObject({ id, content: { conversationId: "c-2" } });
    expect(mainChatView.getState().conversationId).toBe("c-2");
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    act(() => useRelayStore.getState().reset());
  });
});
