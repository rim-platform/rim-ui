import { useConversation } from "../../conversations/api/useConversation";
import { useMyServers } from "../../workspaces/api/useMyServers";
import type { AskSubject } from "../runtime/askContext";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";

/**
 * The channel, or the first message of the thread, a box addressed to a lead gives a link to.
 *
 * @param rootMessageId - The thread's first message, or `null` in a channel.
 * @returns It, and the channel's name as it is shown, with its "#".
 */
export function useBoxSubject(
  workspaceId: string,
  conversationId: string,
  rootMessageId: string | null,
): { subject: AskSubject; channel: string } {
  const { data: conversation } = useConversation(workspaceId, conversationId);
  const { data: servers } = useMyServers();
  const channelName = conversation?.title ?? "channel";
  return {
    subject: {
      workspaceId,
      conversationId,
      messageId: rootMessageId,
      channelName,
      workspaceName: servers?.find((server) => server.id === workspaceId)?.name ?? "this workspace",
    },
    channel: `#${showInvisibleCharacters(channelName)}`,
  };
}
