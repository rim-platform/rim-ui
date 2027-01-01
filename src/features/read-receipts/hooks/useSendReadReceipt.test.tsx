import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
const receiptAllowed = vi.hoisted(() => vi.fn());
vi.mock("../api/receiptAllowed", () => ({ receiptAllowed }));

import { queryKeys } from "../../../core/query/keys";
import { queryClient } from "../../../core/query/queryClient";
import { fakeServerInfo } from "../../../test/serverInfo";
import { OwnWindowContext } from "../../../shared/ui/ownWindow";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { callsTo, routeRequests } from "../../conversations/__fixtures__/conversations";
import { useUnreadStore } from "../../conversations/state/useUnreadStore";
import type { TimelineMessage } from "../../e2ee/utils/timeline";
import { useFlagRevealStore } from "../../messages/state/useFlagRevealStore";
import { useMessageDisplaySettingsStore } from "../../messages/state/useMessageDisplaySettingsStore";
import { READ_RECEIPTS } from "../../updater/api/serverCapabilities";
import { at, e2ee, encryptionNotice, ENCRYPTION, message } from "../__fixtures__/messages";
import type { ReadReceiptsChoice } from "../api/readReceipts";
import { RECEIPT_DELAY_MS, useSendReadReceipt } from "./useSendReadReceipt";

interface Props {
  conversationId: string;
  items: TimelineMessage[];
  isLensActive: boolean;
  enabled: boolean;
}

const screenState = { shown: true };
const page = { visible: true, focused: true };
/** What the person's own server answers for `readReceipts`; an error when it throws. */
let answerChoice: () => boolean | null;
/** What the host does with `sendReadReceipt`. */
let answerSend: () => unknown;

function seedReceipt(myReadUpTo: string | null, conversationId = "conv-1") {
  queryClient.setQueryData(queryKeys.directReadReceipt("ws-1", conversationId), {
    peerReadUpTo: null,
    myReadUpTo,
  });
}

function setChoice(choice: ReadReceiptsChoice | undefined) {
  if (choice === undefined) queryClient.removeQueries({ queryKey: queryKeys.myReadReceipts });
  else queryClient.setQueryData(queryKeys.myReadReceipts, choice);
}

function renderSender(overrides: Partial<Props> = {}, smallWindow?: Window) {
  const initialProps: Props = {
    conversationId: "conv-1",
    items: [message(0), message(1)],
    isLensActive: false,
    enabled: true,
    ...overrides,
  };
  const view = renderHook(
    (props: Props) =>
      useSendReadReceipt({
        workspaceId: "ws-1",
        currentUserId: "me",
        peerUserId: "bob",
        isOnScreen: () => screenState.shown,
        ...props,
      }),
    {
      initialProps,
      wrapper: ({ children }: { children: ReactNode }) => (
        <OwnWindowContext.Provider
          value={smallWindow ? { id: "small-1", win: smallWindow } : { id: null, win: window }}
        >
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        </OwnWindowContext.Provider>
      ),
    },
  );
  let props = initialProps;
  return {
    ...view,
    /** Renders again with only `changed` different. */
    change(changed: Partial<Props>) {
      props = { ...props, ...changed };
      view.rerender(props);
    },
  };
}

/** The input of every receipt sent. */
function sent(): { workspaceId: string; conversationId: string; readUpTo: string }[] {
  return callsTo(requestMock, "mutation SendReadReceipt").map(
    (variables) => variables.input as ReturnType<typeof sent>[number],
  );
}

/** How far each receipt sent reads. */
function sentUpTo(): string[] {
  return sent().map((input) => input.readUpTo);
}

async function wait(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

/** Nothing goes out for several seconds. */
async function expectWaiting() {
  await wait(RECEIPT_DELAY_MS * 4);
  expect(sent()).toEqual([]);
}

/**
 * With nothing sent so far and only the condition just changed, a receipt up to `readUpTo` goes
 * out by itself, and not before a full second.
 */
async function expectSentAfterFullSecond(readUpTo: string) {
  await wait(RECEIPT_DELAY_MS - 1);
  expect(sent()).toEqual([]);
  await wait(RECEIPT_DELAY_MS + 1);
  expect(sentUpTo()).toEqual([readUpTo]);
}

beforeEach(() => {
  vi.useFakeTimers();
  requestMock.mockReset();
  answerChoice = () => true;
  answerSend = () => ({ sendReadReceipt: true });
  routeRequests(requestMock, {
    "query MyReadReceipts": () => ({ myDmSettings: { readReceipts: answerChoice() } }),
    "mutation SendReadReceipt": () => answerSend(),
  });
  receiptAllowed.mockReset();
  receiptAllowed.mockResolvedValue(true);
  queryClient.clear();
  queryClient.setQueryData(
    queryKeys.serverInfo,
    fakeServerInfo({}, { capabilities: [READ_RECEIPTS] }),
  );
  setChoice("on");
  seedReceipt(null);
  screenState.shown = true;
  page.visible = true;
  page.focused = true;
  vi.spyOn(document, "hasFocus").mockImplementation(() => page.focused);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() =>
    page.visible ? "visible" : "hidden",
  );
  useAuthStore.setState({ session: { userId: "me" } });
  useUnreadStore.setState({
    counts: {},
    spaceOf: {},
    markers: {},
    held: {},
    countSources: { "ws-1": "markers" },
  });
  useMessageDisplaySettingsStore.setState({ markReadByHand: false });
  useFlagRevealStore.setState({ revealed: new Set() });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("useSendReadReceipt: by staying", () => {
  it("sends up to the newest message after a full second, with nothing unread", async () => {
    renderSender();
    await wait(RECEIPT_DELAY_MS - 1);
    expect(sent()).toEqual([]);
    await wait(1);
    expect(sent()).toEqual([{ workspaceId: "ws-1", conversationId: "conv-1", readUpTo: at(1) }]);
  });

  it("sends once for a message, and moves the cached receipt", async () => {
    const { change, result } = renderSender();
    await wait(RECEIPT_DELAY_MS);
    expect(queryClient.getQueryData(queryKeys.directReadReceipt("ws-1", "conv-1"))).toEqual({
      peerReadUpTo: null,
      myReadUpTo: at(1),
    });

    change({ items: [message(0), message(1), message(2, { authorId: "me" })] });
    act(() => result.current.onScrollPosition(true));
    act(() => void window.dispatchEvent(new Event("focus")));
    await wait(RECEIPT_DELAY_MS * 4);
    expect(sentUpTo()).toEqual([at(1)]);

    change({ items: [message(0), message(1), message(3)] });
    await wait(RECEIPT_DELAY_MS);
    expect(sentUpTo()).toEqual([at(1), at(3)]);
  });

  it("does not repeat what another device already sent", async () => {
    seedReceipt(at(1));
    const { change } = renderSender();
    await expectWaiting();
    change({ items: [message(0), message(1), message(2)] });
    await expectSentAfterFullSecond(at(2));
  });

  it("covers what was newest when the second started, then the message that arrived in it", async () => {
    const { change } = renderSender();
    await wait(900);
    change({ items: [message(0), message(1), message(2)] });
    await wait(100);
    expect(sentUpTo()).toEqual([at(1)]);
    await wait(RECEIPT_DELAY_MS - 1);
    expect(sentUpTo()).toEqual([at(1)]);
    await wait(1);
    expect(sentUpTo()).toEqual([at(1), at(2)]);
  });

  it("waits while the window is visible without focus, and sends once it has it", async () => {
    page.focused = false;
    renderSender();
    await expectWaiting();
    page.focused = true;
    act(() => void window.dispatchEvent(new Event("focus")));
    await expectSentAfterFullSecond(at(1));
  });

  it("goes by the focus of the small window the chat is in, not by the main one's", async () => {
    const frame = document.body.appendChild(document.createElement("iframe"));
    const small = frame.contentWindow!;
    const own = { focused: false };
    vi.spyOn(small.document, "hasFocus").mockImplementation(() => own.focused);
    vi.spyOn(small.document, "visibilityState", "get").mockReturnValue("visible");
    const { unmount } = renderSender({}, small);
    act(() => void window.dispatchEvent(new Event("focus")));
    await expectWaiting();

    page.focused = false;
    own.focused = true;
    act(() => void small.dispatchEvent(new Event("focus")));
    await wait(900);
    act(() => void window.dispatchEvent(new Event("blur")));
    await wait(100);
    expect(sentUpTo()).toEqual([at(1)]);
    unmount();
    frame.remove();
  });

  it("starts over when the window loses focus just before the second ends", async () => {
    renderSender();
    await wait(900);
    page.focused = false;
    act(() => void window.dispatchEvent(new Event("blur")));
    page.focused = true;
    await wait(RECEIPT_DELAY_MS * 3);
    expect(sent()).toEqual([]);
    act(() => void window.dispatchEvent(new Event("focus")));
    await expectSentAfterFullSecond(at(1));
  });

  it("starts over when the page was hidden", async () => {
    renderSender();
    await wait(900);
    page.visible = false;
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await expectWaiting();
    page.visible = true;
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await expectSentAfterFullSecond(at(1));
  });

  it("sends nothing under a lens", async () => {
    const { change } = renderSender({ isLensActive: true });
    await expectWaiting();
    change({ isLensActive: false });
    await expectSentAfterFullSecond(at(1));
  });

  it("sends nothing while not enabled, as with an undecided request", async () => {
    const { change } = renderSender({ enabled: false });
    await expectWaiting();
    change({ enabled: true });
    await expectSentAfterFullSecond(at(1));
  });

  it("never sends on leaving the conversation or closing the timeline", async () => {
    const { change, unmount } = renderSender();
    seedReceipt(at(5), "conv-2");
    await wait(900);
    change({ conversationId: "conv-2" });
    await expectWaiting();

    change({ conversationId: "conv-1" });
    await wait(900);
    unmount();
    await expectWaiting();
  });

  it.each(["", "not a time"])("takes no message sent at %j for due", async (sentAt) => {
    const { change } = renderSender({ items: [message(1, { sentAt })] });
    await expectWaiting();
    change({ items: [message(1)] });
    await expectSentAfterFullSecond(at(1));
  });
});

describe("useSendReadReceipt: the person's choice", () => {
  it.each<ReadReceiptsChoice>(["off", "unanswered", "unsupported"])(
    "sends nothing for %s, and a second after it turns on",
    async (choice) => {
      setChoice(choice);
      const { result } = renderSender();
      act(() => result.current.onScrollPosition(true));
      await expectWaiting();
      act(() => setChoice("on"));
      await wait(0);
      await expectSentAfterFullSecond(at(1));
    },
  );

  it("sends nothing when the choice cannot be read", async () => {
    setChoice(undefined);
    answerChoice = () => {
      throw new Error("unreachable");
    };
    renderSender();
    await expectWaiting();
  });

  it("reads the choice again before sending, so turning it off elsewhere counts", async () => {
    await wait(0);
    queryClient.setQueryData(queryKeys.myReadReceipts, "on", { updatedAt: Date.now() - 30_000 });
    answerChoice = () => false;
    renderSender();
    await expectWaiting();
    expect(callsTo(requestMock, "query MyReadReceipts")).toHaveLength(1);
    expect(queryClient.getQueryData(queryKeys.myReadReceipts)).toBe("off");
  });

  it("sends with an old choice that still stands", async () => {
    queryClient.setQueryData(queryKeys.myReadReceipts, "on", { updatedAt: Date.now() - 30_000 });
    renderSender();
    await expectSentAfterFullSecond(at(1));
    expect(callsTo(requestMock, "query MyReadReceipts")).toHaveLength(1);
  });

  it("sends nothing, and does not keep trying, when the last read of it fails", async () => {
    queryClient.setQueryData(queryKeys.myReadReceipts, "on", { updatedAt: Date.now() - 30_000 });
    answerChoice = () => {
      throw new Error("unreachable");
    };
    renderSender();
    await expectWaiting();
    const reads = callsTo(requestMock, "query MyReadReceipts").length;
    await expectWaiting();
    expect(callsTo(requestMock, "query MyReadReceipts")).toHaveLength(reads);
  });
});

describe("useSendReadReceipt: requests, blocks and failures", () => {
  it("sends nothing the person's requests and blocks do not allow, until the next occasion", async () => {
    receiptAllowed.mockResolvedValue(false);
    renderSender();
    await expectWaiting();
    expect(receiptAllowed).toHaveBeenCalledTimes(1);
    expect(receiptAllowed).toHaveBeenCalledWith("ws-1", "conv-1", "bob");

    receiptAllowed.mockResolvedValue(true);
    act(() => void window.dispatchEvent(new Event("focus")));
    await expectSentAfterFullSecond(at(1));
  });

  it("does not repeat a failed send by itself; the next occasion tries again", async () => {
    answerSend = () => {
      throw new Error("unreachable");
    };
    const { result } = renderSender();
    await wait(RECEIPT_DELAY_MS * 5);
    expect(sentUpTo()).toEqual([at(1)]);

    answerSend = () => ({ sendReadReceipt: true });
    act(() => result.current.onScrollPosition(true));
    await wait(RECEIPT_DELAY_MS);
    expect(sentUpTo()).toEqual([at(1), at(1)]);
  });

  it("has one receipt on its way at a time, and sends the newer one after it", async () => {
    let settle: (answer: unknown) => void = () => {};
    answerSend = () => new Promise((resolve) => (settle = resolve));
    const { change } = renderSender();
    await wait(RECEIPT_DELAY_MS);
    expect(sentUpTo()).toEqual([at(1)]);

    change({ items: [message(0), message(1), message(2)] });
    await wait(RECEIPT_DELAY_MS * 4);
    expect(sentUpTo()).toEqual([at(1)]);

    settle({ sendReadReceipt: true });
    await wait(RECEIPT_DELAY_MS);
    expect(sentUpTo()).toEqual([at(1), at(2)]);
  });

  it("finishes a receipt whose second had passed when the conversation is left", async () => {
    let allow: (allowed: boolean) => void = () => {};
    receiptAllowed.mockImplementation(() => new Promise((resolve) => (allow = resolve)));
    const { change } = renderSender();
    await wait(RECEIPT_DELAY_MS);
    change({ conversationId: "conv-2", items: [] });
    allow(true);
    await wait(0);
    expect(sent()).toEqual([{ workspaceId: "ws-1", conversationId: "conv-1", readUpTo: at(1) }]);
  });

  it.each([
    ["another account", "someone-else", []],
    ["the same account", "me", [at(1)]],
  ])("finishes only as the person who read: %s", async (_name, userId, expected) => {
    let allow: (allowed: boolean) => void = () => {};
    receiptAllowed.mockImplementation(() => new Promise((resolve) => (allow = resolve)));
    renderSender();
    await wait(RECEIPT_DELAY_MS);
    act(() => useAuthStore.setState({ session: { userId } }));
    allow(true);
    await wait(0);
    expect(sentUpTo()).toEqual(expected);
  });
});

describe("useSendReadReceipt: waits that end by themselves", () => {
  it("the end of the timeline not on screen", async () => {
    screenState.shown = false;
    renderSender();
    await expectWaiting();
    await wait(300);
    screenState.shown = true;
    await expectSentAfterFullSecond(at(1));
  });

  it("the end of the timeline covered when the second ends", async () => {
    renderSender();
    await wait(500);
    screenState.shown = false;
    await expectWaiting();
    screenState.shown = true;
    await expectSentAfterFullSecond(at(1));
  });

  it("a scroll away and back spoils the second it falls in", async () => {
    const { result } = renderSender();
    await wait(500);
    act(() => result.current.onScrollPosition(false));
    await wait(400);
    act(() => result.current.onScrollPosition(true));
    await expectSentAfterFullSecond(at(1));
  });

  it("a scroll away spoils only its own second: the end coming back needs no scroll", async () => {
    const { result } = renderSender();
    await wait(500);
    act(() => result.current.onScrollPosition(false));
    await wait(500);
    expect(sent()).toEqual([]);
    await expectSentAfterFullSecond(at(1));
  });

  it("a conversation just marked unread", async () => {
    useUnreadStore.setState({ held: { "conv-1": true } });
    renderSender();
    await expectWaiting();
    act(() => useUnreadStore.getState().clearHeld("conv-1"));
    await expectSentAfterFullSecond(at(1));
  });

  it("marking unread during the second", async () => {
    renderSender();
    await wait(900);
    act(() => useUnreadStore.getState().setHeld("conv-1"));
    await expectWaiting();
  });

  it("marking unread and read again within the second spoils it", async () => {
    renderSender();
    await wait(400);
    act(() => useUnreadStore.getState().setHeld("conv-1"));
    await wait(400);
    act(() => useUnreadStore.getState().clearHeld("conv-1"));
    await expectSentAfterFullSecond(at(1));
  });

  it("Only when I mark it read", async () => {
    useMessageDisplaySettingsStore.setState({ markReadByHand: true });
    renderSender();
    await expectWaiting();
    act(() => useMessageDisplaySettingsStore.setState({ markReadByHand: false }));
    await expectSentAfterFullSecond(at(1));
  });

  it("Only when I mark it read, with the unread counts not loaded", async () => {
    useMessageDisplaySettingsStore.setState({ markReadByHand: true });
    useUnreadStore.setState({ countSources: {} });
    renderSender();
    await expectWaiting();
    act(() => useUnreadStore.setState({ countSources: { "ws-1": "plain" } }));
    await expectSentAfterFullSecond(at(1));
  });

  it("goes on once the counts say the conversation is marked by hand", async () => {
    useMessageDisplaySettingsStore.setState({ markReadByHand: true });
    useUnreadStore.setState({ countSources: {} });
    renderSender();
    await expectWaiting();
    act(() => useUnreadStore.setState({ countSources: { "ws-1": "markers" } }));
    await expectWaiting();
  });

  it("does not wait for the counts without that setting", async () => {
    useUnreadStore.setState({ countSources: {} });
    renderSender();
    await expectSentAfterFullSecond(at(1));
  });

  const older = message(0);
  it.each<[string, TimelineMessage, TimelineMessage]>([
    [
      "the line for unreadable messages",
      encryptionNotice(2, { kind: "earlier", count: 1 }),
      message(2, e2ee("decrypted")),
    ],
    ["an undecryptable message", message(2, e2ee("undecryptable")), message(2, e2ee("decrypted"))],
    [
      "a message not decrypted yet",
      message(2, { encryption: ENCRYPTION }),
      message(2, { encryption: ENCRYPTION, ...e2ee("decrypted") }),
    ],
    ["an unverified message", message(2, e2ee("invalid")), message(2, e2ee("decrypted"))],
    ["a flag", message(2, { flagged: true }), message(2, { flagged: false })],
  ])("%s", async (_name, hidden, shown) => {
    const { change } = renderSender({ items: [older, hidden] });
    await expectWaiting();
    change({ items: [older, shown] });
    await expectSentAfterFullSecond(at(2));
  });

  it("the cover of a flagged message", async () => {
    renderSender({ items: [older, message(2, { flagged: true })] });
    await expectWaiting();
    act(() => useFlagRevealStore.getState().toggleRevealed("m-2"));
    await expectSentAfterFullSecond(at(2));
  });

  it("starts over when the cover is put back during the second", async () => {
    renderSender({ items: [older, message(2, { flagged: true })] });
    act(() => useFlagRevealStore.getState().toggleRevealed("m-2"));
    await wait(900);
    act(() => useFlagRevealStore.getState().toggleRevealed("m-2"));
    await expectWaiting();
    act(() => useFlagRevealStore.getState().toggleRevealed("m-2"));
    await expectSentAfterFullSecond(at(2));
  });

  it.each<[string, TimelineMessage]>([
    ["undecryptable", message(2, e2ee("undecryptable"))],
    ["unverified", message(2, e2ee("invalid"))],
    ["covered", message(2, { flagged: true })],
  ])("a later readable message covers an %s one", async (_name, hidden) => {
    const { change } = renderSender({ items: [older, hidden] });
    await expectWaiting();
    change({ items: [older, hidden, message(3)] });
    await expectSentAfterFullSecond(at(3));
  });

  it("an unreadable message arriving in the second stops it", async () => {
    const { change } = renderSender({ items: [older] });
    await wait(900);
    change({ items: [older, message(2, e2ee("undecryptable"))] });
    await expectWaiting();
  });

  it.each<[string, Partial<TimelineMessage>]>([
    ["unencrypted", {}],
    ["decrypted", { encryption: ENCRYPTION, ...e2ee("decrypted") }],
  ])("does not wait for a message with only an image: %s", async (_name, state) => {
    renderSender({ items: [older, message(2, { text: "", hasAttachments: true, ...state })] });
    await expectSentAfterFullSecond(at(2));
  });

  it("runs one timer while it waits, and none with nothing due", async () => {
    const running = () => vi.getTimerCount();
    seedReceipt(at(9));
    const { change, result } = renderSender();
    await wait(0);
    const idle = running();
    screenState.shown = false;
    change({ items: [message(10)] });
    act(() => {
      result.current.onScrollPosition(true);
      window.dispatchEvent(new Event("focus"));
    });
    expect(running()).toBe(idle + 1);
    await wait(RECEIPT_DELAY_MS * 3);
    expect(running()).toBe(idle + 1);
    screenState.shown = true;
    await wait(RECEIPT_DELAY_MS * 2);
    expect(sentUpTo()).toEqual([at(10)]);
    expect(running()).toBe(idle);
  });
});

describe("useSendReadReceipt: Mark as read on the line", () => {
  async function press(result: { current: ReturnType<typeof useSendReadReceipt> }) {
    act(() => result.current.sendNow());
    await wait(0);
  }

  it.each([
    ["the end of the timeline not on screen", () => void (screenState.shown = false)],
    ["marking by hand", () => useMessageDisplaySettingsStore.setState({ markReadByHand: true })],
    [
      "the unread counts not loaded",
      () => {
        useMessageDisplaySettingsStore.setState({ markReadByHand: true });
        useUnreadStore.setState({ countSources: {} });
      },
    ],
  ])("sends at once with %s", async (_name, arrange) => {
    arrange();
    const { result } = renderSender();
    await expectWaiting();
    await press(result);
    expect(sentUpTo()).toEqual([at(1)]);
  });

  it.each<[string, TimelineMessage]>([
    ["the line for unreadable messages", encryptionNotice(2, { kind: "earlier", count: 1 })],
    ["an undecryptable message", message(2, e2ee("undecryptable"))],
    ["a message not decrypted yet", message(2, { encryption: ENCRYPTION })],
    ["an unverified message", message(2, e2ee("invalid"))],
    ["a covered message", message(2, { flagged: true })],
  ])("sends nothing for %s", async (_name, hidden) => {
    const { result, change } = renderSender({ items: [message(0), hidden] });
    await press(result);
    expect(sent()).toEqual([]);
    change({ items: [message(0), message(2)] });
    await press(result);
    expect(sentUpTo()).toEqual([at(2)]);
  });

  it("sends nothing under a lens, while not enabled, or when it is off", async () => {
    const { result, change } = renderSender({ isLensActive: true });
    await press(result);
    change({ isLensActive: false, enabled: false });
    await press(result);
    act(() => setChoice("off"));
    change({ enabled: true });
    await press(result);
    expect(sent()).toEqual([]);

    act(() => setChoice("on"));
    await press(result);
    expect(sentUpTo()).toEqual([at(1)]);
  });

  it("starts no second receipt while one is on its way", async () => {
    let settle: (answer: unknown) => void = () => {};
    answerSend = () => new Promise((resolve) => (settle = resolve));
    screenState.shown = false;
    const { result, change } = renderSender();
    await press(result);
    change({ items: [message(0), message(1), message(2)] });
    await press(result);
    expect(sentUpTo()).toEqual([at(1)]);

    settle({ sendReadReceipt: true });
    await wait(0);
    await press(result);
    expect(sentUpTo()).toEqual([at(1), at(2)]);
  });

  it("asks about requests and blocks too", async () => {
    receiptAllowed.mockResolvedValue(false);
    const { result } = renderSender();
    await press(result);
    expect(sent()).toEqual([]);
    receiptAllowed.mockResolvedValue(true);
    await press(result);
    expect(sentUpTo()).toEqual([at(1)]);
  });
});
