import { useEffect, useRef } from "react";
import {
  useQueryClient,
  type InfiniteData,
  type InvalidateOptions,
  type QueryClient,
} from "@tanstack/react-query";

import {
  handleMemberBanChanged,
  handleMemberProfileUpdated,
  handleMemberTimeoutChanged,
} from "../../features/workspaces/state/memberEvents";
import { useRecentActivityStore } from "../../features/conversations/state/useRecentActivityStore";
import { useBlockedConversations } from "../../features/relay/state/useBlockedConversations";
import { wsClient, onWsConnected } from "../graphql/wsClient";
import { isSessionEndedClose, reportSubscriptionLimit } from "../graphql/subscriptionErrors";
import { logger } from "../logger";
import { toast } from "../../shared/toast";
import { queryKeys, VOLATILE_WORKSPACE_KEY_ROOTS } from "../query/keys";
import type { WorkspaceEvent } from "./types";
import type { Pipeline } from "../../features/pipelines/api/usePipelines";
import { pipelineTriggerPhrase } from "../../features/pipelines/pipelineFired";
import type { MessagesPage } from "../types/messages";
import { eventBus } from "./eventBus";
import { BUS_EVENTS } from "./busEvents";
import { requestCacheSync } from "../../features/messages/runtime/messageCacheSync";
import {
  insertTimelineMessage,
  messageFromEvent,
  postedViaFromEvent,
} from "../../features/messages/api/timelineMessages";
import { handleE2eeEvent } from "../../features/e2ee/runtime/e2eeRuntime";
import { setMessageFlagged } from "./messageFlag";
import { hostOf } from "../../features/relay/state/useRelayStore";
import { useWorkspaceStore } from "../../features/workspaces/state/useWorkspaceStore";
import { applyWorkspaceName } from "../../features/workspaces/state/workspaceName";
import { useContactStore } from "../../features/relay/contacts/useContactStore";
import { handleReadReceiptAdvanced } from "../../features/read-receipts/state/receiptEvents";
import { cachedMember, memberName } from "../../features/workspaces/api/memberName";
import {
  handleConversationUpdated,
  handleMemberAddedToConversation,
  handleMemberRemovedFromConversation,
  handleWorkspaceMemberJoined,
} from "../../features/conversations/state/membershipEvents";
import {
  handleMemberLeft,
  handleMemberRoleChanged,
} from "../../features/workspaces/state/memberEvents";
import {
  handleMessagesDeleted,
  handleNotificationDue,
  handleReadStateUpdated,
  handleViewerMembershipChange,
} from "../../features/notifications/state/notificationEvents";
import {
  handleJoinRequestCreated,
  handleJoinRequestDecided,
} from "../../features/workspaces/state/joinRequestEvents";
import type {
  UnreadIncrementEvent,
  UnreadMarkReadEvent,
  UnreadRewoundEvent,
  PresenceChangedEvent,
  TypingStartedEvent,
  TypingStoppedEvent,
  WorkspaceStateChangedEvent,
  WorkspaceStateDeletedEvent,
  PipelineFiredEvent,
  PipelineSuspendedEvent,
} from "./busEvents";

const WORKSPACE_EVENTS_QUERY = `
  subscription WorkspaceEvents($workspaceId: ID!) {
    workspaceEvents(workspaceId: $workspaceId)
  }
`;

/** Marks a workspace's volatile queries out of date, which reads those in use again. */
function refreshWorkspace(qc: QueryClient, workspaceId: string, options?: InvalidateOptions) {
  for (const root of VOLATILE_WORKSPACE_KEY_ROOTS) {
    void qc.invalidateQueries({ queryKey: [root, workspaceId] }, options);
  }
}

/** Applies the events of one workspace as they arrive, until the returned function is called. */
function subscribeWorkspace(qc: QueryClient, workspaceId: string): () => void {
  logger.debug("[RIM:WS] Subscribing to workspace events for:", workspaceId);
  return wsClient.subscribe<{ workspaceEvents: string }>(
    {
      query: WORKSPACE_EVENTS_QUERY,
      variables: { workspaceId },
    },
    {
      next: (result) => {
        if (!result.data?.workspaceEvents) return;

        try {
          const event: WorkspaceEvent = JSON.parse(result.data.workspaceEvents);
          applyWorkspaceEvent(event, qc, workspaceId);
        } catch (err) {
          logger.warn("[RIM:WS] Failed to parse event:", err);
        }
      },
      error: (err) => {
        if (reportSubscriptionLimit("[RIM:WS] workspaceEvents", err)) return;
        // The session ended: the app signs out, nothing to report here.
        if (isSessionEndedClose(err)) return;
        logger.error("[RIM:WS] Subscription error:", err);
      },
      complete: () => {
        logger.debug("[RIM:WS] Subscription completed");
      },
    },
  );
}

/**
 * Follows the events of a set of workspaces, with one subscription for each however often the set
 * changes. Call once, as two calls naming the same workspace would apply its events twice.
 *
 * Events sent while nobody listened are lost (the subscription has no resume-since-cursor). So
 * the volatile server state (`VOLATILE_WORKSPACE_KEY_ROOTS` in `core/query/keys.ts`) of a
 * workspace that joins the set is read again, and that of every workspace in it when the
 * WebSocket reconnects. The very first connect is no reconnect: the initial page load already
 * fetches everything fresh.
 *
 * @param workspaceIds - The workspaces; one on another server has no subscription here.
 */
export function useWorkspaceEvents(workspaceIds: readonly string[]) {
  const qc = useQueryClient();
  const workspaceIdsRef = useRef(workspaceIds);
  workspaceIdsRef.current = workspaceIds;
  const hasConnectedRef = useRef(false);
  /** What ends each subscription, by workspace id. */
  const subscriptionsRef = useRef(new Map<string, () => void>());

  useEffect(() => {
    const unsubscribe = onWsConnected(() => {
      if (!hasConnectedRef.current) {
        hasConnectedRef.current = true; // initial connect — cache is already fresh
        return;
      }
      const ids = new Set(workspaceIdsRef.current);
      if (ids.size === 0) return;
      logger.debug("[RIM:WS] Reconnected — invalidating the live workspaces' volatile keys");
      for (const id of ids) refreshWorkspace(qc, id);
      toast.success("Reconnected", {
        id: "ws-reconnect",
        description: "Real-time connection restored.",
      });
    });
    return unsubscribe;
  }, [qc]);

  useEffect(() => {
    const subscriptions = subscriptionsRef.current;
    // A space on another server reaches this app through the relay's `relayStream` instead.
    const wanted = new Set(workspaceIds.filter((id) => !hostOf(id)));
    for (const [id, stop] of subscriptions) {
      if (wanted.has(id)) continue;
      stop();
      subscriptions.delete(id);
    }
    const joined = [...wanted].filter((id) => !subscriptions.has(id));
    if (joined.length === 0) return;
    // Names renamed while nobody listened.
    void qc.invalidateQueries({ queryKey: queryKeys.myServers() });
    for (const id of joined) {
      subscriptions.set(id, subscribeWorkspace(qc, id));
      // A read already on its way, as when the workspace has just opened, is not sent twice.
      refreshWorkspace(qc, id, { cancelRefetch: false });
    }
  }, [workspaceIds, qc]);

  useEffect(() => {
    const subscriptions = subscriptionsRef.current;
    return () => {
      for (const stop of subscriptions.values()) stop();
      subscriptions.clear();
    };
  }, [qc]);
}

/**
 * Records where a new message was posted in the recent-activity log; the log leaves out the
 * signed-in user's own messages, and so does this for a conversation hidden because someone
 * this account blocked started it.
 */
function recordActivity(
  workspaceId: string,
  message: Extract<WorkspaceEvent, { type: "NewMessage" }>["message"],
) {
  if (useBlockedConversations.getState().bySpace[workspaceId]?.[message.conversation_id]) return;
  useRecentActivityStore.getState().record({
    workspaceId,
    conversationId: message.conversation_id,
    threadId: message.thread_id,
    authorId: message.author_id,
  });
}

/**
 * The name shown for whoever started typing: the alias this person gave them as a contact, else
 * the name the event carries, else the cached member's, else "Someone".
 */
function typingName(
  qc: ReturnType<typeof useQueryClient>,
  workspaceId: string,
  event: Extract<WorkspaceEvent, { type: "TypingStarted" }>,
): string {
  const principalId = cachedMember(qc, workspaceId, event.user_id)?.principalId;
  const alias = principalId ? useContactStore.getState().aliases[principalId] : undefined;
  return (
    alias ||
    event.display_name ||
    event.username ||
    memberName(qc, workspaceId, event.user_id) ||
    "Someone"
  );
}

/** Whether the main window has `workspaceId` open, where its pipelines' toasts show. */
function isOpenInMainWindow(workspaceId: string): boolean {
  return useWorkspaceStore.getState().workspaceId === workspaceId;
}

/**
 * Apply one event of `workspaceId` to the caches and stores: from `workspaceEvents` for a space
 * this server hosts, or a verified host event from the relay for a space elsewhere.
 */
/** The events that change what the Unreads page shows of a conversation. */
const UNREAD_GROUP_EVENTS: ReadonlySet<WorkspaceEvent["type"]> = new Set([
  "NewMessage",
  "MessageUpdated",
  "MessageDeleted",
  "MessagesDeleted",
  "MessageFlagChanged",
]);

export function applyWorkspaceEvent(
  event: WorkspaceEvent,
  qc: ReturnType<typeof useQueryClient>,
  workspaceId: string,
) {
  // Real-time message events carry no change-feed version; for the local message cache they
  // are only a signal to ask the feed for that conversation (no-op outside the desktop app).
  if (
    event.type === "NewMessage" ||
    event.type === "MessageUpdated" ||
    event.type === "MessageDeleted" ||
    event.type === "MessagesDeleted" ||
    event.type === "MessageFlagChanged"
  ) {
    requestCacheSync(workspaceId, [event.conversation_id]);
  }

  // A message from someone ends their typing indicator in that conversation.
  if (event.type === "NewMessage") {
    eventBus.emit<TypingStoppedEvent>(BUS_EVENTS.TYPING_STOPPED, {
      conversationId: event.conversation_id,
      userId: event.message.author_id,
    });
  }

  // An encrypted message carries no text: the cache decrypts it and the timeline re-reads it.
  if (
    (event.type === "NewMessage" || event.type === "MessageUpdated") &&
    event.message.encryption
  ) {
    if (event.type === "NewMessage") {
      recordActivity(workspaceId, event.message);
      eventBus.emit<UnreadIncrementEvent>(BUS_EVENTS.UNREAD_INCREMENT, {
        workspaceId,
        conversationId: event.conversation_id,
        authorId: event.message.author_id,
      });
      // An encrypted thread reply still counts towards its root's reply count.
      if (event.message.thread_id) {
        void qc.invalidateQueries({
          queryKey: ["threadReplyCount", workspaceId, event.conversation_id],
        });
      }
    }
    return;
  }

  switch (event.type) {
    case "MlsCommitAccepted":
    case "MlsMembershipChanged":
    case "MlsWelcomeAvailable":
    case "ConversationUpdated":
      handleE2eeEvent(event, workspaceId);
      break;
    default:
      break;
  }

  if (UNREAD_GROUP_EVENTS.has(event.type) && "conversation_id" in event) {
    void qc.invalidateQueries({
      queryKey: queryKeys.unreadGroupMessagesOf(workspaceId, event.conversation_id),
    });
  }

  switch (event.type) {
    case "NewMessage": {
      insertTimelineMessage(qc, workspaceId, messageFromEvent(event.message));

      recordActivity(workspaceId, event.message);

      // Unread tracking via event bus; the feature filters (own message, active conversation).
      // Desktop notifications are decided by the server and arrive as `NotificationDue`.
      eventBus.emit<UnreadIncrementEvent>(BUS_EVENTS.UNREAD_INCREMENT, {
        workspaceId,
        conversationId: event.conversation_id,
        authorId: event.message.author_id,
      });
      break;
    }

    case "MessageUpdated": {
      const updated = messageFromEvent(event.message);
      // An older server leaves `posted_via` out: the timeline's value stands then.
      const postedVia = postedViaFromEvent(event.message);

      void qc.invalidateQueries({
        queryKey: queryKeys.messages(workspaceId, event.conversation_id),
      });
      void qc.invalidateQueries({
        queryKey: ["pinnedMessages", workspaceId, event.conversation_id],
      });

      if (event.message.thread_id) {
        // Thread message — invalidate thread queries
        qc.invalidateQueries({
          queryKey: queryKeys.threadMessages(
            workspaceId,
            event.conversation_id,
            event.message.thread_id,
          ),
        });
      } else {
        qc.setQueryData<InfiniteData<MessagesPage>>(
          queryKeys.messages(workspaceId, event.conversation_id),
          (old) => {
            if (!old) return old;

            return {
              ...old,
              pages: old.pages.map((page) => ({
                ...page,
                items: page.items.map((m) => {
                  if (m.id !== updated.id) return m;
                  // Preserve fields the event doesn't carry
                  return {
                    ...m,
                    text: updated.text,
                    isDeleted: updated.isDeleted,
                    sentAt: updated.sentAt,
                    editedAt: event.message.edited_at ?? m.editedAt,
                    postedVia: postedVia === undefined ? m.postedVia : postedVia,
                  };
                }),
              })),
            };
          },
        );
      }
      break;
    }

    case "MessageFlagChanged": {
      setMessageFlagged(qc, workspaceId, event.conversation_id, event.message_id, event.flagged);
      void qc.invalidateQueries({
        queryKey: queryKeys.messages(workspaceId, event.conversation_id),
      });
      void qc.invalidateQueries({
        queryKey: ["pinnedMessages", workspaceId, event.conversation_id],
      });
      // The event names no thread: every cached thread of the conversation may hold it.
      void qc.invalidateQueries({
        queryKey: ["threadMessages", workspaceId, event.conversation_id],
      });
      break;
    }

    case "MessageDeleted": {
      if (event.thread_id) {
        // Thread message — invalidate thread queries
        qc.invalidateQueries({
          queryKey: queryKeys.threadMessages(workspaceId, event.conversation_id, event.thread_id),
        });
        qc.invalidateQueries({
          queryKey: ["threadByRoot", workspaceId, event.conversation_id],
        });
        qc.invalidateQueries({
          queryKey: ["threadReplyCount", workspaceId, event.conversation_id],
        });
      } else {
        qc.setQueryData<InfiniteData<MessagesPage>>(
          queryKeys.messages(workspaceId, event.conversation_id),
          (old) => {
            if (!old) return old;

            return {
              ...old,
              pages: old.pages.map((page) => ({
                ...page,
                items: page.items.map((m) =>
                  m.id === event.message_id ? { ...m, isDeleted: true, text: "" } : m,
                ),
              })),
            };
          },
        );
        // Only top-level messages count as unread, and the server no longer counts this one.
        void qc.invalidateQueries({ queryKey: queryKeys.unreadCounts(workspaceId) });
      }
      break;
    }

    case "MessagesDeleted": {
      const conversationId = event.conversation_id;
      const gone = new Set(event.message_ids);
      qc.setQueryData<InfiniteData<MessagesPage>>(
        queryKeys.messages(workspaceId, conversationId),
        (old) => {
          if (!old) return old;
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              items: page.items.map((m) =>
                gone.has(m.id) ? { ...m, isDeleted: true, text: "" } : m,
              ),
            })),
          };
        },
      );
      // A timeline read already under way (a ban refetches it) may answer from before the
      // delete and overwrite the patch above; refetching replaces that read.
      void qc.invalidateQueries({ queryKey: queryKeys.messages(workspaceId, conversationId) });
      for (const threadId of event.thread_ids) {
        void qc.invalidateQueries({
          queryKey: queryKeys.threadMessages(workspaceId, conversationId, threadId),
        });
      }
      if (event.thread_ids.length > 0) {
        void qc.invalidateQueries({ queryKey: ["threadByRoot", workspaceId, conversationId] });
        void qc.invalidateQueries({ queryKey: ["threadReplyCount", workspaceId, conversationId] });
      }
      // A bulk delete usually removes spam that sits in pins, search hits, unread counts and
      // mention notifications, all of which the server already dropped.
      void qc.invalidateQueries({ queryKey: ["pinnedMessages", workspaceId, conversationId] });
      void qc.invalidateQueries({ queryKey: ["searchMessages", workspaceId] });
      void qc.invalidateQueries({ queryKey: queryKeys.unreadCounts(workspaceId) });
      handleMessagesDeleted(qc, workspaceId);
      break;
    }

    case "ReactionsUpdated":
      // Update reactions in-place for the specific message.
      // The event doesn't carry reactedByMe, so preserve the old value.
      qc.setQueryData<InfiniteData<MessagesPage>>(
        queryKeys.messages(workspaceId, event.conversation_id),
        (old) => {
          if (!old) return old;
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              items: page.items.map((m) => {
                if (m.id !== event.message_id) return m;
                const updatedReactions = event.reactions.map((r) => {
                  const existing = m.reactions.find((er) => er.emoji === r.emoji);
                  return {
                    emoji: r.emoji,
                    count: r.count,
                    reactedByMe: existing?.reactedByMe ?? false,
                    userIds: r.user_ids ?? existing?.userIds ?? [],
                  };
                });
                return { ...m, reactions: updatedReactions };
              }),
            })),
          };
        },
      );
      // Also mark as stale so reactedByMe gets refreshed on next focus
      qc.invalidateQueries({
        queryKey: queryKeys.messages(workspaceId, event.conversation_id),
        refetchType: "none",
      });
      break;

    case "ConversationCreated":
      // Invalidate both channel and conversation lists
      qc.invalidateQueries({ queryKey: queryKeys.channels(workspaceId) });
      qc.invalidateQueries({ queryKey: queryKeys.conversations(workspaceId) });
      break;

    case "MemberProfileUpdated":
      handleMemberProfileUpdated(qc, workspaceId, event.user_id);
      break;

    case "MemberJoined":
      // Invalidate member list
      qc.invalidateQueries({ queryKey: queryKeys.serverMembers(workspaceId) });
      handleWorkspaceMemberJoined(qc, workspaceId);
      // A join through the public link counts in the Owner's link statistics.
      if (event.source === "public_link") {
        qc.invalidateQueries({ queryKey: queryKeys.publicJoinLink(workspaceId) });
      }
      break;

    // These carry the workspace asked to join, which is not the subscription's space for the
    // person asking: they hear it on their direct-space subscription.
    case "JoinRequestCreated":
      handleJoinRequestCreated(qc, event);
      break;

    case "JoinRequestDecided":
      void handleJoinRequestDecided(qc, event);
      break;

    case "MemberLeft":
      handleViewerMembershipChange(qc, workspaceId, event.user_id);
      handleMemberLeft(qc, workspaceId, event.user_id, event);
      handleMemberBanChanged(qc, workspaceId);
      break;

    case "MemberBanChanged":
      handleMemberBanChanged(qc, workspaceId);
      break;

    case "MemberTimeoutChanged":
      handleMemberTimeoutChanged(qc, workspaceId, event.user_id, event.until, event.reason);
      break;

    case "MemberRoleChanged":
      handleMemberRoleChanged(qc, workspaceId, event.user_id, event.role);
      break;

    case "ThreadCreated":
      // Invalidate conversation messages so root message gets updated with rootThreadId
      qc.invalidateQueries({
        queryKey: queryKeys.messages(workspaceId, event.conversation_id),
      });
      // Invalidate thread lookup for the root message
      qc.invalidateQueries({
        queryKey: queryKeys.threadByRoot(workspaceId, event.conversation_id, event.root_message_id),
      });
      break;

    case "ReadStateUpdated":
      // Multi-device sync — another client marked conversation as read
      eventBus.emit<UnreadMarkReadEvent>(BUS_EVENTS.UNREAD_MARK_READ, {
        conversationId: event.conversation_id,
      });
      handleReadStateUpdated(qc, workspaceId);
      break;

    case "ReadMarkerRewound":
      eventBus.emit<UnreadRewoundEvent>(BUS_EVENTS.UNREAD_REWOUND, {
        conversationId: event.conversation_id,
      });
      void qc.invalidateQueries({ queryKey: queryKeys.unreadCounts(workspaceId) });
      break;

    case "ReadReceiptAdvanced":
      handleReadReceiptAdvanced(qc, workspaceId, event);
      break;

    case "PresenceChanged": {
      eventBus.emit<PresenceChangedEvent>(BUS_EVENTS.PRESENCE_CHANGED, {
        userId: event.user_id,
        status: event.status,
        workspaceId,
      });
      break;
    }

    case "MemberAddedToConversation":
      handleMemberAddedToConversation(qc, workspaceId, event.conversation_id);
      break;

    case "MemberRemovedFromConversation":
      handleMemberRemovedFromConversation(qc, workspaceId, event.conversation_id, event.user_id);
      handleViewerMembershipChange(qc, workspaceId, event.user_id);
      break;

    case "ConversationUpdated":
      handleConversationUpdated(qc, workspaceId, event.conversation_id);
      break;

    case "TypingStarted": {
      eventBus.emit<TypingStartedEvent>(BUS_EVENTS.TYPING_STARTED, {
        workspaceId,
        conversationId: event.conversation_id,
        userId: event.user_id,
        username: typingName(qc, workspaceId, event),
      });
      break;
    }

    // Mentions are announced by the `NotificationDue` the server sends for them, which honours
    // the viewer's levels and do-not-disturb; `UserMentioned` needs no rendering of its own.
    case "UserMentioned":
      break;

    case "NotificationDue":
      handleNotificationDue(qc, workspaceId, event);
      break;

    case "LinkPreviewReady":
      // Backend finished fetching link preview metadata — refresh the message
      qc.invalidateQueries({
        queryKey: queryKeys.messages(workspaceId, event.conversation_id),
      });
      break;

    case "WorkspaceStateChanged": {
      qc.invalidateQueries({
        queryKey: queryKeys.workspaceState(workspaceId, event.scope, event.key),
      });
      qc.invalidateQueries({
        queryKey: ["workspaceStateList", workspaceId], // Broad prefix match — invalidates all scopes/prefixes
      });
      eventBus.emit<WorkspaceStateChangedEvent>(BUS_EVENTS.WORKSPACE_STATE_CHANGED, {
        workspaceId,
        key: event.key,
        scope: event.scope,
      });
      break;
    }

    case "WorkspaceStateDeleted": {
      qc.invalidateQueries({
        queryKey: queryKeys.workspaceState(workspaceId, event.scope, event.key),
      });
      qc.invalidateQueries({
        queryKey: ["workspaceStateList", workspaceId], // Broad prefix match — invalidates all scopes/prefixes
      });
      eventBus.emit<WorkspaceStateDeletedEvent>(BUS_EVENTS.WORKSPACE_STATE_DELETED, {
        workspaceId,
        key: event.key,
        scope: event.scope,
      });
      break;
    }

    case "MessagePinned":
      qc.setQueryData<InfiniteData<MessagesPage>>(
        queryKeys.messages(workspaceId, event.conversation_id),
        (old) => {
          if (!old) return old;
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              items: page.items.map((m) =>
                m.id === event.message_id ? { ...m, isPinned: true } : m,
              ),
            })),
          };
        },
      );
      qc.invalidateQueries({
        queryKey: queryKeys.pinnedMessages(workspaceId, event.conversation_id),
      });
      break;

    case "MessageUnpinned":
      qc.setQueryData<InfiniteData<MessagesPage>>(
        queryKeys.messages(workspaceId, event.conversation_id),
        (old) => {
          if (!old) return old;
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              items: page.items.map((m) =>
                m.id === event.message_id ? { ...m, isPinned: false } : m,
              ),
            })),
          };
        },
      );
      qc.invalidateQueries({
        queryKey: queryKeys.pinnedMessages(workspaceId, event.conversation_id),
      });
      break;

    case "PipelineFired": {
      // The server runs at most 10 of a pipeline's actions per firing.
      const pipeline = qc
        .getQueryData<Pipeline[]>(queryKeys.pipelines(workspaceId))
        ?.find((p) => p.id === event.pipeline_id);
      const total = pipeline ? Math.min(pipeline.actions.length, 10) : undefined;
      const ran = event.actions_executed;
      // Refresh pipeline list so lastFiredAt updates in the UI
      qc.invalidateQueries({ queryKey: queryKeys.pipelines(workspaceId) });
      const phrase = pipelineTriggerPhrase(event.trigger_event);
      const trigger = phrase ? ` ${phrase}` : "";
      const description =
        total !== undefined
          ? `${ran} of ${total} action${total !== 1 ? "s" : ""} ran${trigger}`
          : `${ran} action${ran !== 1 ? "s" : ""} ran${trigger}`;
      if (isOpenInMainWindow(workspaceId)) {
        const show = total !== undefined && ran < total ? toast.warning : toast.success;
        show(`Pipeline "${event.pipeline_name}" fired`, { description });
      }
      eventBus.emit<PipelineFiredEvent>(BUS_EVENTS.PIPELINE_FIRED, {
        workspaceId,
        pipelineId: event.pipeline_id,
        pipelineName: event.pipeline_name,
        triggerEvent: event.trigger_event,
        actionsExecuted: event.actions_executed,
      });
      break;
    }

    case "WorkspacePluginChanged":
      qc.invalidateQueries({ queryKey: queryKeys.workspacePlugins(workspaceId) });
      break;

    case "WorkspaceUpdated":
      applyWorkspaceName(qc, workspaceId, event.name);
      break;

    case "PipelineSuspended": {
      // Refresh pipeline list so enabled status updates
      qc.invalidateQueries({ queryKey: queryKeys.pipelines(workspaceId) });
      if (isOpenInMainWindow(workspaceId)) {
        toast.error(`Pipeline "${event.pipeline_name}" suspended`, {
          description: event.reason,
        });
      }
      eventBus.emit<PipelineSuspendedEvent>(BUS_EVENTS.PIPELINE_SUSPENDED, {
        workspaceId,
        pipelineId: event.pipeline_id,
        pipelineName: event.pipeline_name,
        reason: event.reason,
      });
      break;
    }
  }
}
