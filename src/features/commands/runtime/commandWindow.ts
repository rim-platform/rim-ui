/**
 * Which window a command of the person's runs in, when a chat is in a small window: the one that
 * shows what the command acts on, which is brought forward if it is another than they are in.
 */

import { useShellStore } from "../../../shell/state/useShellStore";
import { activeWindowId, setActiveWindow } from "../../../shared/utils/appWindows";
import { activeChatView, viewOfChat } from "../../chat-view/chatView";
import { mainChatView } from "../../chat-view/mainChatView";
import { isMacroId } from "../../macros/runtime/macroCommands";
import { isOpenPluginPanelCommand } from "../../plugins/pluginPanels";
import { openPluginSettingsTarget } from "../../plugins/pluginSettingsLink";
import { continueInMainWindow } from "../../windows/runtime/showMainWindow";
import { focusSmallWindow } from "../../windows/runtime/smallWindows";
import type { CommandContextInput } from "../types";
import {
  ASK_AGENT_ABOUT_CONVERSATION,
  ASK_AGENT_ABOUT_MESSAGE,
  SEND_CONVERSATION_TO_CLOUD,
  SEND_MESSAGE_TO_CLOUD,
} from "./appCommands/agentCommandIds";
import { OPEN_IN_WINDOW_COMMAND_ID } from "./appCommands/generalDefinitions";
import { argumentPromptName, hasLocalHandler } from "./commandDispatcher";

const SEARCH_IN_CHAT = "workspace.search_in_channel";

/** The commands that open something over a chat, also from a page that hides it. */
const OPENS_OVER_CHAT: ReadonlySet<string> = new Set([
  SEARCH_IN_CHAT,
  "workspace.toggle_pinned_messages",
  "workspace.toggle_channel_bots",
  "workspace.toggle_conversation_members",
  "workspace.toggle_lens_picker",
  "chat.apply_lens",
  "chat.open_invite",
  "admin.invite_member",
]);

/** The commands that show what they do in a chat's own list, thread or message box. */
const SHOWS_IN_CHAT: ReadonlySet<string> = new Set([
  "workspace.focus_composer",
  "workspace.focus_message_list",
  "workspace.reopen_last_thread",
  "chat.scroll_to_bottom",
  "chat.scroll_to_top",
  "chat.open_thread",
  "chat.start_reply",
  "chat.reply_to_selected_message",
  "chat.start_edit",
  "chat.edit_message",
  "chat.forward_message",
  "chat.report_message",
  "chat.delete_attachment",
  "chat.attach_file",
  "chat.insert_emoji",
  "chat.select_next_message",
  "chat.select_previous_message",
  "chat.select_first_message",
  "chat.select_last_message",
  "chat.toggle_fold",
]);

/** The other commands of this app's own that run where they are started in a chat's window. */
const STAYS_IN_CHAT: ReadonlySet<string> = new Set([
  OPEN_IN_WINDOW_COMMAND_ID,
  "app.minimize_window",
  "app.toggle_maximize_window",
  "app.close_window",
  "workspace.close_panel",
  "chat.copy_message_text",
  "chat.mark_as_unread",
  "chat.mark_conversation_unread",
  "chat.mark_all_as_read",
  "chat.clear_lens",
  "chat.accept_invitation",
  "chat.decline_invitation",
  "people.add_contact",
  "people.remove_contact",
  "people.block",
  "people.accept_request",
  "people.ignore_request",
  "people.report_request",
  "people.read_request_first",
  "bots.new_webhook",
  "agents.allow_in_encrypted_conversation",
  ASK_AGENT_ABOUT_MESSAGE,
  ASK_AGENT_ABOUT_CONVERSATION,
  SEND_MESSAGE_TO_CLOUD,
  SEND_CONVERSATION_TO_CLOUD,
]);

/** The commands that go to a chat, and so to the window it is in, by themselves. */
const GOES_TO_A_CHAT: ReadonlySet<string> = new Set([
  "people.message",
  "workspace.navigate_to_channel",
  "workspace.navigate_to_dm",
  "workspace.next_unread_channel",
  "workspace.previous_unread_channel",
  "workspace.cycle_recent_activity",
]);

/** Whether a command started in a chat's window runs there; any other needs the main window. */
function runsInChatWindow(commandId: string, args: Record<string, unknown> | undefined): boolean {
  if (OPENS_OVER_CHAT.has(commandId) || SHOWS_IN_CHAT.has(commandId)) return true;
  if (STAYS_IN_CHAT.has(commandId) || isMacroId(commandId)) return true;
  // What a command lacks is asked for in the command palette or the search of the main window.
  const prompted = argumentPromptName(commandId) !== undefined;
  const given = args !== undefined && Object.keys(args).length > 0;
  if (GOES_TO_A_CHAT.has(commandId)) return given || !prompted;
  if (isOpenPluginPanelCommand(commandId) || openPluginSettingsTarget(commandId)) return false;
  return !hasLocalHandler(commandId) && !prompted;
}

/** Whether a command started in the main window belongs in the window of `context`'s chat. */
function belongsToChatWindow(commandId: string, context: CommandContextInput): boolean {
  const { kind } = useShellStore.getState().mainSurface;
  // Settings has a search field of its own, which the key goes to.
  if (commandId === SEARCH_IN_CHAT && kind === "settings") return false;
  if (OPENS_OVER_CHAT.has(commandId)) return true;
  const selected = mainChatView.getState().conversationId === context.conversationId;
  return SHOWS_IN_CHAT.has(commandId) && (kind === "conversation" || !selected);
}

/**
 * Goes to the window a command runs in, before it does. From a chat's window any command but the
 * chat's own goes on in the main window, and from elsewhere a command that shows something in a
 * chat goes to the chat's window, if it has one. In an agent session's window the rest stay where
 * they are.
 *
 * @param commandId - The command the person started.
 * @param context - Where it acts, read before this.
 * @param args - What it was started with.
 */
export function goToCommandWindow(
  commandId: string,
  context: CommandContextInput,
  args?: Record<string, unknown>,
): void {
  if (activeChatView().windowId !== null) {
    if (!runsInChatWindow(commandId, args)) continueInMainWindow();
    return;
  }
  const { windowId } = viewOfChat(context);
  if (windowId === null || windowId === activeWindowId()) return;
  if (!belongsToChatWindow(commandId, context)) return;
  setActiveWindow(windowId);
  focusSmallWindow(windowId);
}
