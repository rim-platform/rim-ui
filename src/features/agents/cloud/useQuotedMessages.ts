import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import type { MessageItem } from "../../../core/types/messages";
import { logger } from "../../../core/logger";
import { fetchMessagesPage } from "../../messages/api/useMessages";
import {
  EARLIER_COUNT,
  FROM_CHANNEL_COUNT,
  FROM_MESSAGE_COUNT,
  messageOutsideTimeline,
  messagesAround,
  olderMessages,
  quoteOf,
  QUOTED_LIMIT,
  type CloudQuote,
} from "./cloudMessages";
import type { SendToCloudSubject } from "./useSendToCloudStore";

/** The messages a cloud task quotes, and what the person can do with them. */
export interface QuotedMessages {
  /** The messages that go with the task, oldest first. */
  quotes: CloudQuote[];
  /** Whether the first messages are still being read. */
  loading: boolean;
  /** Whether "Add earlier messages" is offered. */
  canAddEarlier: boolean;
  /** Whether earlier messages are being fetched. */
  addingEarlier: boolean;
  /** Why the earlier messages could not be fetched, or `null`. */
  earlierError: string | null;
  addEarlier: () => void;
  remove: (id: string) => void;
}

interface Loaded {
  /** Every message read, removed ones too, oldest first. */
  messages: MessageItem[];
  /** Whether older messages exist than the oldest read. */
  hasOlder: boolean;
  /** Whether it is one message outside the channel's timeline, which has no earlier ones. */
  single: boolean;
}

const NOTHING: Loaded = { messages: [], hasOlder: false, single: true };

/**
 * Reads the messages a cloud task starts with: from a message, it and the four before it; from
 * a channel, the last ten. A message outside the channel's timeline, such as a thread reply, is
 * quoted alone. Earlier ones are added ten at a time, up to fifty in all.
 *
 * @param subject - The channel or message the task starts from, or `null` for none.
 */
export function useQuotedMessages(subject: SendToCloudSubject | null): QuotedMessages {
  const queryClient = useQueryClient();
  const [loaded, setLoaded] = useState<Loaded>(NOTHING);
  const [loading, setLoading] = useState(subject !== null);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [addingEarlier, setAddingEarlier] = useState(false);
  const [earlierError, setEarlierError] = useState<string | null>(null);

  useEffect(() => {
    if (!subject) return;
    let live = true;
    const { workspaceId, conversationId, messageId } = subject;
    const count = messageId === null ? FROM_CHANNEL_COUNT : FROM_MESSAGE_COUNT;
    const done = (next: Loaded) => {
      if (!live) return;
      setLoaded(next);
      setLoading(false);
    };
    const cached = messagesAround(queryClient, workspaceId, conversationId, messageId, count);
    if (cached) {
      done({ messages: cached.messages, hasOlder: cached.hasOlder, single: false });
    } else if (messageId !== null) {
      void messageOutsideTimeline(queryClient, workspaceId, conversationId, messageId).then(
        (message) => done({ messages: message ? [message] : [], hasOlder: false, single: true }),
      );
    } else {
      fetchMessagesPage(workspaceId, conversationId, null, count)
        .then((page) =>
          done({
            messages: page.items.filter((item) => !item.isDeleted),
            hasOlder: page.pageInfo.hasNext,
            single: false,
          }),
        )
        .catch((error: unknown) => {
          logger.warn("[RIM:agents] could not read the channel's latest messages", error);
          done(NOTHING);
        });
    }
    return () => {
      live = false;
    };
  }, [queryClient, subject]);

  const addEarlier = () => {
    const oldest = loaded.messages[0];
    if (!subject || !oldest || addingEarlier) return;
    const room = QUOTED_LIMIT - loaded.messages.length;
    if (room <= 0) return;
    setAddingEarlier(true);
    setEarlierError(null);
    olderMessages(
      subject.workspaceId,
      subject.conversationId,
      oldest,
      Math.min(EARLIER_COUNT, room),
    )
      .then(({ messages, hasOlder }) => {
        setLoaded((current) => {
          const known = new Set(current.messages.map((item) => item.id));
          const added = messages.filter((item) => !known.has(item.id));
          return { ...current, messages: [...added, ...current.messages], hasOlder };
        });
      })
      .catch((error: unknown) => {
        logger.warn("[RIM:agents] could not read earlier messages", error);
        setEarlierError("Couldn't load earlier messages.");
      })
      .finally(() => setAddingEarlier(false));
  };

  const quotes = loaded.messages
    .filter((message) => !removed.has(message.id))
    .map((message) => quoteOf(queryClient, subject?.workspaceId ?? "", message));

  return {
    quotes,
    loading,
    canAddEarlier:
      subject !== null &&
      !loaded.single &&
      loaded.hasOlder &&
      loaded.messages.length > 0 &&
      loaded.messages.length < QUOTED_LIMIT,
    addingEarlier,
    earlierError,
    addEarlier,
    remove: (id) => setRemoved((current) => new Set([...current, id])),
  };
}
