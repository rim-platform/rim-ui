import { useCallback } from "react";

import { isAfter } from "../../../shared/utils/timestamps";
import type { MessageTicksView } from "../../messages/components/message-item/types";
import { useMyReadReceipts } from "../api/readReceipts";

interface UseMessageTicksOptions {
  viewerId: string | undefined;
  /** The other member of the open direct conversation; none in any other conversation. */
  peerUserId: string | undefined;
  /** What the viewer calls them; empty while it is not known. */
  peerName: string;
  /** How far they have read, when the conversation's host knows. */
  peerReadUpTo: string | null | undefined;
}

/**
 * The ticks of a direct conversation's messages: on each one the viewer sent, `read` up to where
 * the other person has read, else `sent`. Who does not send receipts sees none either, so theirs
 * all stay `sent`.
 *
 * @returns Gives a message's ticks, or `null` for a message that has none.
 */
export function useMessageTicks({
  viewerId,
  peerUserId,
  peerName,
  peerReadUpTo,
}: UseMessageTicksOptions) {
  const { data: choice } = useMyReadReceipts();
  const readUpTo = choice === "on" ? peerReadUpTo : null;
  const hasTicks = peerUserId !== undefined && peerUserId !== viewerId;
  return useCallback(
    (message: { authorId: string; sentAt: string }): MessageTicksView | null => {
      if (!hasTicks || message.authorId !== viewerId) return null;
      const read = Boolean(readUpTo) && !isAfter(message.sentAt, readUpTo!);
      return { state: read ? "read" : "sent", reader: peerName };
    },
    [hasTicks, viewerId, readUpTo, peerName],
  );
}
