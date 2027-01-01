import { ChannelBotsPanel } from "../../features/bots/components/ChannelBotsPanel";
import { useChatView, useChatViewApi } from "../../features/chat-view/useChatView";
import { runCommandFromClick } from "../../features/commands/runtime/runFromClick";
import { PinnedMessagesPanel } from "../../features/messages/components/PinnedMessagesPanel";
import { ThreadPanel } from "../../features/threads/components/ThreadPanel";
import { SurfaceErrorBoundary } from "../../shared/ui/SurfaceErrorBoundary";
import { OverlayPanel } from "../components/OverlayPanel";

interface ChatPanelProps {
  workspaceId: string;
  conversationId: string;
}

/** The chat's pinned messages; the close button runs the command that shows and hides them. */
export function PinnedPanel({ workspaceId, conversationId }: ChatPanelProps) {
  return (
    <SurfaceErrorBoundary surface="Pinned messages" resetKeys={[conversationId]}>
      <PinnedMessagesPanel
        workspaceId={workspaceId}
        conversationId={conversationId}
        onClose={() => void runCommandFromClick("workspace.toggle_pinned_messages")}
      />
    </SurfaceErrorBoundary>
  );
}

/** Bots in this channel; the close button runs the command that shows and hides it. */
export function BotsPanel({ workspaceId, conversationId }: ChatPanelProps) {
  return (
    <SurfaceErrorBoundary surface="Bots in this channel" resetKeys={[conversationId]}>
      <ChannelBotsPanel
        workspaceId={workspaceId}
        conversationId={conversationId}
        onClose={() => void runCommandFromClick("workspace.toggle_channel_bots")}
      />
    </SurfaceErrorBoundary>
  );
}

/** The thread open in the view. */
export function ThreadPane() {
  const rootMessageId = useChatView((s) => s.selectedRootMessageId);
  return (
    <SurfaceErrorBoundary surface="Thread" resetKeys={[rootMessageId]}>
      <ThreadPanel />
    </SurfaceErrorBoundary>
  );
}

/** The pinned messages, the bots and the thread open in the view, each over its chat. */
export function ChatOverlays({
  workspaceId,
  conversationId,
  showThread,
}: ChatPanelProps & { showThread: boolean }) {
  const view = useChatViewApi();
  const pinnedPanelOpen = useChatView((s) => s.pinnedPanelOpen);
  const botsPanelOpen = useChatView((s) => s.botsPanelOpen);
  return (
    <>
      {pinnedPanelOpen && (
        <OverlayPanel label="Pinned messages" onClose={() => view.setPinnedPanelOpen(false)}>
          <PinnedPanel workspaceId={workspaceId} conversationId={conversationId} />
        </OverlayPanel>
      )}
      {botsPanelOpen && (
        <OverlayPanel label="Bots in this channel" onClose={() => view.setBotsPanelOpen(false)}>
          <BotsPanel workspaceId={workspaceId} conversationId={conversationId} />
        </OverlayPanel>
      )}
      {showThread && (
        <OverlayPanel label="Thread" onClose={view.closeThread}>
          <ThreadPane />
        </OverlayPanel>
      )}
    </>
  );
}
