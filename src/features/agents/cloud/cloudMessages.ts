/**
 * The channel messages a cloud task quotes: read from the timeline this app holds, and older
 * ones from the server, as the person asks for them.
 */

import type { InfiniteData, QueryClient } from "@tanstack/react-query";

import { queryKeys } from "../../../core/query/keys";
import type { MessageCursor, MessageItem, MessagesPage } from "../../../core/types/messages";
import { currentCacheAccount, readCachedMessage } from "../../messages/api/messageCache";
import { fetchMessagesPage } from "../../messages/api/useMessages";
import { authorNameOf } from "../../messages/hooks/useMessageMembers";
import { cachedMember, mentionedMemberName } from "../../workspaces/api/memberName";
import type { QuotedMessage } from "./cloudPrompt";

/** The most messages a cloud task quotes, in all. */
export const QUOTED_LIMIT = 50;

/** How many messages a task from a message starts with: it and the four before it. */
export const FROM_MESSAGE_COUNT = 5;

/** How many messages a task from a channel starts with. */
export const FROM_CHANNEL_COUNT = 10;

/** How many more messages "Add earlier messages" loads. */
export const EARLIER_COUNT = 10;

/** A quoted message, with whose it is. */
export interface CloudQuote extends QuotedMessage {
  authorId: string;
}

/** A complete mention token, `<@id>`. */
const MENTION_TOKEN = /<@([\w-]+)>/gu;

/** The messages of a conversation's cached timeline, oldest first, deleted ones included. */
function cachedTimeline(
  queryClient: QueryClient,
  workspaceId: string,
  conversationId: string,
): { items: MessageItem[]; hasOlder: boolean } | null {
  const data = queryClient.getQueryData<InfiniteData<MessagesPage, MessageCursor | null>>(
    queryKeys.messages(workspaceId, conversationId),
  );
  if (!data || data.pages.length === 0) return null;
  // The first page is the newest; each page's items are oldest first.
  const items = [...data.pages].reverse().flatMap((page) => page.items);
  const oldest = data.pages[data.pages.length - 1];
  return { items, hasOlder: oldest.pageInfo.hasNext && oldest.next !== null };
}

/** What {@link messagesAround} found in the cached timeline. */
export interface CachedWindow {
  /** The messages, oldest first, without deleted ones. */
  messages: MessageItem[];
  /** Whether older messages than these exist, in the cache or on the server. */
  hasOlder: boolean;
}

/**
 * Reads the quoted messages from the conversation's cached timeline: with `messageId`, that
 * message and the `count - 1` before it; without, the last `count`. Deleted messages are skipped.
 *
 * @returns The messages oldest first, or `null` when the timeline isn't cached or doesn't hold
 *   `messageId`.
 */
export function messagesAround(
  queryClient: QueryClient,
  workspaceId: string,
  conversationId: string,
  messageId: string | null,
  count: number,
): CachedWindow | null {
  const timeline = cachedTimeline(queryClient, workspaceId, conversationId);
  if (!timeline) return null;
  const live = timeline.items.filter((item) => !item.isDeleted);
  const end =
    messageId === null ? live.length : live.findIndex((item) => item.id === messageId) + 1;
  if (end === 0) return null;
  const start = Math.max(0, end - count);
  return { messages: live.slice(start, end), hasOlder: start > 0 || timeline.hasOlder };
}

/**
 * Fetches the messages before `before` from the server, with the request the timeline makes.
 *
 * @returns Up to `count` messages oldest first, without deleted ones, and whether there are
 *   older ones still.
 */
export async function olderMessages(
  workspaceId: string,
  conversationId: string,
  before: MessageItem,
  count: number,
): Promise<{ messages: MessageItem[]; hasOlder: boolean }> {
  const page = await fetchMessagesPage(
    workspaceId,
    conversationId,
    { sentAt: before.sentAt, messageId: before.id },
    count,
  );
  return {
    messages: page.items.filter((item) => !item.isDeleted),
    hasOlder: page.pageInfo.hasNext,
  };
}

/**
 * A message outside the channel's cached timeline, such as a reply in a thread: from a cached
 * thread of the conversation, else from this device's message cache.
 *
 * @returns The message, or `null` when this app holds it nowhere.
 */
export async function messageOutsideTimeline(
  queryClient: QueryClient,
  workspaceId: string,
  conversationId: string,
  messageId: string,
): Promise<MessageItem | null> {
  const threads = queryClient.getQueriesData<{ items?: MessageItem[] }>({
    queryKey: ["threadMessages", workspaceId, conversationId],
  });
  for (const [, data] of threads) {
    const found = data?.items?.find((item) => item.id === messageId);
    if (found) return found.isDeleted ? null : found;
  }
  const account = currentCacheAccount();
  if (!account) return null;
  const stored = await readCachedMessage(account, messageId).catch(() => null);
  return stored && !stored.isDeleted ? stored : null;
}

/**
 * A message as a cloud task quotes it: the author's name as RIM shows it, and the text as
 * written with each mention token `<@id>` turned into `@name`, noting attachments.
 */
export function quoteOf(
  queryClient: QueryClient,
  workspaceId: string,
  message: MessageItem,
): CloudQuote {
  const member = cachedMember(queryClient, workspaceId, message.authorId) ?? {};
  const text = message.text.replace(
    MENTION_TOKEN,
    (_token, id: string) => `@${mentionedMemberName(queryClient, workspaceId, id) ?? "member"}`,
  );
  const withAttachments = message.hasAttachments
    ? text.trim() === ""
      ? "(attachments only)"
      : `${text} (with attachments)`
    : text;
  return {
    id: message.id,
    authorId: message.authorId,
    author: authorNameOf(message, member),
    sentAt: message.sentAt,
    text: withAttachments,
  };
}
