import { useConversationDialogStore } from "../../conversations/state/useConversationDialogStore";
import { useIsOwner } from "../../workspaces/api/useMyServerRole";
import { Button } from "../../../shared/ui/Button";

/** Shown to a workspace's owners at the top of an empty channel: invite people to the workspace. */
export function InviteTeamCard({ workspaceId }: { workspaceId: string }) {
  const isOwner = useIsOwner(workspaceId);
  if (!isOwner) return null;
  return (
    <div
      data-testid="invite-team-card"
      className="mx-auto mb-6 flex max-w-sm flex-col items-center gap-2 rounded-lg border border-rim-line bg-rim-panel px-4 py-4 text-center"
    >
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
