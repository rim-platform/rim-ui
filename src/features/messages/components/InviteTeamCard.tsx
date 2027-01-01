import { X } from "lucide-react";

import { useChatViewApi } from "../../chat-view/useChatView";
import { useConversationDialogStore } from "../../conversations/state/useConversationDialogStore";
import { useIsOwner } from "../../workspaces/api/useMyServerRole";
import { Button } from "../../../shared/ui/Button";
import { useWorkspaceInvited } from "../../home/useWorkspaceInvited";
import { useInviteCardDismissStore } from "../state/useInviteCardDismissStore";

/**
 * Shown to a workspace's owners at the top of an empty channel until someone is invited: invite
 * people to the workspace. Hiding it keeps it hidden for that workspace on this device; Invite people beside the
 * workspace's name still opens the same dialog.
 */
export function InviteTeamCard({ workspaceId }: { workspaceId: string }) {
  const view = useChatViewApi();
  const isOwner = useIsOwner(workspaceId);
  const dismissed = useInviteCardDismissStore((state) => state.dismissed[workspaceId] === true);
  const invited = useWorkspaceInvited(workspaceId, isOwner);
  if (!isOwner || dismissed || invited) return null;
  return (
    <div
      data-testid="invite-team-card"
      className="relative mx-auto mb-6 flex max-w-sm flex-col items-center gap-2 rounded-lg border border-rim-line bg-rim-panel px-4 py-4 text-center"
    >
      <button
        type="button"
        aria-label="Hide Invite your team"
        title="Hide"
        onClick={() => {
          useInviteCardDismissStore.getState().dismiss(workspaceId);
          view.document.querySelector<HTMLElement>("[data-composer-input]")?.focus();
        }}
        className="absolute right-2 top-2 rounded p-1 text-rim-text-muted transition hover:bg-white/5 hover:text-rim-text"
      >
        <X aria-hidden className="h-4 w-4" />
      </button>
      <h3 className="text-sm font-medium text-rim-text">Invite your team</h3>
      <p className="text-sm text-rim-text-muted">People you invite land in this workspace.</p>
      <Button
        variant="primary"
        onClick={() => useConversationDialogStore.getState().openInvite(workspaceId)}
      >
        Invite people
      </Button>
    </div>
  );
}
