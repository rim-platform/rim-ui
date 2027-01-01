import type { TargetPickerKind } from "../../state/useCommandStore";
import type { CommandDefinition } from "../../types";
import { OPEN_IN_NEW_WINDOW } from "../../../windows/runtime/windowWords";
import { localCommand, PLUGIN_RUNNABLE } from "./localCommand";
import {
  SETTINGS_SECTION_TABS,
  SETTINGS_TABS,
  settingsTabCommandId,
} from "../../../settings/settingsTabs";

/**
 * The Settings pages a plugin may be granted opening: none about the account's keys and
 * sign-in, plugins, agents, moderation, bots, contacts, direct messages or the workspace.
 */
const PLUGIN_OPENABLE_SETTINGS_TABS: ReadonlySet<string> = new Set([
  "profile",
  "desktop",
  "messages",
  "notifications",
  "history",
  "keybinds",
  "keyboard",
  "commands",
  "macros",
  "pipelines",
  "state",
  "emoji",
  "about",
]);

const SETTINGS_TAB_COMMANDS: CommandDefinition[] = SETTINGS_TABS.map((tab) =>
  localCommand(
    settingsTabCommandId(tab.key),
    tab.group === "Workspace" ? "Workspace" : "App",
    `Settings: ${tab.label}`,
    `Open Settings on the ${tab.label} page`,
    true,
    PLUGIN_OPENABLE_SETTINGS_TABS.has(tab.key) ? PLUGIN_RUNNABLE : {},
  ),
);

/**
 * The commands that open Settings on a section of a tab, such as the assistant's plugin commands
 * or the keybinds.
 */
const SETTINGS_SECTION_COMMANDS: CommandDefinition[] = SETTINGS_SECTION_TABS.map((section) =>
  localCommand(
    settingsTabCommandId(section.key),
    "App",
    `Settings: ${section.label}`,
    section.description,
    true,
    PLUGIN_OPENABLE_SETTINGS_TABS.has(section.key) ? PLUGIN_RUNNABLE : {},
  ),
);

export const DISCOVER_PLUGINS_COMMAND_ID = "plugins.discover";

/** The command that opens the chat or the agent session on screen in a window of its own. */
export const OPEN_IN_WINDOW_COMMAND_ID = "workspace.open_in_window";

/** The commands for opening Settings pages, the workspace, status, profiles, updates and more. */
export const GENERAL_COMMANDS: CommandDefinition[] = [
  localCommand(
    DISCOVER_PLUGINS_COMMAND_ID,
    "Plugins",
    "Discover plugins",
    "Find plugins to add to your workspace",
  ),
  localCommand(
    "plugins.open_settings",
    "Plugins",
    "Open plugin settings",
    "Manage the installed plugins",
  ),
  localCommand(
    "workspace.open_direct_messages",
    "Navigation",
    "Open direct messages",
    "Switch to your direct messages",
    true,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "workspace.add",
    "Workspace",
    "Add a workspace…",
    "Create a workspace or join one with an invite",
    false,
  ),
  localCommand(
    "workspace.open_workspace_settings",
    "Workspace",
    "Open workspace settings",
    "Open the settings of the open workspace",
  ),
  localCommand(
    "workspace.open_join_requests",
    "Workspace",
    "Open join requests",
    "See who asked to join the open workspace",
  ),
  localCommand(
    OPEN_IN_WINDOW_COMMAND_ID,
    "View",
    OPEN_IN_NEW_WINDOW,
    "Move the open conversation or agent session into a window of its own",
  ),
  localCommand("people.set_status", "People", "Set status…", "Choose or clear your status", false),
  localCommand(
    "people.view_profile",
    "People",
    "View profile…",
    "Pick a person and see their profile",
    false,
    PLUGIN_RUNNABLE,
  ),
  localCommand(
    "people.message",
    "People",
    "Message someone…",
    "Pick a person and open your direct message",
    false,
  ),
  localCommand("app.sign_out", "App", "Sign out…", "Sign out of this device", false),
  localCommand(
    "app.check_for_updates",
    "App",
    "Check for updates",
    "Look for a newer version of RIM",
  ),
  localCommand(
    "app.restart_to_update",
    "App",
    "Restart to update",
    "Install the downloaded update and restart",
  ),
  localCommand(
    "app.open_log_folder",
    "App",
    "Open log folder",
    "Show the folder with RIM's log files",
  ),
  localCommand("app.minimize_window", "App", "Minimize window", "Minimize the RIM window"),
  localCommand(
    "app.toggle_maximize_window",
    "App",
    "Maximize or restore window",
    "Maximize the RIM window, or restore it",
  ),
  localCommand(
    "app.close_window",
    "App",
    "Close window",
    "Close the RIM window, as its close button does",
  ),
  ...SETTINGS_TAB_COMMANDS,
  ...SETTINGS_SECTION_COMMANDS,
  localCommand(
    "settings.find",
    "App",
    "Find a setting",
    "Open Settings with the search field ready",
    false,
  ),
  localCommand(
    "settings.assign_keybind",
    "App",
    "Assign keybind…",
    "Give the open conversation, or the open workspace, a keystroke",
    false,
  ),
  localCommand(
    "settings.back_up_history",
    "App",
    "Back up history now",
    "Write your new message history to the archive now",
  ),
  localCommand("app.run_macro", "App", "Run macro…", "Pick one of your macros and run it", false),
  localCommand(
    "app.toggle_pipeline",
    "App",
    "Turn pipeline on or off…",
    "Pick a pipeline of the open workspace and switch it",
    false,
  ),
];

/** The target each picker command asks for, and the argument it gets it as. */
export const GENERAL_ARGUMENT_PROMPTS: Record<
  string,
  { argument: string; alias?: string; picker: TargetPickerKind }
> = {
  "people.view_profile": { argument: "user_id", alias: "userId", picker: "member" },
  "people.message": { argument: "user_id", alias: "userId", picker: "messageableMember" },
  "app.run_macro": { argument: "macro_id", alias: "macroId", picker: "macro" },
  "app.toggle_pipeline": { argument: "pipeline_id", alias: "pipelineId", picker: "pipeline" },
};
