import type { MessageItem } from "../../../core/types/messages";
import { isPlaceholder, isTimelineNotice, type TimelineMessage } from "../../e2ee/utils/timeline";

/** Whether the timeline shows a stand-in for `message` rather than what it says. */
function isHidden(message: MessageItem, revealed: ReadonlySet<string>): boolean {
  return (
    isPlaceholder(message) ||
    (Boolean(message.encryption) && !message.e2ee) ||
    message.e2ee?.status === "invalid" ||
    (message.flagged === true && !revealed.has(message.id))
  );
}

/** Whether a decrypted message's sender is not matched to a member yet, so it may be anyone's. */
function hasUnknownSender(message: MessageItem): boolean {
  return (
    message.e2ee?.status === "decrypted" && message.e2ee.senderPrincipalId === message.authorId
  );
}

/**
 * The message a read receipt may go up to: the newest one from the other person. Notice lines,
 * deleted messages and the viewer's own are passed over. There is none, whatever older messages
 * say, while the newest one is not shown as written: it cannot be decrypted or verified, or the
 * cover of a flagged message is on it. The line that stands for unreadable messages counts as
 * one, since it does not say who wrote them.
 *
 * @param items - The timeline, oldest first.
 * @param viewerId - The signed-in person; nothing is known to be from someone else without it.
 * @param revealed - The flagged messages the viewer uncovered.
 */
export function receiptTarget(
  items: readonly TimelineMessage[],
  viewerId: string | undefined,
  revealed: ReadonlySet<string>,
): TimelineMessage | null {
  if (!viewerId) return null;
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!;
    if (item.e2eeNotice?.kind === "earlier") return null;
    if (isTimelineNotice(item) || item.isDeleted || item.authorId === viewerId) continue;
    return isHidden(item, revealed) || hasUnknownSender(item) ? null : item;
  }
  return null;
}
