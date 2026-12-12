import { useShellStore } from "../../../shell/state/useShellStore";
import { BROWSE_FILTER, fetchChannels } from "../../conversations/api/useChannels";
import { useWorkspaceStore } from "../state/useWorkspaceStore";

/**
 * Selects the first channel of a workspace that is open, so a new workspace lands in its
 * channel. A failed fetch, a workspace without channels, or a person who has moved on to another
 * workspace or conversation meanwhile leaves the selection as it is.
 */
export async function openFirstChannel(workspaceId: string): Promise<void> {
  try {
    const page = await fetchChannels(workspaceId, BROWSE_FILTER);
    const first = page.items.find((c) => !c.archivedAt);
    const shell = useShellStore.getState();
    const stillHere =
      useWorkspaceStore.getState().workspaceId === workspaceId &&
      shell.selectedConversationId === null;
    if (first && stillHere) shell.setSelectedConversationId(first.id);
  } catch {
    // The workspace is open without a channel, as before.
  }
}
