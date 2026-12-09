import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
vi.mock("../../updater/api/serverCapabilities", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../updater/api/serverCapabilities")>()),
  messageReadDocument: (documents: { plain: unknown }) => Promise.resolve(documents.plain),
}));

import { queryKeys } from "../../../core/query/keys";
import type { MessageItem, MessagesPage } from "../../../core/types/messages";
import { messageOutsideTimeline, messagesAround, olderMessages, quoteOf } from "./cloudMessages";

const WS = "ws-1";
const CONV = "conv-1";

function message(id: string, minute: number, extra: Partial<MessageItem> = {}): MessageItem {
  return {
    id,
    serverId: WS,
    conversationId: CONV,
    authorId: `u-${id}`,
    author: { id: `u-${id}`, username: `user${id}`, displayName: `Name ${id}`, avatarUrl: null },
    text: `text ${id}`,
    hasAttachments: false,
    isPinned: false,
    mentionedUserIds: [],
    forwardedFromMessageId: null,
    forwardedFrom: null,
    isDeleted: false,
    sentAt: `2026-12-09T10:${String(minute).padStart(2, "0")}:00Z`,
    reactions: [],
    ...extra,
  } as MessageItem;
}

function pageOf(items: MessageItem[], hasNext: boolean): MessagesPage {
  return {
    items,
    next: hasNext ? { sentAt: items[0].sentAt, messageId: items[0].id } : null,
    prev: null,
    pageInfo: { hasNext, hasPrev: false },
  };
}

/** A cached timeline of two pages: m1-m5 (older) and m6-m10 (newest). */
function cachedClient(extra: Partial<Record<string, Partial<MessageItem>>> = {}): QueryClient {
  const qc = new QueryClient();
  const all = Array.from({ length: 10 }, (_, i) =>
    message(`m${i + 1}`, i + 1, extra[`m${i + 1}`] ?? {}),
  );
  qc.setQueryData(queryKeys.messages(WS, CONV), {
    pages: [pageOf(all.slice(5), true), pageOf(all.slice(0, 5), true)],
    pageParams: [null, { sentAt: all[5].sentAt, messageId: "m6" }],
  });
  return qc;
}

afterEach(() => {
  requestMock.mockReset();
});

describe("messagesAround", () => {
  it("returns a cached message and the ones before it, oldest first", () => {
    const around = messagesAround(cachedClient(), WS, CONV, "m7", 5);
    expect(around?.messages.map((m) => m.id)).toEqual(["m3", "m4", "m5", "m6", "m7"]);
    expect(around?.hasOlder).toBe(true);
  });

  it("returns the last messages without one", () => {
    const around = messagesAround(cachedClient(), WS, CONV, null, 3);
    expect(around?.messages.map((m) => m.id)).toEqual(["m8", "m9", "m10"]);
  });

  it("skips deleted messages", () => {
    const qc = cachedClient({ m9: { isDeleted: true } });
    expect(messagesAround(qc, WS, CONV, null, 3)?.messages.map((m) => m.id)).toEqual([
      "m7",
      "m8",
      "m10",
    ]);
  });

  it("finds nothing for a message the timeline doesn't hold", () => {
    expect(messagesAround(cachedClient(), WS, CONV, "reply-1", 5)).toBeNull();
    expect(messagesAround(new QueryClient(), WS, CONV, null, 5)).toBeNull();
  });
});

describe("messageOutsideTimeline", () => {
  it("gives the single message from a cached thread", async () => {
    const qc = cachedClient();
    const reply = message("reply-1", 30, { threadId: "t1" });
    qc.setQueryData(queryKeys.threadMessages(WS, CONV, "t1"), {
      items: [reply],
      pageInfo: { hasNext: false, hasPrev: false },
    });
    expect(messagesAround(qc, WS, CONV, "reply-1", 5)).toBeNull();
    expect(await messageOutsideTimeline(qc, WS, CONV, "reply-1")).toEqual(reply);
    expect(await messageOutsideTimeline(qc, WS, CONV, "gone")).toBeNull();
  });
});

describe("olderMessages", () => {
  it("asks for the messages older than the cursor, as the timeline does", async () => {
    requestMock.mockResolvedValue({
      messages: pageOf([message("m0", 0), message("m00", 0, { isDeleted: true })], true),
    });
    const before = message("m1", 1);
    const older = await olderMessages(WS, CONV, before, 10);
    expect(requestMock).toHaveBeenCalledWith(expect.anything(), {
      serverId: WS,
      conversationId: CONV,
      dir: "AFTER",
      limit: 10,
      includeDeleted: false,
      cursor: { sentAt: before.sentAt, messageId: "m1" },
    });
    expect(older.messages.map((m) => m.id)).toEqual(["m0"]);
    expect(older.hasOlder).toBe(true);
  });
});

describe("quoteOf", () => {
  it("names the author and the mentioned members, and notes attachments", () => {
    const qc = new QueryClient();
    qc.setQueryData(queryKeys.serverMembers(WS), [
      { userId: "u-m1", username: "anna", displayName: "Anna K" },
      { userId: "u-2", username: "petr", displayName: null },
    ]);
    const quote = quoteOf(
      qc,
      WS,
      message("m1", 1, { text: "ask <@u-2> and <@u-9>\n  keep  this", hasAttachments: true }),
    );
    expect(quote).toMatchObject({
      author: "Anna K",
      authorId: "u-m1",
      text: "ask @petr and @member\n  keep  this (with attachments)",
    });
    expect(quoteOf(qc, WS, message("m2", 2, { text: " ", hasAttachments: true })).text).toBe(
      "(attachments only)",
    );
    expect(quoteOf(qc, WS, message("m3", 3, { author: null })).author).toBe("Former member");
  });
});
