import { useEffect, useRef, useState } from "react";

import { asSentence, FORBIDDEN, graphqlErrorCode, NOT_FOUND } from "../../../core/graphql/errors";
import { ConversationHeader } from "../../../shell/components/ConversationHeader";
import { OverlayPanel } from "../../../shell/components/OverlayPanel";
import { ChatOverlays } from "../../../shell/layouts/ChatPanels";
import { toast } from "../../../shared/toast";
import { useOwnWindow } from "../../../shared/ui/ownWindow";
import { SurfaceErrorBoundary } from "../../../shared/ui/SurfaceErrorBoundary";
import { addChatView, createChatView } from "../../chat-view/chatView";
import { ChatViewContext, useChatView, useChatViewApi } from "../../chat-view/useChatView";
import { runCommandFromClick } from "../../commands/runtime/runFromClick";
import { InvitationGate } from "../../conversations/components/ConversationInvitation";
import { ConversationMembersPanel } from "../../conversations/components/ConversationMembersPanel";
import { useConversation } from "../../conversations/api/useConversation";
import { useConversationName } from "../../conversations/hooks/useConversationName";
import { useUnreadStore } from "../../conversations/state/useUnreadStore";
import { conversationLabel } from "../../conversations/utils";
import { MessageTimeline } from "../../messages/components/MessageTimeline";
import { SearchOverlay } from "../../messages/components/SearchOverlay";
import { useIsDirectSpace } from "../../relay/state/useRelayStore";
import { WorkspaceWelcome } from "../../workspaces/components/WorkspaceWelcome";
import { useWorkspaceName } from "../../workspaces/hooks/useWorkspaceName";
import { closeSmallWindow } from "../runtime/smallWindows";
import { SmallWindowFrame } from "./SmallWindowFrame";

interface ChatWindowProps {
  workspaceId: string;
  conversationId: string;
}

/**
 * A chat in a small window of its own, which its title bar names, with a view of its own for as
 * long as it is there.
 */
export function ChatWindow({ workspaceId, conversationId }: ChatWindowProps) {
  const { id, win } = useOwnWindow();
  const [view] = useState(() =>
    createChatView({ workspaceId, conversationId, windowId: id ?? "", win }),
  );
  useEffect(() => addChatView(view), [view]);
  useComposerFocus(win);
  useCloseWhenGone(id, workspaceId, conversationId);

  const name = useConversationName(workspaceId, conversationId) ?? "Chat";
  const direct = useIsDirectSpace(workspaceId);
  const workspaceName = useWorkspaceName(workspaceId);
  const unread = useUnreadStore((s) => s.counts[conversationId] ?? 0);
  const focused = useWindowFocused(win);
  return (
    <ChatViewContext value={view}>
      <SmallWindowFrame
        surface="Conversation"
        title={name}
        detail={direct ? null : workspaceName}
        windowTitle={`${unread > 0 && !focused ? `(${unread}) ` : ""}${name} · RIM`}
      >
        <Chat workspaceId={workspaceId} conversationId={conversationId} />
      </SmallWindowFrame>
    </ChatViewContext>
  );
}

/** The chat's page, with the panel open in its view over it. */
function Chat({ workspaceId, conversationId }: ChatWindowProps) {
  const view = useChatViewApi();
  const membersOpen = useChatView((s) => s.membersOpen);
  const threadOpen = useChatView((s) => s.isThreadOpen && s.selectedRootMessageId !== null);
  return (
    <div className="@container/conversation relative flex min-h-0 min-w-0 flex-1 flex-col">
      <ConversationHeader />
      <InvitationGate workspaceId={workspaceId} conversationId={conversationId}>
        <WorkspaceWelcome workspaceId={workspaceId} conversationId={conversationId} />
        <MessageTimeline />
      </InvitationGate>
      <ChatOverlays
        workspaceId={workspaceId}
        conversationId={conversationId}
        showThread={threadOpen}
      />
      {membersOpen && (
        <OverlayPanel label="Members" onClose={() => view.setMembersOpen(false)}>
          <SurfaceErrorBoundary surface="Members" resetKeys={[conversationId]}>
            <ConversationMembersPanel
              workspaceId={workspaceId}
              conversationId={conversationId}
              onClose={() => void runCommandFromClick("workspace.toggle_conversation_members")}
            />
          </SurfaceErrorBoundary>
        </OverlayPanel>
      )}
      <SearchOverlay />
    </div>
  );
}

/** Closes the window once the server says its chat is gone, or is not the person's to open. */
function useCloseWhenGone(
  windowId: string | null,
  workspaceId: string,
  conversationId: string,
): void {
  const { data, error } = useConversation(workspaceId, conversationId);
  const code = error ? graphqlErrorCode(error) : undefined;
  const gone = code === NOT_FOUND || code === FORBIDDEN;
  const label = useRef("this chat");
  useEffect(() => {
    if (data) label.current = conversationLabel(data);
  }, [data]);
  useEffect(() => {
    if (!gone || windowId === null) return;
    closeSmallWindow(windowId);
    toast.info(
      code === NOT_FOUND
        ? asSentence(`${label.current} is no longer there`)
        : `You can no longer open ${label.current}`,
    );
  }, [gone, code, windowId]);
}

/** Whether a window has focus, rendering again when that changes. */
function useWindowFocused(win: Window): boolean {
  const [focused, setFocused] = useState(() => win.document.hasFocus());
  useEffect(() => {
    // A frame inside the window takes focus from the window itself, but not from its document.
    const check = () => setFocused(win.document.hasFocus());
    check();
    win.addEventListener("focus", check);
    win.addEventListener("blur", check);
    return () => {
      win.removeEventListener("focus", check);
      win.removeEventListener("blur", check);
    };
  }, [win]);
  return focused;
}

/** How long a new window waits for its message box, in milliseconds. */
const COMPOSER_WAIT_MS = 10_000;

/** Gives focus within a new window to its message box once that is there, unless it went elsewhere. */
function useComposerFocus(win: Window): void {
  useEffect(() => {
    const doc = win.document;
    /** Whether there is nothing left to wait for. */
    const settle = (): boolean => {
      if (doc.activeElement !== null && doc.activeElement !== doc.body) return true;
      const composer = doc.querySelector<HTMLTextAreaElement>("[data-composer-input]");
      if (!composer || composer.disabled) return false;
      composer.focus({ preventScroll: true });
      return true;
    };
    if (settle()) return;
    const observer = new MutationObserver(() => {
      if (settle()) stop();
    });
    const timer = setTimeout(() => observer.disconnect(), COMPOSER_WAIT_MS);
    const stop = () => {
      observer.disconnect();
      clearTimeout(timer);
    };
    observer.observe(doc.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["disabled"],
    });
    return stop;
  }, [win]);
}
