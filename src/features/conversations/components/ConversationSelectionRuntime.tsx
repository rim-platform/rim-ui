import { useEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useShellStore } from "../../../shell/state/useShellStore";
import { viewOfChat } from "../../chat-view/chatView";
import { useDirectInbox } from "../../relay/api/useDirectInbox";
import { useIsDirectSpace } from "../../relay/state/useRelayStore";
import { windowShowing } from "../../windows/runtime/smallWindows";
import { useChatWindowsStore, willReopen } from "../../windows/state/useChatWindowsStore";
import { useSmallWindowsStore } from "../../windows/state/useSmallWindowsStore";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import { useJoinedChannels } from "../api/useChannels";
import { useInboxConversations } from "../api/useInboxConversations";
import { markLeftRead } from "../state/conversationLeft";
import { useUnreadStore } from "../state/useUnreadStore";
import type { ConversationSummary } from "../types";

/** Whether a conversation is in a window of its own, which the main window only says. */
function hasOwnWindow(conversationId: string): boolean {
  return viewOfChat({ conversationId }).windowId !== null;
}

/**
 * The first of `conversations` that has no window of its own, nor one about to open again, for
 * the main window to open by itself.
 */
function useFirstHere(conversations: readonly ConversationSummary[]): string | null {
  const windows = useSmallWindowsStore((s) => s.windows);
  const waiting = useChatWindowsStore((s) => s.waiting);
  const first = conversations.find(
    ({ serverId: workspaceId, id: conversationId }) =>
      !windowShowing(windows, { kind: "chat", workspaceId, conversationId }) &&
      !willReopen(waiting, { workspaceId, conversationId }),
  );
  return first?.id ?? null;
}

/**
 * What follows the open conversation, whether or not the conversation list is on screen: the
 * first conversation opens when none is, and the one left is marked read. The list is not
 * mounted while the sidebar is collapsed or, in a narrow window, while its drawer is closed.
 */
export function ConversationSelectionRuntime() {
  const workspaceId = useWorkspaceStore((s) => s.workspaceId);
  const direct = useIsDirectSpace(workspaceId);
  const selectedId = useShellStore((s) => s.selectedConversationId);

  // Leaving a conversation ends the hold on its automatic marking.
  const leftFrom = useRef(selectedId);
  useEffect(() => {
    const previous = leftFrom.current;
    leftFrom.current = selectedId;
    if (!previous || previous === selectedId || hasOwnWindow(previous)) return;
    useUnreadStore.getState().clearHeld(previous);
  }, [selectedId]);

  return direct ? <DirectSelection /> : <WorkspaceSelection />;
}

/** The first workspace conversation opens when nothing is open; a draft DM counts as open. */
function WorkspaceSelection() {
  const workspaceId = useWorkspaceStore((s) => s.workspaceId);
  const selectedId = useShellStore((s) => s.selectedConversationId);
  const draftOpen = useShellStore((s) => s.draftDirect !== null);
  const { data: channelsData } = useJoinedChannels(workspaceId ?? undefined);
  const { data: inboxData } = useInboxConversations(workspaceId ?? undefined);
  const channels = useMemo(
    () => (channelsData?.items ?? []).filter((c) => !c.isArchived),
    [channelsData],
  );
  const first = useFirstHere(
    useMemo(() => [...channels, ...(inboxData?.items ?? [])], [channels, inboxData]),
  );
  const qc = useQueryClient();

  // A plugin panel the user has open stays over the conversation that opens.
  useEffect(() => {
    if (selectedId || draftOpen || !first) return;
    useShellStore.getState().setSelectedConversationId(first, { keepPluginPanel: true });
  }, [selectedId, draftOpen, first]);

  // The conversation being left is read, but for one that was in a window of its own.
  const previousId = useRef<string | null>(null);
  useEffect(() => {
    const prevId = previousId.current;
    previousId.current = selectedId;
    if (!prevId || !workspaceId || prevId === selectedId) return;
    if (!hasOwnWindow(prevId)) markLeftRead(qc, workspaceId, prevId);
  }, [selectedId, workspaceId, qc]);

  return null;
}

/** The first conversation of the direct space shown opens when nothing is open. */
function DirectSelection() {
  const { items } = useDirectInbox();
  const workspaceId = useWorkspaceStore((s) => s.workspaceId);
  const selectedId = useShellStore((s) => s.selectedConversationId);
  const draftOpen = useShellStore((s) => s.draftDirect !== null);
  const first = useFirstHere(
    useMemo(() => items.filter((c) => c.serverId === workspaceId), [items, workspaceId]),
  );
  useEffect(() => {
    if (selectedId || draftOpen || !first) return;
    useShellStore.getState().setSelectedConversationId(first, { keepPluginPanel: true });
  }, [selectedId, draftOpen, first]);
  return null;
}
