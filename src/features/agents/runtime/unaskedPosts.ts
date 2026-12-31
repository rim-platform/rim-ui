/**
 * Tells the person of a message an agent posted without asking them: in the session that sent it,
 * or in a notice when no session in RIM did or it can't be told which. Either way they can open
 * the message and have RIM ask again.
 */

import { toast } from "../../../shared/toast";
import { windowHasFocus } from "../../../shared/utils/windowFocus";
import { openGivenMessage } from "../../projects/runtime/givenMessages";
import { useProjectsStore } from "../../projects/state/useProjectsStore";
import type { AgentSession } from "../acp/agentSession";
import { rimPlaceIds } from "../components/sessions/rimPlaces";
import { isLiveStatus, useRunningAgentSessionsStore } from "../state/useAgentSessionsStore";
import { useConnectedAgentsStore } from "../state/useConnectedAgentsStore";
import type { UnaskedPost } from "./agentChanges";
import { askAgain, postingHeldBy, postingHolderOf, type PostingHolder } from "./appPosting";
import { shownChannelName } from "./channelNames";
import { showInvisibleCharacters } from "./invisibleCharacters";
import { askAgainInWords, channelInWords } from "./postingWords";

/** How long the notice stays while the person is at the window, in milliseconds. */
const NOTICE_MS = 10_000;

/** Whether the session has an unfinished tool call that sends a message to the channel. */
function isSendingTo(session: AgentSession, workspaceId: string, channelId: string): boolean {
  return session.getSnapshot().transcript.some((item) => {
    if (item.kind !== "tool_call") return false;
    const { status, rawInput } = item.call;
    if (status !== "pending" && status !== "in_progress") return false;
    const ids = rimPlaceIds(rawInput);
    if (ids.workspaceId !== workspaceId || ids.channelId !== channelId) return false;
    // A read of the same channel names it too, without a text.
    return typeof (rawInput as Record<string, unknown>).text === "string";
  });
}

/**
 * The session the message came from: the agent's only live one, else the only one of them that is
 * sending to the channel.
 *
 * @returns The session, or `null` when there is none or it can't be told which.
 */
export function sessionOfPost(
  sessions: readonly AgentSession[],
  { agentId, workspaceId, channelId }: Omit<UnaskedPost, "agentName" | "messageId">,
): AgentSession | null {
  const own = sessions.filter((session) => {
    const { status, rimAgentId } = session.getSnapshot();
    return isLiveStatus(status) && rimAgentId === agentId;
  });
  if (own.length === 1) return own[0];
  const sending = own.filter((session) => isSendingTo(session, workspaceId, channelId));
  return sending.length === 1 ? sending[0] : null;
}

/** Shows the notice of a message no session in RIM can be shown to have sent. */
async function showNotice(post: UnaskedPost, holder: PostingHolder | null): Promise<void> {
  const { workspaceId, channelId, messageId } = post;
  const name = await shownChannelName(workspaceId, channelId);
  const where = channelInWords(name);
  const { agents } = useConnectedAgentsStore.getState();
  const { projects } = useProjectsStore.getState();
  toast.info(`${showInvisibleCharacters(post.agentName)} posted in ${where} without asking`, {
    id: `unasked-post-${messageId}`,
    action: {
      label: "Open message",
      onClick: () => openGivenMessage({ workspaceId, channelId, messageId }),
    },
    secondAction:
      holder === null
        ? undefined
        : {
            label: askAgainInWords(postingHeldBy(holder, agents, projects), name),
            onClick: () => {
              askAgain(holder, workspaceId, channelId);
              toast.success("RIM asks you again");
            },
          },
    // Away from the window it waits for the person.
    ...(windowHasFocus() ? { duration: NOTICE_MS } : { persistent: true }),
  });
}

/** Tells the person of a message an agent posted without asking them. */
export function tellUnaskedPost(post: UnaskedPost): void {
  const { workspaceId, channelId, messageId } = post;
  const sessions = Object.values(useRunningAgentSessionsStore.getState().sessions);
  const session = sessionOfPost(sessions, post);
  if (session !== null) session.notePosted({ workspaceId, channelId, messageId });
  else void showNotice(post, postingHolderOf(post.agentId));
}
