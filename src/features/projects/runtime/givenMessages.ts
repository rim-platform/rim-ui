/**
 * The messages a brief handed over, looked up again on this device to show the person which they
 * were. Reading them here is the person's own view, so it is not recorded as an agent's read.
 */

import { queryClient } from "../../../core/query/queryClient";
import { jumpToNotification } from "../../notifications/runtime/jumpToNotification";
import { parseRimReference } from "../../agents/runtime/askContext";
import { showConversation } from "../../conversations/hooks/useOpenConversation";
import type { BriefMessageRef } from "../state/useProjectsStore";

/** A message a brief handed over, as this device still has it. */
export interface GivenMessage {
  ref: BriefMessageRef;
  /** The author's name, the time and the first line, or `null` when it is no longer here. */
  shown: { author: string; sentAt: string; firstLine: string; threadId: string | null } | null;
}

/** The first line of `text` with words, or `""`. */
function firstLineOf(text: string): string {
  return (
    text
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line !== "") ?? ""
  );
}

/**
 * Looks up the messages a brief handed over in this device's message store.
 *
 * @returns Each in the brief's order; one not found, or not readable, has no `shown`.
 */
export async function lookUpGivenMessages(
  given: readonly BriefMessageRef[],
): Promise<GivenMessage[]> {
  const cache = (await import("../../plugins/chat/appMessageService")).chatCache();
  return Promise.all(
    given.map(async (ref): Promise<GivenMessage> => {
      const message = cache
        ? await cache
            .get(ref.workspaceId, ref.messageId, { encryptedAllowed: false, knownEncrypted: [] })
            .catch(() => null)
        : null;
      if (!message || message.conversationId !== ref.channelId) return { ref, shown: null };
      return {
        ref,
        shown: {
          author: message.author.displayName || "unknown",
          sentAt: message.sentAt,
          firstLine: firstLineOf(message.text),
          threadId: message.threadId,
        },
      };
    }),
  );
}

/** Opens a message in the app, in its thread when it is a reply, as a mention on Home does. */
export function openGivenMessage(ref: BriefMessageRef, threadId: string | null = null): void {
  void jumpToNotification(queryClient, {
    serverId: ref.workspaceId,
    conversationId: ref.channelId,
    messageId: ref.messageId,
    threadId,
  });
}

/** Whether `href` is a `rim://` link to a channel or a message. */
export function isRimLink(href: string): boolean {
  return parseRimReference(href) !== null;
}

/** Opens a `rim://` link's message, or its channel; anything else is left alone. */
export function openRimLink(href: string): void {
  const reference = parseRimReference(href);
  if (reference === null) return;
  if (reference.messageId === null) {
    showConversation(reference.conversationId, reference.workspaceId);
    return;
  }
  openGivenMessage({
    workspaceId: reference.workspaceId,
    channelId: reference.conversationId,
    messageId: reference.messageId,
  });
}
