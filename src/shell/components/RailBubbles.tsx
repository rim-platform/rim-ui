import { SquareTerminal } from "lucide-react";

import { showInvisibleCharacters } from "../../features/agents/runtime/invisibleCharacters";
import { showAgentSession } from "../../features/agents/runtime/sessionSwitch";
import { UNTITLED_SESSION } from "../../features/agents/components/sessions/sessionText";
import {
  useAgentSessionRows,
  type AgentSessionRow,
} from "../../features/agents/components/sessions/useAgentSessionRows";
import { selectDirectConversation } from "../../features/conversations/state/directSelection";
import { useMutedStore } from "../../features/conversations/state/useMutedStore";
import { useUnreadStore } from "../../features/conversations/state/useUnreadStore";
import type { ConversationSummary } from "../../features/conversations/types";
import { directPeerId, isInvited } from "../../features/conversations/utils";
import { notificationConversationLabel } from "../../features/notifications/labels";
import { useDirectInbox } from "../../features/relay/api/useDirectInbox";
import { useBlockedConversations } from "../../features/relay/state/useBlockedConversations";
import { useChatWindow } from "../../features/windows/runtime/chatWindow";
import { chatWindowItems } from "../../features/windows/runtime/openChatWindow";
import { IN_OWN_WINDOW } from "../../features/windows/runtime/windowWords";
import { useMemberLookup } from "../../features/workspaces/hooks/useMemberLookup";
import { useWorkspaceStore } from "../../features/workspaces/state/useWorkspaceStore";
import { useViewerId, useViewerIds } from "../../features/workspaces/state/viewerId";
import { ConversationTypeEnum, NotificationLevel } from "../../core/graphql/generated/schema-types";
import { Avatar } from "../../shared/ui/Avatar";
import { cn } from "../../shared/ui/cn";
import { useContextMenu } from "../../shared/ui/contextMenu/useContextMenu";
import { focusPageSoon } from "../navigation/focusPage";
import { shownSessionKey, useShellStore } from "../state/useShellStore";
import { UnreadBadge } from "./UnreadBadge";

/** The most bubbles of each kind on the rail. */
const BUBBLE_LIMIT = 4;

const BUBBLE_CLASS =
  "relative flex h-9 w-9 items-center justify-center rounded-full transition hover:bg-white/10";

/**
 * The round buttons on the rail for what is new: direct conversations with unread messages, then
 * agent sessions that wait for the person or finished unseen. It renders nothing when there is
 * neither, and marks nothing read or seen.
 */
export function RailBubbles() {
  return (
    <>
      <DirectBubbles />
      <SessionBubbles />
    </>
  );
}

/**
 * The DMs and groups with unread messages, in the inbox's order. Left out are muted ones, those
 * the viewer is only invited to, those started by a blocked person and the one shown now.
 */
function DirectBubbles() {
  const { items } = useDirectInbox();
  const viewerIn = useViewerIds(items.map((c) => c.serverId));
  const counts = useUnreadStore((s) => s.counts);
  const mutedIds = useMutedStore((s) => s.mutedIds);
  const blocked = useBlockedConversations((s) => s.bySpace);
  const workspaceId = useWorkspaceStore((s) => s.workspaceId);
  const selectedId = useShellStore((s) =>
    s.mainSurface.kind === "conversation" ? s.selectedConversationId : null,
  );
  const inOwnWindow = useChatWindow(workspaceId, selectedId) !== null;
  const shownId = inOwnWindow ? null : selectedId;
  const bubbles = items
    .filter(
      (c) =>
        (counts[c.id] ?? 0) > 0 &&
        c.effectiveNotificationLevel !== NotificationLevel.NONE &&
        !mutedIds.has(c.id) &&
        !isInvited(c, viewerIn(c.serverId)) &&
        !blocked[c.serverId]?.[c.id] &&
        !(c.serverId === workspaceId && c.id === shownId),
    )
    .slice(0, BUBBLE_LIMIT);
  if (bubbles.length === 0) return null;
  return bubbles.map((conversation) => (
    <DirectBubble
      key={`${conversation.serverId}:${conversation.id}`}
      conversation={conversation}
      unread={counts[conversation.id] ?? 0}
    />
  ));
}

/** A conversation's bubble: the other person's picture, or the group's initial. */
function DirectBubble({
  conversation,
  unread,
}: {
  conversation: ConversationSummary;
  unread: number;
}) {
  const currentUserId = useViewerId(conversation.serverId);
  const memberLookup = useMemberLookup(conversation.serverId);
  const name = showInvisibleCharacters(
    notificationConversationLabel(
      conversation,
      (id) => memberLookup.resolve(id).displayName,
      currentUserId,
    ),
  );
  const peerId =
    conversation.conversationType === ConversationTypeEnum.DIRECT
      ? directPeerId(conversation, currentUserId)
      : undefined;
  const inWindow = useChatWindow(conversation.serverId, conversation.id) !== null;
  const { bind, menu } = useContextMenu();
  const button = (
    <button
      type="button"
      title={name}
      aria-label={`Open ${name}, ${unread} unread ${unread === 1 ? "message" : "messages"}${inWindow ? `, ${IN_OWN_WINDOW}` : ""}`}
      {...bind(() => chatWindowItems(conversation.serverId, conversation.id), {
        label: "Conversation actions",
      })}
      onClick={() => {
        selectDirectConversation(conversation.serverId, conversation.id);
        const shell = useShellStore.getState();
        shell.setMainSurface({ kind: "conversation" });
        shell.setNavigationMode(false);
        shell.setNavDrawerOpen(false);
        focusPageSoon();
      }}
      className={BUBBLE_CLASS}
    >
      <Avatar
        url={peerId ? memberLookup.resolve(peerId).avatarUrl : undefined}
        name={name}
        userId={peerId ?? conversation.id}
        size="md"
      />
      <UnreadBadge count={unread} />
    </button>
  );
  return (
    <>
      {button}
      {menu}
    </>
  );
}

/** The agent sessions that wait for the person, then those that finished unseen. */
function SessionBubbles() {
  const { rows } = useAgentSessionRows({ limit: Number.POSITIVE_INFINITY, allRunning: true });
  const shownKey = useShellStore(shownSessionKey);
  const news = rows.filter(
    (row) => (row.unseen || row.status === "waiting") && row.key !== shownKey,
  );
  const bubbles = [
    ...news.filter((row) => row.status === "waiting"),
    ...news.filter((row) => row.status !== "waiting"),
  ].slice(0, BUBBLE_LIMIT);
  if (bubbles.length === 0) return null;
  return bubbles.map((row) => <SessionBubble key={row.key} row={row} />);
}

/** A session's bubble, marked "!" while it waits and with a dot once it finished or ended. */
function SessionBubble({ row }: { row: AgentSessionRow }) {
  const agent = showInvisibleCharacters(row.agentName);
  const title = row.title ? showInvisibleCharacters(row.title) : UNTITLED_SESSION;
  const waiting = row.status === "waiting";
  // A session whose program no longer runs has no status.
  const state = waiting ? "needs you" : row.status === null ? "ended" : "finished";
  return (
    <button
      type="button"
      title={`${agent}: ${title}`}
      aria-label={`Open ${agent}: ${title}, ${state}`}
      onClick={() => {
        showAgentSession(row.key);
        useShellStore.getState().setNavDrawerOpen(false);
      }}
      className={cn(BUBBLE_CLASS, "bg-rim-panel-soft text-rim-text-muted hover:text-rim-text")}
    >
      <SquareTerminal aria-hidden className="h-4 w-4" />
      {waiting ? (
        <span
          aria-hidden
          data-testid="rail-session-waiting"
          className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rim-warm px-1 text-[10px] font-bold leading-none text-rim-void"
        >
          !
        </span>
      ) : (
        <span
          aria-hidden
          data-testid="rail-session-finished"
          className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-rim-accent"
        />
      )}
    </button>
  );
}
