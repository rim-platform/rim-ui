import { BackToWorkspaceButton } from "../../../shell/components/ConversationHeader";
import { MAIN_PANEL_PROPS } from "../../../shell/layouts/mainPanelProps";
import { useChatView } from "../../chat-view/useChatView";
import { useConversationName } from "../../conversations/hooks/useConversationName";
import { OwnWindowNote } from "./OwnWindowNote";

/** What the main window shows of its chat while that is in a window of its own. */
export function ChatWindowNote({ windowId }: { windowId: string }) {
  const workspaceId = useChatView((s) => s.workspaceId);
  const conversationId = useChatView((s) => s.conversationId);
  const name = useConversationName(workspaceId, conversationId);
  return (
    <div {...MAIN_PANEL_PROPS} className="flex min-h-0 flex-1 flex-col outline-none">
      <div className="flex min-h-10 items-center gap-3 border-b border-rim-line px-4">
        <BackToWorkspaceButton />
        <span className="min-w-0 truncate text-sm text-rim-text-muted">{name}</span>
      </div>
      <OwnWindowNote what="This chat" windowId={windowId} />
    </div>
  );
}
