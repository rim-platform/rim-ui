/** Two chats at once: one in the main window, one in a small window. */

import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

import type { MessageItem } from "../../core/types/messages";
import { queryClient } from "../../core/query/queryClient";
import { useShellStore } from "../../shell/state/useShellStore";
import { registerAppWindow, setActiveWindow } from "../../shared/utils/appWindows";
import { InOtherWindow } from "../../test/InOtherWindow";
import { otherWindow, removeOtherWindows } from "../../test/otherWindow";
import { useAuthStore } from "../auth/state/useAuthStore";
import { backendCommand, clearServedCommands, serveHostCommands } from "../../test/clickCommands";
import { dispatchCommand } from "../commands/runtime/commandDispatcher";
import { currentCommandContext } from "../commands/runtime/commandContext";
import {
  baseReadHandlers,
  callsTo,
  makeConversation,
  routeRequests,
} from "../conversations/__fixtures__/conversations";
import { useDraftStore } from "../messages/state/useDraftStore";
import { useReplyTargetStore } from "../messages/state/useReplyTargetStore";
import { useSelectedMessageStore } from "../messages/state/useSelectedMessageStore";
import { useWorkspaceStore } from "../workspaces/state/useWorkspaceStore";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
vi.mock("../plugins/api/usePluginCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../plugins/api/usePluginCommands")>()),
  usePluginCommands: () => [],
  usePluginContextMenuCommands: () => [],
}));

import { MessageTimeline } from "../messages/components/MessageTimeline";
import { ThreadPanel } from "../threads/components/ThreadPanel";
import { addChatView, createChatView, type ChatView } from "./chatView";
import { mainChatView } from "./mainChatView";
import { ChatViewContext, useChatView } from "./useChatView";

function message(conversationId: string, n: number): MessageItem {
  return {
    id: `${conversationId}-m${n}`,
    serverId: "ws-1",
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

function serve() {
  routeRequests(requestMock, {
    "query Conversation(": ({ conversationId }) => ({
      conversation: makeConversation({ id: String(conversationId) }),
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

/** A chat as a window draws it: its messages, and the thread open beside them. */
function Chat() {
  const threadOpen = useChatView((s) => s.isThreadOpen);
  return (
    <>
      <MessageTimeline />
      {threadOpen && <ThreadPanel />}
    </>
  );
}

function Providers({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

/** What a test does in one of the two windows. */
function side(view: ChatView, conversationId: string) {
  const { body } = view.document;
  const list = () => body.querySelector<HTMLElement>("[data-message-list]")!;
  return {
    view,
    conversationId,
    list,
    row: (n: number) =>
      body.querySelector<HTMLElement>(`[data-message-id="${conversationId}-m${n}"]`)!,
    selected: () => list().getAttribute("aria-activedescendant"),
    composer: () => body.querySelector<HTMLTextAreaElement>("[data-composer-input]")!,
    thread: () => body.querySelector<HTMLElement>("[data-panel='threadPane']"),
    editor: () => list().querySelector<HTMLTextAreaElement>(`textarea`),
  };
}

type Side = ReturnType<typeof side>;

let main: Side;
let small: Side;
let cleanups: (() => void)[];

/** Everything about a chat one of its neighbours could change. */
function snapshot({ view, conversationId, composer, selected, editor, thread }: Side) {
  return {
    state: view.getState(),
    selection: useSelectedMessageStore.getState().selections[conversationId],
    reply: useReplyTargetStore.getState().targets[conversationId],
    text: composer().value,
    active: selected(),
    editing: editor() !== null,
    threadOpen: thread() !== null,
  };
}

/** Does `act` in one chat and checks that nothing changed in the other. */
async function leavesAlone(other: Side, what: () => void | Promise<void>) {
  const before = snapshot(other);
  await what();
  expect(snapshot(other)).toEqual(before);
}

/** Each chat with the one beside it, for what must work from either. */
const EACH = [
  ["main window", () => [main, small] as const],
  ["small window", () => [small, main] as const],
] as const;

beforeEach(async () => {
  requestMock.mockReset();
  serve();
  useAuthStore.setState({ session: { userId: "me" } });
  useWorkspaceStore.setState({ workspaceId: "ws-1" });
  useShellStore.getState().reset();
  useShellStore.getState().setSelectedConversationId("c-main");
  serveHostCommands("ws-1", []);

  const win = otherWindow();
  layOut(window);
  layOut(win);
  const view = createChatView({
    workspaceId: "ws-1",
    conversationId: "c-small",
    windowId: "small-1",
    win,
  });
  cleanups = [registerAppWindow("small-1", win), addChatView(view)];
  render(
    <Providers>
      <Chat />
      <InOtherWindow win={win} id="small-1">
        <ChatViewContext value={view}>
          <Chat />
        </ChatViewContext>
      </InOtherWindow>
    </Providers>,
  );
  main = side(mainChatView, "c-main");
  small = side(view, "c-small");
  await waitFor(() => {
    expect(main.row(3)).toBeInTheDocument();
    expect(small.row(3)).toBeTruthy();
  });
});

afterEach(() => {
  act(() => {
    for (const cleanup of cleanups) cleanup();
    setActiveWindow(null);
  });
  vi.restoreAllMocks();
});

afterEach(() => {
  removeOtherWindows();
  queryClient.clear();
  clearServedCommands();
  useDraftStore.setState({ drafts: {} });
  useReplyTargetStore.setState({ targets: {} });
  useSelectedMessageStore.setState({ selections: {}, actions: {} });
  useShellStore.getState().reset();
  useWorkspaceStore.setState({ workspaceId: null });
  useAuthStore.setState({ session: null });
});

describe("two chats side by side", () => {
  it("each shows its own conversation", () => {
    expect(within(main.list()).getByText("c-main message 1")).toBeInTheDocument();
    expect(within(main.list()).queryByText("c-small message 1")).toBeNull();
    expect(within(small.list()).getByText("c-small message 1")).toBeTruthy();
    expect(within(small.list()).queryByText("c-main message 1")).toBeNull();
  });

  it.each(EACH)("a send in the %s goes to its conversation", async (_name, sides) => {
    const [here, other] = sides();
    await leavesAlone(other, async () => {
      fireEvent.change(here.composer(), { target: { value: "hello" } });
      fireEvent.submit(here.composer().closest("form")!);
      await waitFor(() => expect(callsTo(requestMock, "mutation SendMessage")).toHaveLength(1));
      await waitFor(() => expect(here.composer().value).toBe(""));
    });
    expect(callsTo(requestMock, "mutation SendMessage")[0]).toMatchObject({
      input: { serverId: "ws-1", conversationId: here.conversationId, text: "hello" },
    });
  });

  it("a send in the small window works while the main window goes to another chat", async () => {
    fireEvent.change(small.composer(), { target: { value: "still here" } });
    act(() => {
      useWorkspaceStore.setState({ workspaceId: "ws-2" });
      useShellStore.getState().setSelectedConversationId("c-elsewhere");
    });
    fireEvent.submit(small.composer().closest("form")!);
    await waitFor(() => expect(callsTo(requestMock, "mutation SendMessage")).toHaveLength(1));
    expect(callsTo(requestMock, "mutation SendMessage")[0]).toMatchObject({
      input: { serverId: "ws-1", conversationId: "c-small", text: "still here" },
    });
  });

  it.each(EACH)("keys select and act in the %s only", async (_name, sides) => {
    const [here, other] = sides();
    await leavesAlone(other, () => {
      act(() => here.list().focus());
      expect(here.selected()).toBe(`message-${here.conversationId}-m3`);
      fireEvent.keyDown(here.list(), { key: "k" });
      expect(here.selected()).toBe(`message-${here.conversationId}-m2`);
      fireEvent.keyDown(here.list(), { key: "r" });
      expect(useReplyTargetStore.getState().targets[here.conversationId]?.messageId).toBe(
        `${here.conversationId}-m2`,
      );
      expect(here.view.document.activeElement).toBe(here.composer());
    });
  });

  it.each(EACH)("a message is edited in the %s only", async (_name, sides) => {
    const [here, other] = sides();
    await leavesAlone(other, async () => {
      act(() => here.list().focus());
      fireEvent.keyDown(here.list(), { key: "e" });
      const editor = here.editor()!;
      expect(editor.value).toBe(`${here.conversationId} message 3`);
      fireEvent.change(editor, { target: { value: "changed" } });
      fireEvent.keyDown(editor, { key: "Enter" });
      await waitFor(() => expect(callsTo(requestMock, "mutation EditMessage")).toHaveLength(1));
      await waitFor(() => expect(here.editor()).toBeNull());
    });
    expect(callsTo(requestMock, "mutation EditMessage")[0]).toMatchObject({
      input: { messageId: `${here.conversationId}-m3`, text: "changed" },
    });
  });

  it.each(EACH)("a thread opens and closes in the %s only", async (_name, sides) => {
    const [here, other] = sides();
    await leavesAlone(other, () => {
      act(() => here.list().focus());
      fireEvent.keyDown(here.list(), { key: "t" });
      expect(here.thread()).not.toBeNull();
      expect(here.view.getState().selectedRootMessageId).toBe(`${here.conversationId}-m3`);
      act(() => here.view.closeThread());
      expect(here.thread()).toBeNull();
    });
  });

  it.each(EACH)("a message is highlighted in the %s only", async (_name, sides) => {
    const [here, other] = sides();
    const look = here.row(1).outerHTML;
    await leavesAlone(other, () => {
      act(() => here.view.setHighlightedMessageId(`${here.conversationId}-m1`));
      expect(here.row(1).outerHTML).not.toBe(look);
    });
  });

  it.each(EACH)("Escape goes between the list and the box of the %s", async (_name, sides) => {
    const [here, other] = sides();
    act(() => other.list().focus());
    await leavesAlone(other, () => {
      act(() => here.composer().focus());
      fireEvent.keyDown(here.composer(), { key: "Escape" });
      expect(here.view.document.activeElement).toBe(here.list());
      expect(here.view.getState().navigationMode).toBe(true);
      fireEvent.keyDown(here.list(), { key: "Escape" });
      expect(here.view.document.activeElement).toBe(here.composer());
      expect(here.view.getState().navigationMode).toBe(false);
      expect(here.selected()).toBeNull();
    });
  });
});

describe("commands beside another chat", () => {
  const run = (id: string, commandContext: ReturnType<typeof currentCommandContext>) =>
    act(() =>
      dispatchCommand(backendCommand(id), vi.fn(), {
        commandContext: { ...commandContext },
      }),
    );

  it("act on the message selected where they were started", async () => {
    act(() => {
      main.list().focus();
      small.list().focus();
      setActiveWindow("small-1");
    });
    const context = currentCommandContext();
    expect(context).toMatchObject({
      conversationId: "c-small",
      selectedMessageId: "c-small-m3",
    });
    // The person is back in the main window before the command runs.
    act(() => setActiveWindow(null));
    await leavesAlone(main, async () => {
      await run("chat.open_thread", context);
    });
    expect(small.thread()).not.toBeNull();
  });

  it.each(EACH)("close the panel in front in the %s", async (_name, sides) => {
    const [here, other] = sides();
    act(() => {
      main.view.openThreadForMessage("c-main-m1");
      small.view.openThreadForMessage("c-small-m1");
    });
    await leavesAlone(other, async () => {
      await run("workspace.close_panel", {
        workspaceId: "ws-1",
        conversationId: here.conversationId,
      });
    });
    expect(here.view.getState().isThreadOpen).toBe(false);
  });

  it.each(EACH)("show panels and the search in the %s", async (_name, sides) => {
    const [here, other] = sides();
    const context = { workspaceId: "ws-1", conversationId: here.conversationId };
    await leavesAlone(other, async () => {
      await run("workspace.toggle_pinned_messages", context);
      await run("workspace.search_in_channel", context);
    });
    expect(here.view.getState()).toMatchObject({
      pinnedPanelOpen: true,
      searchOpen: true,
      searchScope: { kind: "conversation", conversationId: here.conversationId },
    });
    act(() => here.view.closeSearch());
  });
});
