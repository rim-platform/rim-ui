import type { CommandContextInput } from "../types";
import { activeChatView, type ChatView } from "../../chat-view/chatView";
import { openThreadId } from "../../threads/api/openThreadId";
import { useSelectedMessageStore } from "../../messages/state/useSelectedMessageStore";

/**
 * What a surface acts on in place of the open conversation, as a context menu or a row does: a
 * workspace, a conversation in it, or a message there.
 */
export interface CommandContextTarget {
  workspaceId: string;
  /** The conversation; left out for a control that acts on the workspace itself. */
  conversationId?: string;
  /** The message's thread, when it has one. */
  threadId?: string;
  selectedMessageId?: string;
}

/**
 * The context of a command run from `view`, as `executeCommand` takes it in `commandContext`: the
 * view's workspace, its conversation, the thread open beside it, the message selected in that
 * conversation's message list and the focused surface. `threadId` is the thread's own id and is
 * left out until the open thread exists and has loaded; the selected message is left out when it
 * is in another workspace or conversation. A `target` replaces the workspace, conversation,
 * thread and selected message with its own; the focused surface stays. The selected text and the
 * active panel are never set, as no store holds them.
 *
 * @param view - The view the command is run from.
 * @param target - The workspace, conversation or message the surface acts on, when it names one.
 * @returns The context with only its known fields set; empty when no workspace is selected and
 *   no target is given.
 */
export function commandContextIn(
  view: ChatView,
  target?: CommandContextTarget,
): CommandContextInput {
  const shown = view.getState();
  const workspaceId = target?.workspaceId ?? shown.workspaceId;
  if (!workspaceId) return {};

  const ctx: CommandContextInput = { workspaceId };
  if (target) {
    if (target.conversationId) ctx.conversationId = target.conversationId;
    if (target.threadId) ctx.threadId = target.threadId;
    if (target.selectedMessageId) ctx.selectedMessageId = target.selectedMessageId;
  } else if (shown.conversationId) {
    ctx.conversationId = shown.conversationId;
    const threadId = openThreadId(workspaceId, shown.conversationId);
    if (threadId) ctx.threadId = threadId;
    const selection = useSelectedMessageStore.getState().selections[shown.conversationId];
    if (selection?.workspaceId === workspaceId) ctx.selectedMessageId = selection.messageId;
  }
  if (shown.focusedSurface) {
    ctx.focusedSurface = shown.focusedSurface;
  }

  return ctx;
}

/**
 * {@link commandContextIn} the window the person used last, for a command they start now.
 *
 * @param target - The workspace, conversation or message the surface acts on, when it names one.
 */
export function currentCommandContext(target?: CommandContextTarget): CommandContextInput {
  return commandContextIn(activeChatView(), target);
}
