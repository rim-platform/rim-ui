import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, createEvent, fireEvent, screen, within } from "@testing-library/react";

import { focusManager } from "@tanstack/react-query";
import { renderWithProviders as render } from "../../../test/utils";
import { ownRemoteMember, REMOTE_USER_ID, startWithRemoteSpaces } from "../../../test/remoteSpace";
import { useShellStore } from "../../../shell/state/useShellStore";
import { useConversationDialogStore } from "../../conversations/state/useConversationDialogStore";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { useUnreadStore } from "../../conversations/state/useUnreadStore";
import { useKeybindProfileStore } from "../../commands/state/useKeybindProfileStore";
import { useMessageDisplaySettingsStore } from "../state/useMessageDisplaySettingsStore";
import type { MessageItem as MessageItemData, MessagesPage } from "../../../core/types/messages";

// --- Controlled data sources ---------------------------------------------

interface TimelineData {
  pages: MessagesPage[];
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
}

const dataState: { current: TimelineData } = {
  current: { pages: [], hasNextPage: false, isFetchingNextPage: false },
};
const fetchNextPage = vi.fn();
const sendMutateAsync = vi.hoisted(() => vi.fn());

vi.mock("../api/useMessages", () => ({
  useSendMessageMutation: () => ({ mutateAsync: sendMutateAsync }),
  useConversationMessages: () => ({
    data: { pages: dataState.current.pages, pageParams: [] },
    isPending: false,
    isError: false,
    hasNextPage: dataState.current.hasNextPage,
    isFetchingNextPage: dataState.current.isFetchingNextPage,
    fetchNextPage,
  }),
}));

const editMutateAsync = vi.fn();
const editMutation = { mutateAsync: editMutateAsync, isError: false };
vi.mock("../api/useEditMessage", () => ({
  useEditMessageMutation: () => editMutation,
}));

const runReaction = vi.hoisted(() => vi.fn());
vi.mock("../api/messageCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/messageCommands")>()),
  runReactionCommand: runReaction,
}));

const deleteMessage = vi.fn();
vi.mock("../hooks/useDeleteMessage", () => ({
  useDeleteMessage: () => deleteMessage,
}));

const memberLookup = {
  map: new Map<string, { displayName: string; isCurrentUser: boolean }>(),
  resolve: (userId: string) => ({ displayName: userId, isCurrentUser: userId === "me" }),
};
vi.mock("../../workspaces/hooks/useMemberLookup", () => ({
  useMemberLookup: () => memberLookup,
}));

vi.mock("../../lenses/api/useLenses", () => ({
  useLenses: () => ({ data: [] }),
  useApplyLens: () => ({ data: undefined, isPending: false, isError: false }),
}));

const markAsRead = { mutate: vi.fn() };
vi.mock("../../conversations/api/useMarkAsRead", () => ({
  useMarkAsRead: () => markAsRead,
}));

// Requests stay pending unless a test routes them.
const requestMock = vi.hoisted(() => vi.fn((..._args: unknown[]) => new Promise(() => {})));
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));

// jsdom lays nothing out: whether something covers the list is set here.
const cover = vi.hoisted(() => ({ on: false }));
vi.mock("../../../shared/utils/onScreen", () => ({
  isUncovered: (element: HTMLElement | null) => element !== null && !cover.on,
}));

// A placeholder composer, or the real one when `real` is set.
const composer = vi.hoisted(() => ({ real: false }));
vi.mock("./Composer", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./Composer")>();
  return {
    ...actual,
    Composer: (props: Parameters<typeof actual.Composer>[0]) =>
      composer.real ? <actual.Composer {...props} /> : <div data-testid="composer" />,
  };
});
const incoming = vi.hoisted(() => ({
  requests: [] as { id: string; conversationId: string }[] | undefined,
}));
vi.mock("../../relay/api/useDmRequests", () => ({
  usePendingDmRequests: () => ({ data: incoming.requests }),
}));
vi.mock("../../relay/components/DmRequestBar", () => ({
  DmRequestBar: ({ request }: { request: { id: string } }) => (
    <div data-testid="request-bar">{request.id}</div>
  ),
}));
// The message menu: one placeholder item per message, or the real menu when `real` is set.
const messageMenu = vi.hoisted(() => ({ real: false }));
vi.mock("../hooks/useMessageContextMenu", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../hooks/useMessageContextMenu")>();
  return {
    ...actual,
    useMessageContextMenu: (options: Parameters<typeof actual.useMessageContextMenu>[0]) => {
      const real = actual.useMessageContextMenu(options);
      if (messageMenu.real) return real;
      return {
        getItems: ({ messageId }: { messageId: string }) => [
          { id: "actions", label: `Actions for ${messageId}`, onSelect: () => {} },
        ],
        dialog: null,
      };
    },
  };
});
vi.mock("../../workspaces/api/useMyServerRole", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../workspaces/api/useMyServerRole")>()),
  useCanModerate: () => true,
  useIsOwner: () => viewerRole.owner,
}));
const viewerRole = vi.hoisted(() => ({ owner: false }));
const allRights = { message: true, thread: true, reaction: true, pin: true };
const posting = vi.hoisted(() => ({
  rights: { message: true, thread: true, reaction: true, pin: true },
}));
vi.mock("../../conversations/api/useChannelPosting", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../conversations/api/useChannelPosting")>()),
  usePostingRights: () => posting.rights,
}));
vi.mock("../../plugins/api/usePluginCommands", () => ({
  usePluginCommands: () => [],
  usePluginContextMenuCommands: () => [],
}));
vi.mock("./TypingIndicator", () => ({ TypingIndicator: () => null }));

// The open conversation and whether its other member has the viewer's DM as a pending request.
const dmRequest = vi.hoisted(() => ({ pending: false, conversation: undefined as unknown }));
vi.mock("../../conversations/api/useDmRequestPending", () => ({
  useDmRequestPending: () => dmRequest.pending,
}));
vi.mock("../../conversations/api/useConversation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../conversations/api/useConversation")>()),
  useConversation: () => ({ data: dmRequest.conversation }),
}));

// A channel's removals, as the removals query answers them.
const removalsState = vi.hoisted(() => ({ removals: [] as unknown[] }));
vi.mock("../../conversations/api/useMemberRemovals", () => ({
  useMemberRemovals: () => ({ data: removalsState.removals }),
}));

// --- Render-counting MessageItem spy --------------------------------------
// Wraps a counting component in the real memo comparator so a count only
// increments when the real MessageItem would have re-rendered.

const renderCounts = new Map<string, number>();
const seenHandlers: unknown[] = [];
// Rows render the real MessageItem when `real` is set.
const messageItem = vi.hoisted(() => ({ real: false }));

vi.mock("./MessageItem", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./MessageItem")>();
  const { areMessageItemPropsEqual } = await import("./message-item/areMessageItemPropsEqual");
  const React = await import("react");
  type Props = React.ComponentProps<typeof actual.MessageItem>;
  function CountingMessageItem(props: Props) {
    const id = props.view.message.id;
    renderCounts.set(id, (renderCounts.get(id) ?? 0) + 1);
    seenHandlers.push(props.handlers);
    if (messageItem.real) return <actual.MessageItem {...props} />;
    return (
      <div
        data-message-id={id}
        id={`message-${id}`}
        role="option"
        aria-selected={props.view.isSelected ?? false}
        data-editing={props.view.isEditing ? "true" : undefined}
        data-highlighted={props.view.isHighlighted ? "true" : undefined}
      >
        {props.view.message.text}
      </div>
    );
  }
  return {
    ...actual,
    MessageItem: React.memo(CountingMessageItem, areMessageItemPropsEqual),
  };
});

import { ConversationTypeEnum } from "../../../core/graphql/generated/schema-types";
import { queryKeys } from "../../../core/query/keys";
import { queryClient } from "../../../core/query/queryClient";
import { fakeServerInfo } from "../../../test/serverInfo";
import {
  callsTo,
  makeConversation,
  routeRequests,
} from "../../conversations/__fixtures__/conversations";
import { READ_RECEIPTS } from "../../updater/api/serverCapabilities";
import { RECEIPT_DELAY_MS } from "../../read-receipts/hooks/useSendReadReceipt";
import { MessageTimeline } from "./MessageTimeline";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { useReplyTargetStore } from "../state/useReplyTargetStore";
import { useMessageFoldStore } from "../state/useMessageFoldStore";
import { MARK_SEEN_DELAY_MS } from "./timeline/useMarkSeen";

// --- Layout harness -------------------------------------------------------
// jsdom does no layout, and the timeline is virtualized: with a zero-height
// viewport nothing renders. Give the scroll container a fixed viewport and
// every measured row a fixed height, and make scrolling behave like a browser:
// scrollTop clamps and fires "scroll" asynchronously, and a ResizeObserver
// reports each observed row's size in the next frame.

const VIEWPORT = 300;
const ROW = 50;
const PADDING = 12;

const patched = ["offsetHeight", "offsetWidth", "clientHeight", "scrollHeight", "scrollTop"];
const originalDescriptors = new Map<string, PropertyDescriptor | undefined>();
const scrollTops = new WeakMap<HTMLElement, number>();

/**
 * When set, a smooth `scrollTo` moves the offset `step` pixels a frame, as a browser animates
 * it; a direct offset write cancels the animation. Off, every scroll lands at once.
 */
const smoothScroll = { animate: false, step: 20 };
const smoothTargets = new WeakMap<HTMLElement, number>();

/** Set `el`'s offset, clamped to its content, and fire "scroll" when it moved. */
function writeScrollTop(el: HTMLElement, value: number) {
  const max = Math.max(0, el.scrollHeight - el.clientHeight);
  const next = Math.min(Math.max(0, value), max);
  if (next === el.scrollTop) return;
  scrollTops.set(el, next);
  queueMicrotask(() => el.dispatchEvent(new Event("scroll")));
}

/** One frame of the smooth scroll toward `el`'s target. */
function stepSmoothScroll(el: HTMLElement) {
  const target = smoothTargets.get(el);
  if (target === undefined) return;
  const max = Math.max(0, el.scrollHeight - el.clientHeight);
  const goal = Math.min(Math.max(0, target), max);
  const distance = goal - el.scrollTop;
  if (Math.abs(distance) <= smoothScroll.step) smoothTargets.delete(el);
  writeScrollTop(
    el,
    el.scrollTop + Math.sign(distance) * Math.min(Math.abs(distance), smoothScroll.step),
  );
  if (smoothTargets.has(el)) requestAnimationFrame(() => stepSmoothScroll(el));
}

function contentHeight(el: HTMLElement): number {
  const list = el.querySelector<HTMLElement>("[data-virtual-list]");
  return list ? parseFloat(list.style.height) || 0 : 0;
}

function isList(el: HTMLElement): boolean {
  return el.hasAttribute("data-message-list");
}

/** Heights of rows that grew after their first measurement, by message id. */
const rowHeights = new Map<string, number>();
/** Full heights of messages' foldable text blocks, by message id; 0 when absent. */
const textHeights = new Map<string, number>();

/** Whether `el` is the text block a FoldableText measures. */
function isFoldableTextBlock(el: HTMLElement): boolean {
  return el.parentElement?.parentElement?.hasAttribute("data-foldable-text") ?? false;
}

/** The live observers, with the rows each one watches. */
const observers = new Set<{
  observer: SyncResizeObserver;
  callback: ResizeObserverCallback;
  targets: Set<Element>;
}>();

function messageIdOf(row: HTMLElement): string | null {
  return row.querySelector("[data-message-id]")?.getAttribute("data-message-id") ?? null;
}

class SyncResizeObserver {
  private readonly targets = new Set<Element>();
  constructor(private readonly callback: ResizeObserverCallback) {
    observers.add({ observer: this, callback, targets: this.targets });
  }
  observe(target: Element) {
    this.targets.add(target);
    // Browsers deliver resize observations after layout, i.e. after the
    // frame's scroll events; a frame callback keeps that order.
    requestAnimationFrame(() => {
      if (!target.isConnected) return;
      const size = (target as HTMLElement).offsetHeight;
      const entry = {
        target,
        borderBoxSize: [{ blockSize: size, inlineSize: 800 }],
      } as unknown as ResizeObserverEntry;
      this.callback([entry], this as unknown as ResizeObserver);
    });
  }
  unobserve(target: Element) {
    this.targets.delete(target);
  }
  disconnect() {
    this.targets.clear();
  }
}

/** Give the row holding message `id` a new height and report it, as a browser's observer would. */
function growRow(id: string, height: number) {
  rowHeights.set(id, height);
  act(() => {
    for (const { observer, callback, targets } of observers) {
      for (const target of targets) {
        if (!target.isConnected || messageIdOf(target as HTMLElement) !== id) continue;
        const entry = {
          target,
          borderBoxSize: [{ blockSize: height, inlineSize: 800 }],
        } as unknown as ResizeObserverEntry;
        callback([entry], observer as unknown as ResizeObserver);
      }
    }
  });
}

function installLayout() {
  for (const prop of patched) {
    originalDescriptors.set(prop, Object.getOwnPropertyDescriptor(HTMLElement.prototype, prop));
  }
  Object.defineProperties(HTMLElement.prototype, {
    offsetHeight: {
      configurable: true,
      get(this: HTMLElement) {
        if (isList(this)) return VIEWPORT;
        if (this.hasAttribute("data-index")) return rowHeights.get(messageIdOf(this) ?? "") ?? ROW;
        if (isFoldableTextBlock(this)) {
          const id = this.closest("[data-message-id]")?.getAttribute("data-message-id") ?? "";
          return textHeights.get(id) ?? 0;
        }
        return 0;
      },
    },
    offsetWidth: {
      configurable: true,
      get(this: HTMLElement) {
        return isList(this) ? 800 : 0;
      },
    },
    clientHeight: {
      configurable: true,
      get(this: HTMLElement) {
        return isList(this) ? VIEWPORT : 0;
      },
    },
    scrollHeight: {
      configurable: true,
      get(this: HTMLElement) {
        return isList(this) ? Math.max(VIEWPORT, contentHeight(this)) : 0;
      },
    },
    scrollTop: {
      configurable: true,
      get(this: HTMLElement) {
        // Shrinking content clamps the offset, as in a browser.
        const max = Math.max(0, this.scrollHeight - this.clientHeight);
        return Math.min(scrollTops.get(this) ?? 0, max);
      },
      set(this: HTMLElement, value: number) {
        smoothTargets.delete(this);
        writeScrollTop(this, value);
      },
    },
  });
  HTMLElement.prototype.scrollTo = function scrollTo(
    this: HTMLElement,
    arg?: ScrollToOptions | number,
  ) {
    if (typeof arg !== "object" || arg.top === undefined) return;
    if (arg.behavior === "smooth" && smoothScroll.animate) {
      const animating = smoothTargets.has(this);
      smoothTargets.set(this, arg.top);
      if (!animating) requestAnimationFrame(() => stepSmoothScroll(this));
      return;
    }
    this.scrollTop = arg.top;
  } as typeof HTMLElement.prototype.scrollTo;
  vi.stubGlobal("ResizeObserver", SyncResizeObserver);
}

function uninstallLayout() {
  for (const prop of patched) {
    const descriptor = originalDescriptors.get(prop);
    if (descriptor) Object.defineProperty(HTMLElement.prototype, prop, descriptor);
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[prop];
  }
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollTo;
  vi.unstubAllGlobals();
}

/** Let queued scroll events and the virtualizer's re-render settle. */
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    });
  }
}

/** Let `count` animation frames run. */
async function frames(count: number) {
  for (let i = 0; i < count; i++) {
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    });
  }
}

function messageList(): HTMLElement {
  return screen.getByRole("listbox", { name: "Messages" });
}

function maxScrollTop(): number {
  const list = messageList();
  return list.scrollHeight - list.clientHeight;
}

/** Distance from the top of the viewport to the row holding `id`, or null if unmounted. */
function rowViewportOffset(id: string): number | null {
  const row = document
    .querySelector(`[data-message-id="${id}"]`)
    ?.closest<HTMLElement>("[data-index]");
  if (!row) return null;
  const match = /translateY\((-?[\d.]+)px\)/.exec(row.style.transform);
  return match ? parseFloat(match[1]) - messageList().scrollTop : null;
}

// --- Fixtures -------------------------------------------------------------

function makeMessage(index: number, overrides: Partial<MessageItemData> = {}): MessageItemData {
  const id = `m-${String(index).padStart(3, "0")}`;
  return {
    id,
    serverId: "ws-1",
    conversationId: "conv-1",
    threadId: null,
    rootThreadId: null,
    authorId: index % 2 === 0 ? "alice" : "bob",
    author: {
      id: index % 2 === 0 ? "alice" : "bob",
      username: index % 2 === 0 ? "alice" : "bob",
      displayName: null,
      avatarUrl: null,
    },
    text: `message ${index}`,
    hasAttachments: false,
    parentMessageId: null,
    isPinned: false,
    mentionedUserIds: [],
    forwardedFromMessageId: null,
    forwardedFrom: null,
    isDeleted: false,
    // 10 minutes apart so no two messages are grouped.
    sentAt: new Date(Date.UTC(2026, 0, 1, 0, index * 10)).toISOString(),
    reactions: [],
    attachments: [],
    linkPreviews: [],
    ...overrides,
  };
}

function page(items: MessageItemData[]): MessagesPage {
  return {
    items,
    next: null,
    prev: null,
    pageInfo: { hasNext: false, hasPrev: false },
  };
}

function setMessages(items: MessageItemData[]) {
  dataState.current = { ...dataState.current, pages: [page(items)] };
}

function range(from: number, to: number): MessageItemData[] {
  return Array.from({ length: to - from }, (_, i) => makeMessage(from + i));
}

function resetCounts() {
  renderCounts.clear();
  seenHandlers.length = 0;
}

beforeEach(() => {
  installLayout();
  resetCounts();
  dataState.current = { pages: [], hasNextPage: false, isFetchingNextPage: false };
  useWorkspaceStore.setState({ workspaceId: "ws-1" });
  useAuthStore.setState({ session: { userId: "me" } });
  useUnreadStore.setState({ counts: {}, markers: {}, countSources: { "ws-1": "plain" } });
  useShellStore.setState({
    selectedConversationId: "conv-1",
    editingMessageId: null,
    highlightedMessageId: null,
    navigationMode: false,
    displayDensity: "comfortable",
  });
});

afterEach(() => {
  cleanup();
  uninstallLayout();
  rowHeights.clear();
  textHeights.clear();
  observers.clear();
  smoothScroll.animate = false;
  vi.clearAllMocks();
  messageMenu.real = false;
  composer.real = false;
  messageItem.real = false;
  posting.rights = allRights;
  useReplyTargetStore.setState({ targets: {} });
  dmRequest.pending = false;
  dmRequest.conversation = undefined;
  removalsState.removals = [];
  requestMock.mockImplementation(() => new Promise(() => {}));
  useRelayStore.getState().reset();
  useAuthStore.setState({ session: null });
});

describe("MessageTimeline handler stability", () => {
  it("does not re-render any message when an unrelated store slice changes", () => {
    setMessages([0, 1, 2, 3, 4].map((i) => makeMessage(i)));
    render(<MessageTimeline />);
    expect(renderCounts.get("m-000")).toBe(1);
    resetCounts();

    // A shell-store change that re-renders the timeline (the edit target)
    // but touches only one row.
    act(() => useShellStore.setState({ editingMessageId: "m-002" }));

    expect(renderCounts.get("m-002")).toBe(1);
    for (const id of ["m-000", "m-001", "m-003", "m-004"]) {
      expect(renderCounts.get(id) ?? 0).toBe(0);
    }
  });

  it("re-renders only the previous and next selected rows on j/k navigation", () => {
    setMessages([0, 1, 2, 3, 4].map((i) => makeMessage(i)));
    render(<MessageTimeline />);
    const list = screen.getByRole("listbox", { name: "Messages" });

    // Entering navigation mode auto-selects the newest message.
    act(() => useShellStore.setState({ navigationMode: true }));
    expect(screen.getByText("message 4").getAttribute("aria-selected")).toBe("true");
    resetCounts();

    fireEvent.keyDown(list, { key: "k" });

    expect(screen.getByText("message 3").getAttribute("aria-selected")).toBe("true");
    expect(renderCounts.get("m-004")).toBe(1);
    expect(renderCounts.get("m-003")).toBe(1);
    for (const id of ["m-000", "m-001", "m-002"]) {
      expect(renderCounts.get(id) ?? 0).toBe(0);
    }
  });

  it("passes the same handler references across parent re-renders", () => {
    setMessages([0, 1].map((i) => makeMessage(i)));
    const { rerender } = render(<MessageTimeline />);
    const first = seenHandlers[0];
    resetCounts();

    act(() => useShellStore.setState({ editingMessageId: "m-001" }));
    rerender(<MessageTimeline />);

    // m-001 re-rendered because it is now being edited; it must receive the
    // very same handlers object the first render handed out.
    expect(seenHandlers.length).toBeGreaterThan(0);
    for (const handlers of seenHandlers) expect(handlers).toBe(first);
  });

  it("keeps rows memoized when a new message is appended", () => {
    setMessages([0, 1, 2].map((i) => makeMessage(i)));
    const { rerender } = render(<MessageTimeline />);
    resetCounts();

    setMessages([0, 1, 2, 3].map((i) => makeMessage(i)));
    rerender(<MessageTimeline />);

    expect(renderCounts.get("m-003")).toBe(1);
    for (const id of ["m-000", "m-001", "m-002"]) {
      expect(renderCounts.get(id) ?? 0).toBe(0);
    }
  });
});

describe("MessageTimeline — reaction chips", () => {
  it("toggles a reaction with the reaction command on the chip's own message", () => {
    runReaction.mockReset();
    setMessages([0, 1].map((i) => makeMessage(i)));
    render(<MessageTimeline />);
    const handlers = seenHandlers[0] as { onToggleReaction: (id: string, emoji: string) => void };

    handlers.onToggleReaction("m-000", "👍");

    expect(runReaction).toHaveBeenCalledWith(
      { workspaceId: "ws-1", conversationId: "conv-1", selectedMessageId: "m-000" },
      "👍",
      "button",
    );
  });
});

describe("MessageTimeline virtualization", () => {
  it("mounts only the rows near the viewport", async () => {
    setMessages(range(0, 200));
    render(<MessageTimeline />);
    await settle();

    const mounted = document.querySelectorAll("[data-index]").length;
    expect(mounted).toBeGreaterThan(0);
    expect(mounted).toBeLessThan(40);
    // Lands on the newest message.
    expect(screen.getByText("message 199")).toBeInTheDocument();
    expect(screen.queryByText("message 0")).not.toBeInTheDocument();
    expect(messageList().scrollTop).toBe(maxScrollTop());
  });

  it("keeps the viewport anchored when an older page is prepended", async () => {
    setMessages(range(10, 30));
    const { rerender } = render(<MessageTimeline />);
    await settle();

    // Scroll to the very top, where the sentinel would request the next page.
    act(() => messageList().scrollTo({ top: 0 }));
    await settle();
    const before = rowViewportOffset("m-010");
    expect(before).toBe(PADDING);

    // Pages are in load order (newest first); the older page goes last.
    dataState.current = {
      ...dataState.current,
      pages: [page(range(10, 30)), page(range(0, 10))],
    };
    rerender(<MessageTimeline />);
    await settle();

    // The message that was first before the prepend is exactly where it was on
    // screen, because the scroll offset grew by the (still estimated) height of
    // the new rows.
    expect(rowViewportOffset("m-010")).toBe(before);
    expect(messageList().scrollTop).toBeGreaterThanOrEqual(10 * ROW);

    // Scrolling up mounts and measures the prepended rows; their real heights
    // differ from the estimate, and the correction must not move the anchor.
    const top = messageList().scrollTop;
    act(() => messageList().scrollTo({ top: top - 2 * ROW }));
    await settle();
    expect(screen.getByText("message 9")).toBeInTheDocument();
    expect(rowViewportOffset("m-010")).toBe(before! + 2 * ROW);
  });

  it("follows a new message when the user is at the bottom", async () => {
    setMessages(range(0, 20));
    const { rerender } = render(<MessageTimeline />);
    await settle();
    expect(messageList().scrollTop).toBe(maxScrollTop());
    const oldMax = maxScrollTop();

    setMessages(range(0, 21));
    rerender(<MessageTimeline />);
    await settle();

    expect(maxScrollTop()).toBeGreaterThan(oldMax);
    expect(messageList().scrollTop).toBe(maxScrollTop());
    expect(screen.getByText("message 20")).toBeInTheDocument();
  });

  it("does not move the viewport for a new message when scrolled up", async () => {
    setMessages(range(0, 20));
    const { rerender } = render(<MessageTimeline />);
    await settle();

    act(() => messageList().scrollTo({ top: 100 }));
    await settle();

    setMessages(range(0, 21));
    rerender(<MessageTimeline />);
    await settle();

    expect(messageList().scrollTop).toBe(100);
    expect(screen.queryByText("message 20")).not.toBeInTheDocument();
  });

  it("scrolls to the bottom for the user's own new message even when scrolled up", async () => {
    setMessages(range(0, 20));
    const { rerender } = render(<MessageTimeline />);
    await settle();

    act(() => messageList().scrollTo({ top: 100 }));
    await settle();

    const own = makeMessage(20, {
      authorId: "me",
      author: { id: "me", username: "me", displayName: null, avatarUrl: null },
    });
    setMessages([...range(0, 20), own]);
    rerender(<MessageTimeline />);
    await settle();

    expect(messageList().scrollTop).toBe(maxScrollTop());
    expect(screen.getByText("message 20")).toBeInTheDocument();
  });

  it("keeps a growing newest message in view when the user is at the bottom", async () => {
    setMessages(range(0, 20));
    render(<MessageTimeline />);
    await settle();
    const oldMax = maxScrollTop();

    growRow("m-019", 150);
    await settle();

    expect(maxScrollTop()).toBe(oldMax + 100);
    expect(messageList().scrollTop).toBe(maxScrollTop());
  });

  it("does not move the viewport when a row grows while scrolled up", async () => {
    setMessages(range(0, 20));
    render(<MessageTimeline />);
    await settle();
    act(() => messageList().scrollTo({ top: 100 }));
    await settle();

    growRow("m-019", 150);
    await settle();

    expect(messageList().scrollTop).toBe(100);
  });

  it("goes on to the end when a refetch drops the oldest message after the user's own message", async () => {
    setMessages(range(0, 20));
    const { rerender } = render(<MessageTimeline />);
    await settle();
    act(() => messageList().scrollTo({ top: 100 }));
    await settle();

    // Scrolls animate, so a scroll toward the end can still be on its way at the refetch.
    smoothScroll.animate = true;
    const own = makeMessage(20, {
      authorId: "me",
      author: { id: "me", username: "me", displayName: null, avatarUrl: null },
    });
    setMessages([...range(0, 20), own]);
    rerender(<MessageTimeline />);
    await frames(3);

    // A refetch slides the loaded window.
    setMessages([...range(1, 20), own]);
    rerender(<MessageTimeline />);

    expect(messageList().scrollTop).toBe(maxScrollTop());
    await frames(10);
    expect(messageList().scrollTop).toBe(maxScrollTop());
  });

  it("keeps the visible rows in place when the oldest loaded message drops off while scrolled up", async () => {
    setMessages(range(0, 30));
    const { rerender } = render(<MessageTimeline />);
    await settle();
    act(() => messageList().scrollTo({ top: 500 }));
    await settle();
    const before = rowViewportOffset("m-015");
    expect(before).not.toBeNull();

    // A refetch of the newest page slides the loaded window by one message.
    setMessages(range(1, 31));
    rerender(<MessageTimeline />);
    await settle();

    expect(rowViewportOffset("m-015")).toBe(before);
    expect(screen.queryByText("message 30")).not.toBeInTheDocument();
  });

  it("keeps the visible rows in place when a message above the viewport is deleted", async () => {
    setMessages(range(0, 30));
    const { rerender } = render(<MessageTimeline />);
    await settle();
    act(() => messageList().scrollTo({ top: 500 }));
    await settle();
    const before = rowViewportOffset("m-015");
    expect(before).not.toBeNull();

    setMessages(range(0, 30).filter((m) => m.id !== "m-005"));
    rerender(<MessageTimeline />);
    await settle();

    expect(rowViewportOffset("m-015")).toBe(before);
  });

  it("does not move the rows when the first visible row itself is gone", async () => {
    setMessages(range(0, 30));
    const { rerender } = render(<MessageTimeline />);
    await settle();
    act(() => messageList().scrollTo({ top: 500 }));
    await settle();

    // Rows as tall as the estimate, so measuring the new rows corrects nothing.
    for (const m of range(40, 60)) rowHeights.set(m.id, 64);
    setMessages(range(40, 60));
    rerender(<MessageTimeline />);
    await settle();

    expect(messageList().scrollTop).toBe(500);
  });

  it("stays at the end when a refetch drops the oldest message and the newest row grows", async () => {
    setMessages(range(0, 20));
    const { rerender } = render(<MessageTimeline />);
    await settle();
    expect(messageList().scrollTop).toBe(maxScrollTop());

    act(() => {
      setMessages(range(1, 20));
      rowHeights.set("m-019", 300);
      rerender(<MessageTimeline />);
      for (const { observer, callback, targets } of observers) {
        for (const target of targets) {
          if (!target.isConnected || messageIdOf(target as HTMLElement) !== "m-019") continue;
          const entry = {
            target,
            borderBoxSize: [{ blockSize: 300, inlineSize: 800 }],
          } as unknown as ResizeObserverEntry;
          callback([entry], observer as unknown as ResizeObserver);
        }
      }
    });
    await settle();

    expect(maxScrollTop()).toBe(18 * ROW + 300 + 2 * PADDING - VIEWPORT);
    expect(messageList().scrollTop).toBe(maxScrollTop());
  });

  it("k from the first visible row scrolls the off-screen row above into view", async () => {
    setMessages(range(0, 30));
    render(<MessageTimeline />);
    await settle();
    const list = messageList();

    act(() => useShellStore.setState({ navigationMode: true }));
    await settle();
    expect(screen.getByText("message 29").getAttribute("aria-selected")).toBe("true");

    // Walk up until the selection is the first fully visible row.
    for (let i = 0; i < 5; i++) {
      fireEvent.keyDown(list, { key: "k" });
      await settle();
    }
    expect(screen.getByText("message 24").getAttribute("aria-selected")).toBe("true");
    expect(rowViewportOffset("m-024")).toBe(0);
    const offsetAbove = rowViewportOffset("m-023");
    expect(offsetAbove).toBe(-ROW); // fully above the viewport

    const scrollTopBefore = list.scrollTop;

    fireEvent.keyDown(list, { key: "k" });
    await settle();

    expect(screen.getByText("message 23").getAttribute("aria-selected")).toBe("true");
    expect(rowViewportOffset("m-023")).toBe(0);
    expect(list.scrollTop).toBeLessThan(scrollTopBefore);
    expect(list.getAttribute("aria-activedescendant")).toBe("message-m-023");
  });

  it("jumps to and highlights an unmounted message requested by search", async () => {
    setMessages(range(0, 60));
    render(<MessageTimeline />);
    await settle();
    expect(screen.queryByText("message 5")).not.toBeInTheDocument();

    act(() => useShellStore.setState({ highlightedMessageId: "m-005" }));
    await settle();

    const row = screen.getByText("message 5");
    expect(row.getAttribute("data-highlighted")).toBe("true");
    // Centred: row start minus half the viewport (less half a row).
    expect(messageList().scrollTop).toBe(PADDING + 5 * ROW - (VIEWPORT - ROW) / 2);
  });

  it("opens a conversation with unread messages on the New messages divider", async () => {
    const items = range(0, 60);
    useUnreadStore.setState({ watermarks: { "conv-1": items[39].sentAt } });
    setMessages(items);
    render(<MessageTimeline />);
    await settle();

    expect(screen.getByRole("separator", { name: "New messages" })).toBeInTheDocument();
    // The divider sits inside the first unread row, which is aligned to the top.
    expect(rowViewportOffset("m-040")).toBe(0);
    useUnreadStore.setState({ watermarks: {} });
  });

  it("opens on the host's read marker in a fresh session, with no watermark", async () => {
    const items = range(0, 60);
    useUnreadStore.getState().setCounts("ws-1", { "conv-1": 20 }, { "conv-1": items[39].sentAt });
    setMessages(items);
    render(<MessageTimeline />);
    await settle();

    expect(screen.getByRole("separator", { name: "New messages" })).toBeInTheDocument();
    expect(rowViewportOffset("m-040")).toBe(0);
    useUnreadStore.setState({ watermarks: {} });
  });

  it("shows the loading state until the counts have answered, then opens on the marker", async () => {
    const items = range(0, 60);
    useUnreadStore.setState({ countSources: {} });
    setMessages(items);
    render(<MessageTimeline />);
    expect(screen.getByText("Loading messages...")).toBeInTheDocument();

    act(() =>
      useUnreadStore.getState().setCounts("ws-1", { "conv-1": 20 }, { "conv-1": items[39].sentAt }),
    );
    await settle();

    expect(screen.queryByText("Loading messages...")).not.toBeInTheDocument();
    expect(rowViewportOffset("m-040")).toBe(0);
    useUnreadStore.setState({ watermarks: {} });
  });

  it("goes to a marker that answers after the list opened at its end", async () => {
    const items = range(0, 60);
    useUnreadStore.setState({ countSources: {} });
    setMessages(items);
    render(<MessageTimeline />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
    await settle();
    expect(screen.queryByText("Loading messages...")).not.toBeInTheDocument();
    expect(screen.queryByRole("separator", { name: "New messages" })).not.toBeInTheDocument();

    act(() =>
      useUnreadStore.getState().setCounts("ws-1", { "conv-1": 20 }, { "conv-1": items[39].sentAt }),
    );
    await settle();

    expect(rowViewportOffset("m-040")).toBe(0);
    useUnreadStore.setState({ watermarks: {} });
  });

  it("says more is above when the marker is past the pages it may load on opening", async () => {
    const items = range(0, 60);
    useUnreadStore
      .getState()
      .setCounts("ws-1", { "conv-1": 200 }, { "conv-1": "2020-01-01T00:00:00Z" });
    setMessages(items);
    fetchNextPage.mockClear();
    dataState.current = { ...dataState.current, hasNextPage: true };
    const { rerender } = render(<MessageTimeline />);
    await settle();
    for (const fetching of [true, false, true, false, true, false]) {
      dataState.current = { ...dataState.current, isFetchingNextPage: fetching };
      rerender(<MessageTimeline />);
      await settle();
    }

    expect(fetchNextPage).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("separator", { name: "More new messages above" })).toBeInTheDocument();
    expect(screen.getByText("message 0")).toBeInTheDocument();
    useUnreadStore.setState({ watermarks: {} });
  });

  it("offers Mark as read in the divider only when reading does not mark", async () => {
    const items = range(0, 60);
    useUnreadStore.getState().setCounts("ws-1", { "conv-1": 20 }, { "conv-1": items[39].sentAt });
    setMessages(items);
    const first = render(<MessageTimeline />);
    await settle();
    expect(screen.queryByRole("button", { name: "Mark as read" })).not.toBeInTheDocument();
    first.unmount();

    useMessageDisplaySettingsStore.setState({ markReadByHand: true });
    render(<MessageTimeline />);
    await settle();
    expect(screen.getByRole("button", { name: "Mark as read" })).toBeInTheDocument();
    useMessageDisplaySettingsStore.setState({ markReadByHand: false });
    useUnreadStore.setState({ watermarks: {} });
  });

  it("requests the next older page when the top sentinel becomes visible", async () => {
    const callbacks: IntersectionObserverCallback[] = [];
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: IntersectionObserverCallback) {
          callbacks.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );
    dataState.current = {
      pages: [page(range(0, 20))],
      hasNextPage: true,
      isFetchingNextPage: false,
    };
    render(<MessageTimeline />);
    await settle();
    expect(callbacks.length).toBeGreaterThan(0);

    const latest = callbacks[callbacks.length - 1];
    act(() =>
      latest([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver),
    );
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it("lands on the newest message after switching to an already-loaded conversation", async () => {
    setMessages(range(0, 30));
    const { rerender } = render(<MessageTimeline />);
    await settle();
    act(() => messageList().scrollTo({ top: 0 }));
    await settle();

    const other = range(100, 140).map((m) => ({ ...m, conversationId: "conv-2" }));
    setMessages(other);
    act(() => useShellStore.setState({ selectedConversationId: "conv-2" }));
    rerender(<MessageTimeline />);
    await settle();

    expect(messageList().scrollTop).toBe(maxScrollTop());
    expect(screen.getByText("message 139")).toBeInTheDocument();
  });

  it("tells the server a conversation is read when it opens at the bottom without scrolling", async () => {
    setMessages(range(0, 30));
    const { rerender } = render(<MessageTimeline />);
    await settle();
    act(() => messageList().scrollTo({ top: 0 }));
    await settle();

    // Three rows fit the viewport: opening this conversation fires no scroll event.
    const short = range(100, 103).map((m) => ({ ...m, conversationId: "conv-2" }));
    useUnreadStore.getState().setCounts("ws-1", { "conv-2": 3 });
    setMessages(short);
    act(() => useShellStore.setState({ selectedConversationId: "conv-2" }));
    rerender(<MessageTimeline />);
    await settle();
    await act(() => new Promise((resolve) => setTimeout(resolve, MARK_SEEN_DELAY_MS)));

    expect(markAsRead.mutate).toHaveBeenCalledWith({
      conversationId: "conv-2",
      workspaceId: "ws-1",
      readAt: short[2].sentAt,
    });
    useUnreadStore.setState({ counts: {}, spaceOf: {} });
  });

  it("keeps the row being edited mounted while it is scrolled out of view", async () => {
    setMessages(range(0, 60));
    render(<MessageTimeline />);
    await settle();

    act(() => useShellStore.setState({ editingMessageId: "m-059" }));
    await settle();
    expect(screen.getByText("message 59").getAttribute("data-editing")).toBe("true");

    act(() => messageList().scrollTo({ top: 0 }));
    await settle();

    expect(screen.getByText("message 0")).toBeInTheDocument();
    // Far outside the window, but still mounted so an unsaved draft survives.
    expect(screen.getByText("message 59").getAttribute("data-editing")).toBe("true");
    expect(screen.queryByText("message 40")).not.toBeInTheDocument();
  });
});

describe("MessageTimeline keyboard", () => {
  it("shows the NAVIGATE hints inside the message area, not over the composer", () => {
    setMessages([0, 1, 2].map((i) => makeMessage(i)));
    render(<MessageTimeline />);
    const list = screen.getByRole("listbox", { name: "Messages" });
    fireEvent.focus(list);
    const hints = screen.getByText("NAVIGATE");
    expect(list.parentElement).toContainElement(hints);
    expect(list.parentElement).not.toContainElement(screen.getByTestId("composer"));
  });

  it("jumps to the first and last message with Home and End", () => {
    setMessages([0, 1, 2, 3, 4].map((i) => makeMessage(i)));
    render(<MessageTimeline />);
    const list = screen.getByRole("listbox", { name: "Messages" });
    act(() => useShellStore.setState({ navigationMode: true }));

    fireEvent.keyDown(list, { key: "Home" });
    expect(screen.getByText("message 0").getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(list, { key: "End" });
    expect(screen.getByText("message 4").getAttribute("aria-selected")).toBe("true");
  });

  it("opens the selected message's actions with the context-menu key or Shift+F10", () => {
    setMessages([0, 1, 2].map((i) => makeMessage(i)));
    render(<MessageTimeline />);
    const list = screen.getByRole("listbox", { name: "Messages" });
    act(() => useShellStore.setState({ navigationMode: true }));

    fireEvent.keyDown(list, { key: "ContextMenu" });
    expect(screen.getByRole("menuitem", { name: "Actions for m-002" })).toBeInTheDocument();

    fireEvent.keyDown(list, { key: "k" });
    fireEvent.keyDown(list, { key: "F10", shiftKey: true });
    expect(screen.getByRole("menuitem", { name: "Actions for m-001" })).toBeInTheDocument();
  });

  it("leaves the context-menu key to a link or attachment in the row that took it", () => {
    setMessages([0, 1, 2].map((i) => makeMessage(i)));
    render(<MessageTimeline />);
    const list = screen.getByRole("listbox", { name: "Messages" });
    act(() => useShellStore.setState({ navigationMode: true }));

    const taken = createEvent.keyDown(screen.getByText("message 2"), { key: "ContextMenu" });
    taken.preventDefault();
    fireEvent(screen.getByText("message 2"), taken);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    fireEvent.keyDown(list, { key: "ContextMenu" });
    expect(screen.getByRole("menuitem", { name: "Actions for m-002" })).toBeInTheDocument();
  });

  it("keeps Escape in the list in Vim mode: it drops the selection, not the mode", () => {
    useKeybindProfileStore.getState().setVimMode(true);
    try {
      setMessages([0, 1].map((i) => makeMessage(i)));
      render(<MessageTimeline />);
      const list = screen.getByRole("listbox", { name: "Messages" });
      act(() => useShellStore.setState({ navigationMode: true }));
      expect(screen.getByText("message 1").getAttribute("aria-selected")).toBe("true");

      fireEvent.keyDown(list, { key: "Escape" });
      expect(screen.getByText("message 1").getAttribute("aria-selected")).toBe("false");
      expect(useShellStore.getState().navigationMode).toBe(true);
    } finally {
      useKeybindProfileStore.getState().setVimMode(false);
    }
  });

  it("keeps the newest message clear of the NAVIGATE hints when navigation starts at the bottom", async () => {
    setMessages(range(0, 20));
    render(<MessageTimeline />);
    await settle();
    const oldMax = maxScrollTop();

    act(() => useShellStore.setState({ navigationMode: true }));
    await settle();

    expect(maxScrollTop()).toBe(oldMax + 36);
    expect(messageList().scrollTop).toBe(maxScrollTop());
    expect(rowViewportOffset("m-019")! + ROW).toBeLessThanOrEqual(VIEWPORT - 36);
  });

  it("selects the pressed message without scrolling when a pointer press focuses the list", async () => {
    setMessages(range(0, 30));
    render(<MessageTimeline />);
    await settle();
    act(() => messageList().scrollTo({ top: 100 }));
    await settle();

    const row = document.querySelector<HTMLElement>("[data-index] [data-message-id]")!;
    fireEvent.mouseDown(row);
    act(() => messageList().focus());
    await settle();

    expect(row.getAttribute("aria-selected")).toBe("true");
    expect(messageList().scrollTop).toBe(100);
  });

  it("clicking another message moves the selection", async () => {
    setMessages(range(0, 5));
    render(<MessageTimeline />);
    await settle();
    const a = document.querySelector<HTMLElement>('[data-message-id="m-001"]')!;
    const b = document.querySelector<HTMLElement>('[data-message-id="m-002"]')!;
    fireEvent.mouseDown(a);
    act(() => messageList().focus());
    await settle();
    expect(a.getAttribute("aria-selected")).toBe("true");

    fireEvent.mouseDown(b);
    await settle();
    expect(b.getAttribute("aria-selected")).toBe("true");
    expect(a.getAttribute("aria-selected")).toBe("false");
  });

  it("clicking back into the list selects the clicked message, not the previous one", async () => {
    setMessages(range(0, 5));
    render(<MessageTimeline />);
    await settle();
    const a = document.querySelector<HTMLElement>('[data-message-id="m-001"]')!;
    const b = document.querySelector<HTMLElement>('[data-message-id="m-002"]')!;
    fireEvent.mouseDown(a);
    act(() => messageList().focus());
    await settle();
    act(() => messageList().blur());
    act(() => useShellStore.setState({ navigationMode: false }));
    await settle();

    fireEvent.mouseDown(b);
    act(() => messageList().focus());
    await settle();
    expect(b.getAttribute("aria-selected")).toBe("true");
    expect(a.getAttribute("aria-selected")).toBe("false");
  });

  it("a click on empty list space keeps the selection", async () => {
    setMessages(range(0, 5));
    render(<MessageTimeline />);
    await settle();
    const a = document.querySelector<HTMLElement>('[data-message-id="m-001"]')!;
    fireEvent.mouseDown(a);
    act(() => messageList().focus());
    await settle();

    fireEvent.mouseDown(messageList());
    await settle();
    expect(a.getAttribute("aria-selected")).toBe("true");
  });

  it("keeps its place at the bottom while a pointer press focuses the list", async () => {
    setMessages(range(0, 20));
    render(<MessageTimeline />);
    await settle();
    const before = messageList().scrollTop;
    expect(before).toBe(maxScrollTop());

    const row = document.querySelector<HTMLElement>('[data-message-id="m-019"]')!;
    fireEvent.mouseDown(row);
    act(() => messageList().focus());
    await settle();

    expect(useShellStore.getState().navigationMode).toBe(true);
    expect(messageList().scrollTop).toBe(before);
    expect(row.getAttribute("aria-selected")).toBe("true");

    fireEvent.mouseUp(window);
    act(() => useShellStore.setState({ navigationMode: false }));
    await settle();
    act(() => useShellStore.setState({ navigationMode: true }));
    await settle();
    expect(messageList().scrollTop).toBe(maxScrollTop());
  });
});

describe("MessageTimeline — the menu of an own message for a moderator", () => {
  it("offers the author's actions when the cached copy carries no author object", () => {
    messageMenu.real = true;
    setMessages([makeMessage(0), makeMessage(1, { authorId: "me", author: null })]);
    render(<MessageTimeline />);
    const list = screen.getByRole("listbox", { name: "Messages" });
    act(() => useShellStore.setState({ navigationMode: true }));

    fireEvent.keyDown(list, { key: "ContextMenu" });

    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Edit message" })).toBeInTheDocument();
    expect(within(menu).getAllByRole("menuitem", { name: "Delete message…" })).toHaveLength(1);
    expect(within(menu).queryByRole("menuitem", { name: "Report message…" })).toBeNull();
    expect(within(menu).queryByText("Moderation")).toBeNull();
  });

  it("offers them in a workspace on another server, and neither they nor Report before the viewer is known there", async () => {
    messageMenu.real = true;
    startWithRemoteSpaces({ "ws-1": "workspace" });
    queryClient.setQueryData(queryKeys.serverInfo, fakeServerInfo({}, { capabilities: [] }));
    let answer: () => void = () => {};
    const members = new Promise<void>((resolve) => (answer = resolve));
    routeRequests(requestMock, {
      "query ServerMembers": () => members.then(() => ({ serverMembers: [ownRemoteMember] })),
    });
    setMessages([makeMessage(0), makeMessage(1, { authorId: REMOTE_USER_ID, author: null })]);
    render(<MessageTimeline />);
    const list = screen.getByRole("listbox", { name: "Messages" });
    act(() => useShellStore.setState({ navigationMode: true }));
    const offered = () =>
      ["Edit message", "Delete message…", "Report message…"].filter((name) =>
        within(screen.getByRole("menu")).queryByRole("menuitem", { name }),
      );

    fireEvent.keyDown(list, { key: "ContextMenu" });
    expect(offered()).toEqual([]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();

    await act(async () => {
      answer();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    fireEvent.keyDown(list, { key: "ContextMenu" });
    expect(offered()).toEqual(["Edit message", "Delete message…"]);
    expect(within(screen.getByRole("menu")).queryByText("Moderation")).toBeNull();
  });

  it("still offers a moderator's actions on another member's message", () => {
    messageMenu.real = true;
    setMessages([makeMessage(0, { authorId: "me", author: null }), makeMessage(1)]);
    render(<MessageTimeline />);
    const list = screen.getByRole("listbox", { name: "Messages" });
    act(() => useShellStore.setState({ navigationMode: true }));

    fireEvent.keyDown(list, { key: "ContextMenu" });

    const menu = screen.getByRole("menu");
    expect(within(menu).queryByRole("menuitem", { name: "Edit message" })).toBeNull();
    expect(within(menu).getByRole("menuitem", { name: "Report message…" })).toBeInTheDocument();
    expect(within(menu).getByText("Moderation")).toBeInTheDocument();
  });
});

describe("MessageTimeline — DM sent as a request", () => {
  beforeEach(() => {
    dmRequest.conversation = makeConversation({
      id: "conv-1",
      title: null,
      conversationType: ConversationTypeEnum.DIRECT,
      memberIds: ["me", "u-alice"],
      memberCount: 2,
    });
  });

  /** `count` messages the viewer sent. */
  function sent(count: number) {
    setMessages(range(0, count).map((m) => ({ ...m, authorId: "me" })));
  }

  it("says the DM went as a request, and once the held messages are used, that the rest waits", () => {
    dmRequest.pending = true;
    sent(1);
    const { unmount } = render(<MessageTimeline />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Sent as a request; u-alice has not accepted yet.",
    );
    expect(screen.queryByText(/The rest waits/)).not.toBeInTheDocument();
    unmount();

    sent(2);
    render(<MessageTimeline />);
    expect(screen.getByText("The rest waits for u-alice's acceptance.")).toBeInTheDocument();
  });

  it("says nothing once the request is accepted", () => {
    sent(3);
    render(<MessageTimeline />);
    expect(screen.queryByText(/Sent as a request/)).not.toBeInTheDocument();
  });
});

describe("MessageTimeline — a request the viewer received", () => {
  afterEach(() => {
    incoming.requests = [];
  });

  it("shows the request's decision instead of the composer", () => {
    incoming.requests = [{ id: "req-1", conversationId: "conv-1" }];
    setMessages(range(0, 1));
    render(<MessageTimeline />);
    expect(screen.getByTestId("request-bar")).toHaveTextContent("req-1");
    expect(screen.queryByTestId("composer")).not.toBeInTheDocument();
  });

  it("keeps the composer for a conversation without one", () => {
    incoming.requests = [{ id: "req-2", conversationId: "another" }];
    setMessages(range(0, 1));
    render(<MessageTimeline />);
    expect(screen.getByTestId("composer")).toBeInTheDocument();
    expect(screen.queryByTestId("request-bar")).not.toBeInTheDocument();
  });
});

describe("MessageTimeline — an empty conversation", () => {
  function group(encryptedAt: string | null) {
    return makeConversation({
      id: "conv-1",
      title: null,
      conversationType: ConversationTypeEnum.GROUP,
      memberIds: ["me", "u-alice", "u-bob"],
      memberCount: 3,
      encryptedAt,
    });
  }

  it("says an empty encrypted conversation is end-to-end encrypted", () => {
    dmRequest.conversation = group("2026-10-15T00:00:00Z");
    const { unmount } = render(<MessageTimeline />);
    expect(screen.getByText("No messages yet. Start the conversation below.")).toBeInTheDocument();
    expect(screen.getByTestId("timeline-empty-encrypted")).toHaveTextContent(
      "This conversation is end-to-end encrypted.",
    );
    unmount();

    dmRequest.conversation = group(null);
    render(<MessageTimeline />);
    expect(screen.queryByTestId("timeline-empty-encrypted")).toBeNull();
  });
});

describe("MessageTimeline — the invite card in an empty channel", () => {
  beforeEach(() => {
    viewerRole.owner = true;
    dmRequest.conversation = makeConversation({
      id: "conv-1",
      conversationType: ConversationTypeEnum.CHANNEL,
    });
  });

  it("shows an owner a card that opens the invite dialog", async () => {
    render(<MessageTimeline />);
    expect(screen.getByText("Invite your team")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Invite people" }));
    expect(useConversationDialogStore.getState().inviteTo).toBe("ws-1");
  });

  it("shows a member no card", () => {
    viewerRole.owner = false;
    render(<MessageTimeline />);
    expect(screen.queryByText("Invite your team")).not.toBeInTheDocument();
  });

  it("shows no card in a conversation that is not a channel", () => {
    dmRequest.conversation = makeConversation({
      id: "conv-1",
      conversationType: ConversationTypeEnum.GROUP,
    });
    render(<MessageTimeline />);
    expect(screen.queryByText("Invite your team")).not.toBeInTheDocument();
  });

  it("shows no card once the channel has messages", () => {
    setMessages(range(0, 2));
    render(<MessageTimeline />);
    expect(screen.queryByText("Invite your team")).not.toBeInTheDocument();
  });
});

describe("MessageTimeline — reply", () => {
  beforeEach(() => {
    messageMenu.real = true;
    messageItem.real = true;
    composer.real = true;
    dmRequest.conversation = makeConversation();
  });

  it("Reply from the menu quotes the message above the composer", async () => {
    const parent = makeMessage(0, { text: "Lunch at noon?" });
    setMessages([parent]);
    sendMutateAsync.mockResolvedValue({ sendMessage: { id: "m-new" } });
    const { rerender } = render(<MessageTimeline />);
    await settle();

    fireEvent.contextMenu(screen.getByText("Lunch at noon?"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Reply" }));

    expect(screen.getByText("Replying to")).toBeInTheDocument();
    const bar = screen.getByText("Replying to").parentElement!;
    expect(within(bar).getByText("alice")).toBeInTheDocument();
    expect(within(bar).getByText("Lunch at noon?")).toBeInTheDocument();
    const textbox = document.querySelector<HTMLTextAreaElement>("[data-composer-input]")!;
    expect(textbox).toHaveFocus();
    expect(useShellStore.getState().navigationMode).toBe(false);

    fireEvent.change(textbox, { target: { value: "agreed" } });
    fireEvent.keyDown(textbox, { key: "Enter" });
    await act(async () => {});
    expect(sendMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: "conv-1", parentMessageId: parent.id }),
    );
    expect(screen.queryByText("Replying to")).not.toBeInTheDocument();

    setMessages([
      parent,
      makeMessage(1, { id: "m-new", authorId: "me", text: "agreed", parentMessageId: parent.id }),
    ]);
    rerender(<MessageTimeline />);
    await settle();
    expect(
      document.querySelector(`[data-message-id="m-new"] [data-reply-quote="${parent.id}"]`),
    ).toHaveTextContent("Lunch at noon?");
  });

  it("keeps rows memoized when a new message is appended where the viewer can reply", () => {
    messageItem.real = false;
    composer.real = false;
    setMessages([0, 1, 2].map((i) => makeMessage(i)));
    const { rerender } = render(<MessageTimeline />);
    resetCounts();

    setMessages([0, 1, 2, 3].map((i) => makeMessage(i)));
    rerender(<MessageTimeline />);

    expect(renderCounts.get("m-003")).toBe(1);
    for (const id of ["m-000", "m-001", "m-002"]) {
      expect(renderCounts.get(id) ?? 0).toBe(0);
    }
  });

  it("offers no Reply in a moderators-only channel to a member", async () => {
    posting.rights = { message: false, thread: false, reaction: false, pin: false };
    composer.real = false;
    setMessages([makeMessage(0, { text: "Lunch at noon?" })]);
    render(<MessageTimeline />);
    await settle();

    fireEvent.contextMenu(screen.getByText("Lunch at noon?"));
    expect(screen.queryByRole("menuitem", { name: "Reply" })).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Reply" })).not.toBeInTheDocument();

    const list = messageList();
    fireEvent.focus(list);
    const hints = screen.getByText("NAVIGATE").parentElement!;
    expect(within(hints).getByText("Copy")).toBeInTheDocument();
    expect(within(hints).queryByText("Reply")).not.toBeInTheDocument();
    expect(within(hints).queryByText("Pin")).not.toBeInTheDocument();
    expect(within(hints).queryByText("Thread")).not.toBeInTheDocument();
    fireEvent.keyDown(list, { key: "r" });
    expect(useReplyTargetStore.getState().targets).toEqual({});
  });
});

describe("MessageTimeline — role badge and handle by space", () => {
  const originalResolve = memberLookup.resolve;

  beforeEach(() => {
    messageItem.real = true;
    dmRequest.conversation = makeConversation();
    memberLookup.resolve = (userId: string) =>
      ({
        displayName: userId,
        isCurrentUser: userId === "me",
        role: "OWNER",
        handle: "@alice:rim-platform.org",
      }) as ReturnType<typeof originalResolve>;
  });

  afterEach(() => {
    memberLookup.resolve = originalResolve;
    useRelayStore.setState({ info: null });
  });

  it("marks an owner and shows no handle inline in a workspace channel", async () => {
    setMessages([makeMessage(0, { authorId: "u-alice" })]);
    render(<MessageTimeline />);
    await settle();

    expect(screen.getByTestId("role-badge")).toHaveTextContent("Owner");
    expect(screen.queryByText(/^@alice/)).not.toBeInTheDocument();
  });

  it("shows the handle and no role in the direct space", async () => {
    useRelayStore.setState({
      info: { serverId: "relay", roles: [], directSpaceId: "ws-1" },
    });
    setMessages([makeMessage(0, { authorId: "u-alice" })]);
    render(<MessageTimeline />);
    await settle();

    expect(screen.queryByTestId("role-badge")).not.toBeInTheDocument();
    expect(screen.getByText("@alice:rim-platform.org")).toBeInTheDocument();
  });
});

describe("MessageTimeline — folded messages", () => {
  beforeEach(() => {
    messageItem.real = true;
  });

  afterEach(() => {
    useMessageFoldStore.setState({ foldable: new Set(), expanded: new Set() });
  });

  it("expanding a folded row keeps its top where it was", async () => {
    textHeights.set("m-010", 400);
    setMessages(range(0, 20));
    render(<MessageTimeline />);
    await settle();

    // Away from the end, with the folded row's top 20px above the viewport.
    const top = PADDING + 10 * ROW + 20;
    act(() => messageList().scrollTo({ top }));
    await settle();
    expect(rowViewportOffset("m-010")).toBe(-20);

    const row = document.querySelector<HTMLElement>('[data-message-id="m-010"]')!;
    fireEvent.click(within(row).getByRole("button", { name: "Show more" }));
    growRow("m-010", ROW + 200);
    await settle();

    expect(within(row).getByRole("button", { name: "Show less" })).toBeInTheDocument();
    expect(messageList().scrollTop).toBe(top);
    expect(rowViewportOffset("m-010")).toBe(-20);
  });
});

describe("MessageTimeline — removal lines", () => {
  const removal = (removedAt: string) => ({
    id: "r-1",
    userId: "bob",
    removedById: "alice",
    removedAt,
    user: { id: "bob", username: "bob", displayName: null },
    removedBy: { id: "alice", username: "alice", displayName: null },
  });

  beforeEach(() => {
    dmRequest.conversation = makeConversation({
      id: "conv-1",
      conversationType: ConversationTypeEnum.CHANNEL,
    });
  });

  it("shows who was removed between the messages sent before and after it", () => {
    setMessages(range(0, 3));
    removalsState.removals = [removal(makeMessage(1).sentAt)];
    render(<MessageTimeline />);

    const line = screen.getByText("bob was removed by alice");
    const rows = [...document.querySelectorAll("[data-index]")];
    const at = (text: string) => rows.findIndex((row) => row.contains(screen.getByText(text)));
    expect(at("message 0")).toBeLessThan(rows.findIndex((row) => row.contains(line)));
    expect(rows.findIndex((row) => row.contains(line))).toBeLessThan(at("message 1"));
  });

  it("marks the newest message read, not the line after it", async () => {
    const short = range(0, 3);
    useUnreadStore.getState().setCounts("ws-1", { "conv-1": 3 });
    setMessages(short);
    removalsState.removals = [removal("2026-01-02T00:00:00.000Z")];
    render(<MessageTimeline />);
    await settle();
    await act(() => new Promise((resolve) => setTimeout(resolve, MARK_SEEN_DELAY_MS)));

    expect(screen.getByText("bob was removed by alice")).toBeInTheDocument();
    expect(markAsRead.mutate).toHaveBeenCalledWith({
      conversationId: "conv-1",
      workspaceId: "ws-1",
      readAt: short[2].sentAt,
    });
    useUnreadStore.setState({ counts: {}, spaceOf: {} });
  });
});

describe("MessageTimeline — read receipts", () => {
  /** The person's saved choice; null until they answer the notice. */
  let choice: boolean | null;
  /** How far the server says the other person has read. */
  let peerRead: string | null;
  /** What a host on another server answers for its members. */
  let hostMembers: unknown[] | Promise<unknown[]>;
  const NOTICE = /two blue ticks mean a message was read/;

  beforeEach(() => {
    vi.useFakeTimers();
    choice = true;
    peerRead = null;
    hostMembers = [{ userId: "bob", principalId: "rimp1_bob" }, ownRemoteMember];
    cover.on = false;
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    queryClient.setQueryData(
      queryKeys.serverInfo,
      fakeServerInfo({}, { capabilities: [READ_RECEIPTS] }),
    );
    routeRequests(requestMock, {
      "query MyReadReceipts": () => ({ myDmSettings: { readReceipts: choice } }),
      "mutation SetMyReadReceipts": (vars) => ({ setMyReadReceipts: { readReceipts: vars.on } }),
      "query DirectReadReceipt": () => ({
        directReadReceipt: { peerReadUpTo: peerRead, myReadUpTo: null },
      }),
      "mutation SendReadReceipt": () => ({ sendReadReceipt: true }),
      "query ServerMembers": async () => ({ serverMembers: await hostMembers }),
    });
    dmRequest.conversation = makeConversation({
      id: "conv-1",
      title: null,
      conversationType: ConversationTypeEnum.DIRECT,
      memberIds: ["me", "bob"],
      memberCount: 2,
    });
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    requestMock.mockImplementation(() => new Promise(() => {}));
    queryClient.clear();
    incoming.requests = [];
    useRelayStore.getState().reset();
    useMessageFoldStore.setState({ foldable: new Set(), expanded: new Set() });
    useMessageDisplaySettingsStore.setState({ markReadByHand: false });
    useUnreadStore.setState({ counts: {}, spaceOf: {}, watermarks: {} });
  });

  /** Messages of the other person only. */
  function fromBob(from: number, to: number) {
    return range(from, to).map((m) => ({ ...m, authorId: "bob" }));
  }

  /** How far each receipt sent reads. */
  function sentUpTo(): string[] {
    return callsTo(requestMock, "mutation SendReadReceipt").map(
      ({ input }) => (input as { readUpTo: string }).readUpTo,
    );
  }

  async function wait(ms: number) {
    await act(() => vi.advanceTimersByTimeAsync(ms));
  }

  /** Renders the timeline again with the mocked data as it is now, keeping the query client. */
  function refresh() {
    act(() => useShellStore.setState({ displayDensity: "compact" }));
  }

  it("sends once the person stayed at the end, not while something covers the list", async () => {
    cover.on = true;
    const items = fromBob(0, 20);
    setMessages(items);
    render(<MessageTimeline />);
    await wait(RECEIPT_DELAY_MS * 2.5);
    expect(sentUpTo()).toEqual([]);

    cover.on = false;
    await wait(RECEIPT_DELAY_MS * 2.1);
    expect(sentUpTo()).toEqual([items[19].sentAt]);
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it("sends nothing scrolled up, and sends back at the end", async () => {
    const items = fromBob(0, 20);
    setMessages(items);
    render(<MessageTimeline />);
    await wait(100);
    act(() => messageList().scrollTo({ top: 0 }));
    await wait(RECEIPT_DELAY_MS * 2.5);
    expect(sentUpTo()).toEqual([]);

    act(() => messageList().scrollTo({ top: maxScrollTop() }));
    await wait(RECEIPT_DELAY_MS * 1.2);
    expect(sentUpTo()).toEqual([items[19].sentAt]);
  });

  it("sends nothing for a message below an unfolded one, until folding shows it", async () => {
    messageItem.real = true;
    textHeights.set("m-019", 400);
    const items = fromBob(0, 20);
    setMessages(items);
    render(<MessageTimeline />);
    await wait(100);
    await wait(RECEIPT_DELAY_MS * 1.2);
    expect(sentUpTo()).toEqual([items[19].sentAt]);

    const scrolled = vi.fn();
    messageList().addEventListener("scroll", scrolled);
    const row = document.querySelector<HTMLElement>('[data-message-id="m-019"]')!;
    fireEvent.click(within(row).getByRole("button", { name: "Show more" }));
    growRow("m-019", ROW + 200);
    // Short enough to be in view, below the folded row, without a scroll.
    rowHeights.set("m-020", 30);
    const more = fromBob(0, 21);
    setMessages(more);
    refresh();
    await wait(RECEIPT_DELAY_MS * 2.5);
    expect(sentUpTo()).toEqual([items[19].sentAt]);
    expect(scrolled).not.toHaveBeenCalled();

    growRow("m-019", ROW);
    await wait(RECEIPT_DELAY_MS * 2.1);
    expect(sentUpTo()).toEqual([items[19].sentAt, more[20].sentAt]);
  });

  it("sends nothing before the notice is answered, and a second after Got it", async () => {
    choice = null;
    const items = fromBob(0, 3);
    setMessages(items);
    render(<MessageTimeline />);
    await wait(RECEIPT_DELAY_MS * 2);
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(sentUpTo()).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    await wait(RECEIPT_DELAY_MS * 0.8);
    expect(sentUpTo()).toEqual([]);
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    await wait(RECEIPT_DELAY_MS * 0.5);
    expect(sentUpTo()).toEqual([items[2].sentAt]);
  });

  it("sends at once from the line's own Mark as read, away from the end", async () => {
    useMessageDisplaySettingsStore.setState({ markReadByHand: true });
    const items = fromBob(0, 60);
    useUnreadStore.getState().setCounts("ws-1", { "conv-1": 20 }, { "conv-1": items[39].sentAt });
    setMessages(items);
    render(<MessageTimeline />);
    await wait(RECEIPT_DELAY_MS * 2);
    expect(sentUpTo()).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Mark as read" }));
    await wait(20);
    expect(sentUpTo()).toEqual([items[59].sentAt]);
  });

  it("asks and offers nothing in a group or a channel", async () => {
    choice = null;
    dmRequest.conversation = makeConversation({
      id: "conv-1",
      conversationType: ConversationTypeEnum.GROUP,
    });
    setMessages(fromBob(0, 3));
    render(<MessageTimeline />);
    await wait(50);
    expect(callsTo(requestMock, "query DirectReadReceipt")).toEqual([]);
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it("offers no notice while the conversation waits as a request, and sends nothing", async () => {
    choice = null;
    incoming.requests = [{ id: "req-1", conversationId: "conv-1" }];
    setMessages(fromBob(0, 3));
    const { unmount } = render(<MessageTimeline />);
    await wait(50);
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    unmount();

    choice = true;
    render(<MessageTimeline />);
    await wait(RECEIPT_DELAY_MS * 2);
    expect(sentUpTo()).toEqual([]);
  });

  /** Makes the open conversation a DM on another server, with `memberIds` in that order. */
  function onAnotherServer(memberIds = [REMOTE_USER_ID, "bob"]) {
    startWithRemoteSpaces({ "ws-1": "direct" });
    dmRequest.conversation = makeConversation({
      id: "conv-1",
      title: null,
      conversationType: ConversationTypeEnum.DIRECT,
      memberIds,
      memberCount: 2,
    });
    queryClient.setQueryData(queryKeys.hostCapabilities("rims1_host"), [READ_RECEIPTS]);
    queryClient.setQueryData(queryKeys.serverMembers("ws-1"), [
      { userId: "bob", principalId: "rimp1_bob" },
    ]);
    queryClient.setQueryData(queryKeys.myBlockedPrincipals, []);
    queryClient.setQueryData(queryKeys.dmRequests("PENDING"), []);
    queryClient.setQueryData(queryKeys.dmRequests("IGNORED"), []);
  }

  it("waits for the requests to load in a conversation on another server", async () => {
    incoming.requests = undefined;
    onAnotherServer();
    const items = fromBob(0, 3);
    setMessages(items);
    render(<MessageTimeline />);
    await wait(RECEIPT_DELAY_MS * 2);
    expect(sentUpTo()).toEqual([]);

    incoming.requests = [];
    refresh();
    await wait(RECEIPT_DELAY_MS * 1.2);
    expect(sentUpTo()).toEqual([items[2].sentAt]);
  });

  it("passes over the viewer's own messages in a conversation on another server", async () => {
    onAnotherServer();
    const items = [...fromBob(0, 2), makeMessage(2, { authorId: REMOTE_USER_ID })];
    setMessages(items);
    render(<MessageTimeline />);
    await wait(RECEIPT_DELAY_MS * 2.2);
    expect(sentUpTo()).toEqual([items[1].sentAt]);
  });

  it("sends nothing on another server while its members do not say who the viewer is", async () => {
    onAnotherServer();
    let answer: (members: unknown[]) => void = () => {};
    hostMembers = new Promise((resolve) => (answer = resolve));
    const items = fromBob(0, 3);
    setMessages(items);
    render(<MessageTimeline />);
    await wait(RECEIPT_DELAY_MS * 3);
    expect(sentUpTo()).toEqual([]);

    answer([{ userId: "bob", principalId: "rimp1_bob" }, ownRemoteMember]);
    await wait(RECEIPT_DELAY_MS * 2.2);
    expect(sentUpTo()).toEqual([items[2].sentAt]);
  });

  describe("ticks", () => {
    /** The ticks on each message, as a screen reader hears them; `null` for a row without. */
    function ticks(): (string | null)[] {
      return [...document.querySelectorAll("[data-message-id]")].map(
        (row) => row.querySelector("[data-ticks]")?.textContent ?? null,
      );
    }

    const items = range(0, 4).map((m, i) => ({ ...m, authorId: i === 1 ? "bob" : "me" }));

    beforeEach(() => {
      messageItem.real = true;
      setMessages(items);
    });

    it("turn blue on the viewer's own messages up to where the other person has read", async () => {
      peerRead = items[2].sentAt;
      render(<MessageTimeline />);
      await wait(1);
      expect(ticks()).toEqual([
        expect.stringMatching(/^Read/u),
        null,
        expect.stringMatching(/^Read/u),
        "Sent",
      ]);

      // Coming back to the window reads the receipts again.
      peerRead = items[3].sentAt;
      act(() => focusManager.setFocused(false));
      act(() => focusManager.setFocused(true));
      await wait(1);
      expect(ticks()[3]).toMatch(/^Read/u);
      focusManager.setFocused(undefined);
    });

    it("stay at one when the viewer's choice is off, or not made yet", async () => {
      for (const answer of [false, null]) {
        choice = answer;
        queryClient.removeQueries({ queryKey: queryKeys.myReadReceipts });
        peerRead = items[3].sentAt;
        const { unmount } = render(<MessageTimeline />);
        await wait(1);
        expect(ticks()).toEqual(["Sent", null, "Sent", "Sent"]);
        unmount();
      }
    });

    it.each([
      ["first", [REMOTE_USER_ID, "bob"]],
      ["last", ["bob", REMOTE_USER_ID]],
    ])(
      "are on the viewer's messages in a DM on another server that lists them %s",
      async (_place, memberIds) => {
        onAnotherServer(memberIds);
        setMessages(
          items.map((m) => (m.authorId === "me" ? { ...m, authorId: REMOTE_USER_ID } : m)),
        );
        peerRead = items[2].sentAt;
        render(<MessageTimeline />);
        await wait(1);
        expect(ticks()).toEqual(["Read by bob", null, "Read by bob", "Sent"]);
      },
    );

    it("stay at one on a server without read receipts", async () => {
      queryClient.setQueryData(queryKeys.serverInfo, fakeServerInfo({}, { capabilities: [] }));
      render(<MessageTimeline />);
      await wait(1);
      expect(ticks()).toEqual(["Sent", null, "Sent", "Sent"]);
      expect(callsTo(requestMock, "query DirectReadReceipt")).toEqual([]);
    });

    it("are not shown in a group or a channel", async () => {
      for (const conversationType of [ConversationTypeEnum.GROUP, ConversationTypeEnum.CHANNEL]) {
        dmRequest.conversation = makeConversation({
          id: "conv-1",
          conversationType,
          memberIds: ["me", "bob"],
        });
        const { unmount } = render(<MessageTimeline />);
        await wait(1);
        expect(ticks()).toEqual([null, null, null, null]);
        unmount();
      }
    });
  });
});
