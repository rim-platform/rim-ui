import { useCallback, useEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { logger } from "../../../core/logger";
import { queryKeys } from "../../../core/query/keys";
import { useOwnWindow } from "../../../shared/ui/ownWindow";
import { isAfter } from "../../../shared/utils/timestamps";
import { useUnreadStore } from "../../conversations/state/useUnreadStore";
import type { TimelineMessage } from "../../e2ee/utils/timeline";
import { marksByHand } from "../../messages/components/timeline/useMarkSeen";
import { useFlagRevealStore } from "../../messages/state/useFlagRevealStore";
import { useMessageDisplaySettingsStore } from "../../messages/state/useMessageDisplaySettingsStore";
import { viewerIdIn } from "../../workspaces/state/viewerId";
import {
  advanceReceipt,
  myReadReceiptsQuery,
  sendReadReceipt,
  useMyReadReceipts,
  type DirectReadReceiptView,
} from "../api/readReceipts";
import { receiptAllowed } from "../api/receiptAllowed";
import { receiptTarget } from "./receiptTarget";

/** How long the viewer stays with the newest message in front of them before a receipt goes out. */
export const RECEIPT_DELAY_MS = 1000;

/** How old the person's choice may be when a receipt is about to go out. */
const FRESH_CHOICE_MS = 10_000;

interface UseSendReadReceiptOptions {
  workspaceId: string | null;
  conversationId: string | null;
  /** The loaded timeline, oldest first; empty until it shows. */
  items: TimelineMessage[];
  isLensActive: boolean;
  /** The viewer's user id in the space; nothing is sent while it is not known. */
  currentUserId: string | undefined;
  /** The other member of the conversation. */
  peerUserId: string | undefined;
  /** Whether the end of the timeline is on screen with nothing over it, measured when called. */
  isOnScreen: () => boolean;
  /** Whether this is a direct conversation that takes receipts from this person. */
  enabled: boolean;
}

/**
 * Whether automatic marking is off for the conversation, or may be: "Only when I mark it read" is
 * on and the space's counts have not said yet whether its host has read markers.
 */
function readsByHand(workspaceId: string, conversationId: string): boolean {
  return (
    marksByHand(workspaceId, conversationId) ||
    (useMessageDisplaySettingsStore.getState().markReadByHand &&
      useUnreadStore.getState().countSources[workspaceId] === undefined)
  );
}

/** One second of the wait. */
interface Second {
  timer: ReturnType<typeof setTimeout>;
  /** It cannot send: nobody was reading when it started, or the viewer left the bottom since. */
  spoiled: boolean;
}

/**
 * Tells the other member of a direct conversation how far the viewer has read. A receipt goes out
 * in two cases only: the viewer stayed {@link RECEIPT_DELAY_MS} without a break with the end of
 * the timeline on screen, while the window it is in has focus, with no lens and not marking by hand; or they
 * pressed "Mark as read" on the "New messages" line (`sendNow`).
 *
 * While a message is due and the window has focus, one second follows another, and one that both
 * starts and ends with the timeline's end on screen, and reading allowed to mark, sends. So
 * whatever held the receipt back, it goes out a full second after that ends, by itself.
 *
 * A receipt covers the message that was newest when its second started; one that arrived during
 * it gets a second of its own. Just before sending, the person's choice is read again and, for a
 * conversation on another server, their requests and blocks. When any of it is not a clear yes,
 * or a request fails, nothing is sent until the next message, focus or return to the bottom.
 */
export function useSendReadReceipt({
  workspaceId,
  conversationId,
  items,
  isLensActive,
  currentUserId,
  peerUserId,
  isOnScreen,
  enabled,
}: UseSendReadReceiptOptions) {
  const qc = useQueryClient();
  const { win } = useOwnWindow();
  const { data: choice } = useMyReadReceipts();
  const held = useUnreadStore((s) => (conversationId ? Boolean(s.held[conversationId]) : false));
  const countSource = useUnreadStore((s) =>
    workspaceId ? s.countSources[workspaceId] : undefined,
  );
  const markReadByHand = useMessageDisplaySettingsStore((s) => s.markReadByHand);
  const revealed = useFlagRevealStore((s) => s.revealed);
  const target = useMemo(
    () => (isLensActive ? null : receiptTarget(items, currentUserId, revealed)),
    [items, isLensActive, currentUserId, revealed],
  );

  const state = {
    workspaceId,
    conversationId,
    target,
    currentUserId,
    peerUserId,
    isOnScreen,
    enabled,
    choice,
  };
  const stateRef = useRef(state);
  const secondRef = useRef<Second | null>(null);
  // By conversation id, how far the receipt on its way reads.
  const sendingRef = useRef(new Map<string, string>());

  /** Whether the person is at the window the conversation is in; another of RIM's is not enough. */
  const isAtWindow = useCallback(
    () => win.document.visibilityState === "visible" && win.document.hasFocus(),
    [win],
  );

  const cancel = useCallback(() => {
    if (secondRef.current) clearTimeout(secondRef.current.timer);
    secondRef.current = null;
  }, []);

  /** Whether `sentAt` is later than the viewer's receipt, and than one on its way. */
  const isDue = useCallback(
    (space: string, conversation: string, sentAt: string): boolean => {
      if (Number.isNaN(Date.parse(sentAt))) return false;
      const receipt = qc.getQueryData<DirectReadReceiptView | null>(
        queryKeys.directReadReceipt(space, conversation),
      );
      if (!receipt) return false;
      const sending = sendingRef.current.get(conversation);
      if (sending && !isAfter(sentAt, sending)) return false;
      return !receipt.myReadUpTo || isAfter(sentAt, receipt.myReadUpTo);
    },
    [qc],
  );

  /** Sends a receipt for the open conversation, unless one for it is still on its way. */
  const send = useCallback(
    async (readUpTo: string) => {
      const {
        workspaceId: space,
        conversationId: conversation,
        currentUserId: viewer,
        peerUserId: peer,
      } = stateRef.current;
      if (!space || !conversation || sendingRef.current.has(conversation)) return;
      sendingRef.current.set(conversation, readUpTo);
      try {
        if (!(await receiptAllowed(space, conversation, peer))) return;
        const fresh = await qc.fetchQuery({ ...myReadReceiptsQuery, staleTime: FRESH_CHOICE_MS });
        if (fresh !== "on") return;
        // Another account may have signed in meanwhile, and the request would go out as theirs.
        if (!viewer || viewerIdIn(space, qc) !== viewer) return;
        await sendReadReceipt({ workspaceId: space, conversationId: conversation, readUpTo });
        advanceReceipt(qc, space, conversation, "myReadUpTo", readUpTo);
      } catch (err) {
        logger.debug("[RIM:receipts] a read receipt was not sent:", err);
      } finally {
        sendingRef.current.delete(conversation);
      }
    },
    [qc],
  );

  /** Whether there is a message to wait for and the person is at this window. */
  const isWaiting = useCallback((): boolean => {
    const s = stateRef.current;
    return Boolean(
      s.enabled &&
      s.choice === "on" &&
      s.target &&
      s.workspaceId &&
      s.conversationId &&
      isAtWindow() &&
      isDue(s.workspaceId, s.conversationId, s.target.sentAt),
    );
  }, [isDue, isAtWindow]);

  /** Starts a second, unless one runs or there is nothing to wait for. */
  const schedule = useCallback(() => {
    /** Whether the newest message is in front of the person, and reading it may mark it. */
    function isReading(space: string, conversation: string): boolean {
      return stateRef.current.isOnScreen() && !readsByHand(space, conversation);
    }
    function start() {
      if (secondRef.current || !isWaiting()) return;
      const { workspaceId: space, conversationId: conversation, target: last } = stateRef.current;
      if (!space || !conversation || !last) return;
      const readUpTo = last.sentAt;
      const second: Second = {
        spoiled: !isReading(space, conversation),
        timer: setTimeout(() => {
          secondRef.current = null;
          if (!isWaiting()) return;
          const stayed = !second.spoiled && isReading(space, conversation);
          const sending = sendingRef.current.has(conversation);
          if (stayed && !sending && isDue(space, conversation, readUpTo)) void send(readUpTo);
          start();
        }, RECEIPT_DELAY_MS),
      };
      secondRef.current = second;
    }
    start();
  }, [isWaiting, isDue, send]);

  // Runs before the effects below.
  useEffect(() => {
    stateRef.current = state;
  });

  // Leaving the conversation never sends.
  useEffect(() => cancel, [workspaceId, conversationId, currentUserId, cancel]);

  // A newer message leaves a running second alone; losing the message or the permission ends it.
  const targetId = target?.id;
  const targetSentAt = target?.sentAt;
  useEffect(() => {
    if (isWaiting()) schedule();
    else cancel();
  }, [
    workspaceId,
    conversationId,
    targetId,
    targetSentAt,
    enabled,
    choice,
    isWaiting,
    schedule,
    cancel,
  ]);

  // Whether reading marks has changed: what ran before does not count.
  useEffect(() => {
    cancel();
    schedule();
  }, [held, countSource, markReadByHand, schedule, cancel]);

  useEffect(() => {
    const doc = win.document;
    const handleVisibilityChange = () => {
      if (isAtWindow()) schedule();
      else cancel();
    };
    win.addEventListener("focus", schedule);
    win.addEventListener("blur", cancel);
    doc.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      win.removeEventListener("focus", schedule);
      win.removeEventListener("blur", cancel);
      doc.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [schedule, cancel, win, isAtWindow]);

  /** Called on every scroll: leaving the bottom spoils the running second, returning starts anew. */
  const onScrollPosition = useCallback(
    (atBottom: boolean) => {
      if (!atBottom) {
        if (secondRef.current) secondRef.current.spoiled = true;
        return;
      }
      if (secondRef.current?.spoiled) cancel();
      schedule();
    },
    [schedule, cancel],
  );

  /** The person marked the messages shown as read by hand: the receipt goes out at once. */
  const sendNow = useCallback(() => {
    const s = stateRef.current;
    if (!s.enabled || !s.target || !s.workspaceId || !s.conversationId) return;
    if (isDue(s.workspaceId, s.conversationId, s.target.sentAt)) void send(s.target.sentAt);
  }, [isDue, send]);

  return { onScrollPosition, sendNow };
}
