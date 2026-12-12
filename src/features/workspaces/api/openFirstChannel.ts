import { useShellStore } from "../../../shell/state/useShellStore";
import { BROWSE_FILTER, fetchChannels } from "../../conversations/api/useChannels";

/**
 * Selects the first channel of a workspace that is open, so a new workspace lands in its
 * channel. A failed fetch or a workspace without channels leaves the selection as it is.
 */
export async function openFirstChannel(workspaceId: string): Promise<void> {
  try {
    const page = await fetchChannels(workspaceId, BROWSE_FILTER);
    const first = page.items.find((c) => !c.archivedAt);
    if (first) useShellStore.getState().setSelectedConversationId(first.id);
  } catch {
    // The workspace is open without a channel, as before.
  }
}
