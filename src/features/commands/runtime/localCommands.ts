import { QUIT_COMMAND_ID } from "../../desktop-shell/availability";
import type { CommandDefinition } from "../types";
import { AGENT_COMMANDS } from "./appCommands/agents";
import { CONVERSATION_COMMANDS } from "./appCommands/conversation";
import { localCommand, PLUGIN_RUNNABLE } from "./appCommands/localCommand";
import { GENERAL_COMMANDS } from "./appCommands/generalDefinitions";
import { MANAGE_COMMANDS } from "./appCommands/manage";
import { PROJECT_COMMANDS } from "./appCommands/projects";

/**
 * Commands that exist only in this app. The server does not list them, so the palette and the
 * keybind picker add them here. A keybind to one is kept on the connected server when it lists
 * the `app_command_keybinds` capability, which stores it without running it and serves it in
 * every workspace, and on this device for an older server.
 */
export const LOCAL_COMMANDS: readonly CommandDefinition[] = [
  localCommand(
    "workspace.show_shortcuts",
    "View",
    "Show keyboard shortcuts",
    "List every shortcut that works right now",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.toggle_vim_mode",
    "View",
    "Toggle Vim mode",
    "Turn the modal normal and insert layer on or off",
  ),
  localCommand(
    "workspace.previous_unread_channel",
    "Navigation",
    "Previous unread conversation",
    "Go to the previous conversation with unread messages",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.navigate_panel_left",
    "Navigation",
    "Focus the pane to the left",
    "Move keyboard focus to the pane on the left",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.navigate_panel_right",
    "Navigation",
    "Focus the pane to the right",
    "Move keyboard focus to the pane on the right",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.cycle_layout_preset",
    "View",
    "Cycle layout preset",
    "Switch to the next saved layout",
  ),
  localCommand(
    "workspace.toggle_zen_mode",
    "View",
    "Toggle zen mode",
    "Hide everything but the timeline",
  ),
  localCommand(
    "workspace.back_to_workspace",
    "Navigation",
    "Back to workspace",
    "Return to the workspace and conversation a direct message was opened from",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.cycle_display_density",
    "View",
    "Cycle display density",
    "Switch between comfortable, compact and ultra compact",
  ),
  localCommand(
    "workspace.rename",
    "Workspace",
    "Rename workspace…",
    "Give the open workspace a new name",
  ),
  localCommand(
    "workspace.open_bots",
    "Bots & Webhooks",
    "Open bots",
    "Open the workspace's bots in Settings",
  ),
  localCommand("workspace.leave", "Workspace", "Leave workspace…", "Leave the open workspace"),
  localCommand(
    "workspace.open_agents",
    "Agents",
    "Open Agents",
    "Connect programs, choose what they can read and see their runs",
  ),
  localCommand(
    "workspace.open_unreads",
    "Unreads",
    "Open Unreads",
    "See everything you haven't read across your workspaces",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.unreads_next",
    "Unreads",
    "Unreads: Next message",
    "Select the next message on the Unreads page",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.unreads_previous",
    "Unreads",
    "Unreads: Previous message",
    "Select the previous message on the Unreads page",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.unreads_mark_group",
    "Unreads",
    "Unreads: Mark conversation as read",
    "Mark the selected conversation read up to the newest message shown",
  ),
  localCommand(
    "workspace.unreads_open",
    "Unreads",
    "Unreads: Open message",
    "Open the selected message in its conversation",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.unreads_undo",
    "Unreads",
    "Unreads: Undo",
    "Take back the last mark while it is still waiting",
  ),
  localCommand(
    "workspace.open_home",
    "Home",
    "Open Home",
    "See what needs you across your workspaces",
    true,
    PLUGIN_RUNNABLE,
  ),
  // Changing Home is the person's own act from the palette or Home, never a keybind's.
  localCommand(
    "workspace.edit_home",
    "Home",
    "Edit Home",
    "Move, resize, add and remove the boxes on Home",
    false,
  ),
  localCommand(
    "workspace.open_audit_log",
    "Workspace",
    "Open Audit log",
    "Open the workspace's record of who did what",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.open_message_requests",
    "People",
    "Open message requests",
    "Open the direct message requests waiting for an answer",
  ),
  localCommand(
    "workspace.toggle_pinned_messages",
    "Conversations",
    "Toggle pinned messages",
    "Show or hide the open conversation's pinned messages",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.toggle_channel_bots",
    "Bots & Webhooks",
    "Toggle bots in this channel",
    "Show or hide the bots in the open channel and what their adders say",
  ),
  localCommand(
    "workspace.toggle_notifications",
    "Notifications",
    "Toggle notifications",
    "Show or hide the notification inbox",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.toggle_conversation_members",
    "Conversations",
    "Toggle conversation members",
    "Show or hide the open conversation's members",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.toggle_member_directory",
    "Workspace",
    "Toggle workspace members",
    "Show or hide the workspace's member directory",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.toggle_lens_picker",
    "Conversations",
    "Toggle channel lenses",
    "Show or hide the open channel's lenses",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.go_back",
    "Navigation",
    "Go back",
    "Open the place you were before this one",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.go_forward",
    "Navigation",
    "Go forward",
    "Open the place you went back from",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(QUIT_COMMAND_ID, "App", "Quit RIM", "Stop RIM completely, including in the tray"),
  ...CONVERSATION_COMMANDS,
  ...GENERAL_COMMANDS,
  ...AGENT_COMMANDS,
  ...PROJECT_COMMANDS,
  ...MANAGE_COMMANDS,
];

const LOCAL_COMMAND_IDS = new Set(LOCAL_COMMANDS.map((command) => command.id));

/**
 * The id prefixes of commands this app runs itself. A keybind to an id under one of them runs
 * here, not on the server, while the command lists have not loaded.
 */
export const LOCAL_COMMAND_NAMESPACES: readonly string[] = [
  "workspace.",
  "chat.",
  "admin.",
  "plugin.",
];

/** Whether `commandId` is under one of {@link LOCAL_COMMAND_NAMESPACES}. */
export function inLocalCommandNamespace(commandId: string): boolean {
  return LOCAL_COMMAND_NAMESPACES.some((prefix) => commandId.startsWith(prefix));
}

/** Whether `commandId` is one of this app's own commands. */
export function isLocalCommand(commandId: string): boolean {
  return LOCAL_COMMAND_IDS.has(commandId);
}

/**
 * Titles of server commands this app runs as its own action, for the surfaces that run them
 * here.
 */
export const CLIENT_COMMAND_LABELS: Readonly<
  Record<string, { title: string; description: string; category?: string }>
> = {
  "chat.create_group": {
    title: "New message",
    description: "Start a direct message or a group conversation.",
  },
  "workspace.previous_channel": {
    title: "Previous conversation",
    description: "Go to the conversation above in the sidebar.",
  },
  "workspace.next_channel": {
    title: "Next conversation",
    description: "Go to the conversation below in the sidebar.",
  },
  "workspace.open_marketplace": {
    title: "Browse plugins",
    description: "Install plugins from a link or your workspace's registry, and manage them",
  },
  "workspace.next_unread_channel": {
    title: "Next unread conversation",
    description: "Go to the next conversation with unread messages.",
  },
  "workspace.open_agent": {
    title: "Open Assistant",
    description: "Open the assistant panel",
    category: "Assistant",
  },
};

/** `cmd` with the title and description this app shows for it, when it has its own. */
export function withClientLabel<T extends { id: string; title: string; description: string }>(
  cmd: T,
): T {
  const label = CLIENT_COMMAND_LABELS[cmd.id];
  return label ? { ...cmd, ...label } : cmd;
}

/**
 * The server's titles of the built-in commands a keybind can name, as its registry declares
 * them.
 */
const SERVER_COMMAND_TITLES: Readonly<Record<string, string>> = {
  "workspace.open_command_palette": "Open command palette",
  "workspace.open_settings": "Open Settings",
  "workspace.search_in_channel": "Search in channel",
  "workspace.open_search": "Open search",
  "workspace.open_marketplace": "Browse plugins",
  "workspace.open_agent": "Open Assistant",
  "workspace.cycle_recent_activity": "Cycle recent activity",
  "workspace.toggle_sidebar": "Toggle sidebar",
  "workspace.reopen_last_thread": "Reopen last thread",
  "workspace.focus_composer": "Focus composer",
  "workspace.focus_message_list": "Focus message list",
  "workspace.navigate_to_channel": "Navigate to channel",
  "workspace.previous_channel": "Previous conversation",
  "workspace.next_channel": "Next conversation",
  "workspace.next_unread_channel": "Next unread conversation",
  "workspace.close_panel": "Close panel",
  "chat.create_channel": "Create channel",
  "chat.create_group": "Create group",
  "chat.mark_all_as_read": "Mark all as read",
};

/**
 * Titles of the built-in commands a keybind can name without the server's command list, for
 * showing a binding when the list has not loaded or the server is out of reach. Each is the
 * title the loaded list shows for it: this app's own, else the server's.
 */
export const BUILT_IN_COMMAND_TITLES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(LOCAL_COMMANDS.map((command) => [command.id, command.title])),
  ...Object.fromEntries(
    Object.entries(SERVER_COMMAND_TITLES).map(([id, title]) => [
      id,
      withClientLabel({ id, title, description: "" }).title,
    ]),
  ),
};
