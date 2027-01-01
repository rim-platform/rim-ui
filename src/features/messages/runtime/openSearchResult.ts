import type { SearchMessageItem } from "../api/useSearchMessages";
import { openMessage } from "./openMessage";

/**
 * Opens a search result: its workspace when another one is open, its conversation, and the
 * message highlighted there, or in its thread for a reply.
 *
 * @param message - The result to open.
 */
export function openSearchResult(message: SearchMessageItem): void {
  openMessage({
    workspaceId: message.serverId,
    conversationId: message.conversationId,
    messageId: message.id,
    rootMessageId: message.rootMessageId,
  });
}
