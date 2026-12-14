/** The tabs of the Settings page, and which of them a person is offered. */

export type SettingsTab =
  | "profile"
  | "keybinds"
  | "keyboard"
  | "commands"
  | "macros"
  | "pipelines"
  | "plugins"
  | "plugin-ai"
  | "emoji"
  | "bots"
  | "state"
  | "agents"
  | "agent"
  | "messages"
  | "direct-messages"
  | "notifications"
  | "history"
  | "workspace"
  | "security"
  | "desktop"
  | "contacts"
  | "account"
  | "language"
  | "relay-identity"
  | "plugin-dev"
  | "workspace-moderation"
  | "moderation"
  | "about";

/** Settings of the assistant and of agents, which run in the desktop app only. */
const AGENT_TABS: readonly SettingsTab[] = ["agents", "agent", "plugin-ai"];

/** Tabs that edit what only a workspace has: hidden in a direct space. */
const WORKSPACE_ONLY_TABS: readonly SettingsTab[] = [
  "pipelines",
  "state",
  "emoji",
  "workspace",
  "workspace-moderation",
  "bots",
];

/** Sections of the settings navigation, in display order. */
export const SETTINGS_GROUPS = [
  "You",
  "Messaging",
  "Shortcuts & automation",
  "Tools & AI",
  "Workspace",
  "Instance",
  "Advanced",
  "About",
] as const;

export type SettingsGroup = (typeof SETTINGS_GROUPS)[number];

/** The group folded by default in the settings navigation. */
export const ADVANCED_GROUP: SettingsGroup = "Advanced";

/** One entry of the settings navigation. */
export interface SettingsTabEntry {
  key: SettingsTab;
  label: string;
  group: SettingsGroup;
  /** Other words people type for this tab, found by the Settings search. */
  keywords?: readonly string[];
}

/** The tabs listed in the settings navigation, in display order. */
export const SETTINGS_TABS: SettingsTabEntry[] = [
  {
    key: "profile",
    label: "Profile",
    group: "You",
    keywords: [
      "name",
      "avatar",
      "picture",
      "photo",
      "bio",
      "status",
      "away",
      "do not disturb",
      "presence",
      "availability",
    ],
  },
  {
    key: "account",
    label: "Account & devices",
    group: "You",
    keywords: ["sign out", "log out", "session", "device", "devices"],
  },
  {
    key: "language",
    label: "Language & time",
    group: "You",
    keywords: [
      "date",
      "time",
      "clock",
      "12-hour",
      "24-hour",
      "24 hour",
      "24h",
      "12h",
      "am pm",
      "format",
      "locale",
    ],
  },
  {
    key: "security",
    label: "Security",
    group: "You",
    keywords: ["password", "2fa", "key", "identity", "backup", "session"],
  },
  {
    key: "desktop",
    label: "Desktop",
    group: "You",
    keywords: [
      "tray",
      "autostart",
      "startup",
      "start at login",
      "close window",
      "minimize",
      "badge",
    ],
  },
  { key: "contacts", label: "Contacts", group: "You", keywords: ["people", "friends", "relay"] },
  {
    key: "messages",
    label: "Messages",
    group: "Messaging",
    keywords: ["media", "images", "unread"],
  },
  {
    key: "direct-messages",
    label: "Direct messages",
    group: "Messaging",
    keywords: ["dm", "privacy", "strangers", "who can message me"],
  },
  {
    key: "notifications",
    label: "Notifications",
    group: "Messaging",
    keywords: ["sound", "mute", "alerts", "mentions", "push"],
  },
  {
    key: "history",
    label: "History",
    group: "Messaging",
    keywords: ["archive", "backup", "export"],
  },
  { key: "emoji", label: "Emoji", group: "Messaging", keywords: ["custom emoji", "reactions"] },
  {
    key: "keyboard",
    label: "Keyboard & shortcuts",
    group: "Shortcuts & automation",
    keywords: [
      "keybinds",
      "hotkeys",
      "vim",
      "keys",
      "keystroke",
      "key binding",
      "status bar",
      "keyboard status",
    ],
  },
  {
    key: "commands",
    label: "Commands",
    group: "Shortcuts & automation",
    keywords: ["slash", "custom commands"],
  },
  {
    key: "macros",
    label: "Macros",
    group: "Shortcuts & automation",
    keywords: ["automation", "snippets"],
  },
  {
    key: "pipelines",
    label: "Pipelines",
    group: "Shortcuts & automation",
    keywords: ["automation", "triggers"],
  },
  {
    key: "plugins",
    label: "Plugins",
    group: "Tools & AI",
    keywords: ["extensions", "install", "marketplace", "add-ons"],
  },
  {
    key: "agent",
    label: "Assistant",
    group: "Tools & AI",
    keywords: ["ai", "assistant", "model", "api key", "token"],
  },
  {
    key: "agents",
    label: "Agents",
    group: "Tools & AI",
    keywords: ["claude", "codex", "copilot", "mcp", "coding agent", "token", "pairing"],
  },
  {
    key: "workspace",
    label: "Workspace",
    group: "Workspace",
    keywords: ["invite", "owner", "delete", "name", "public link", "rename"],
  },
  {
    key: "workspace-moderation",
    label: "Moderation",
    group: "Workspace",
    keywords: ["ban", "report", "join requests", "kick"],
  },
  {
    key: "bots",
    label: "Bots & webhooks",
    group: "Workspace",
    keywords: ["webhook", "integration", "token"],
  },
  {
    key: "moderation",
    label: "Instance moderation",
    group: "Instance",
    keywords: ["operator", "instance", "abuse"],
  },
  {
    key: "state",
    label: "State",
    group: "Advanced",
    keywords: ["variables", "values", "counter"],
  },
  {
    key: "relay-identity",
    label: "Relay & identity",
    group: "Advanced",
    keywords: ["relay", "move", "backup", "identity key", "card"],
  },
  {
    key: "plugin-dev",
    label: "Plugin development",
    group: "Advanced",
    keywords: ["folder", "git", "develop", "sign", "publish", "build"],
  },
  {
    key: "about",
    label: "About",
    group: "About",
    keywords: ["version", "update", "licenses", "logs", "notices"],
  },
];

/**
 * A section of a listed tab that Settings can be opened on by its own tab key, from a command or
 * a link: `shownIn` is the tab it is part of, `label` names it in its command's title and
 * `description` is that command's description.
 */
export interface SettingsSectionTab {
  key: SettingsTab;
  label: string;
  description: string;
  shownIn: SettingsTab;
}

/** The sections of listed tabs that keep a tab key of their own. */
export const SETTINGS_SECTION_TABS: readonly SettingsSectionTab[] = [
  {
    key: "plugin-ai",
    label: "Assistant's plugin commands",
    description: "Open Settings > Assistant at the plugin commands it may run",
    shownIn: "agent",
  },
  {
    key: "keybinds",
    label: "Keybinds",
    description: "Open Settings > Keyboard & shortcuts at your keybinds",
    shownIn: "keyboard",
  },
];

/**
 * The listed tab that shows `key`: the tab a section belongs to, else `key` itself.
 *
 * @param key - A tab key, listed or a section's.
 * @returns The key of the tab in the navigation.
 */
export function listedSettingsTab(key: SettingsTab): SettingsTab {
  return SETTINGS_SECTION_TABS.find((section) => section.key === key)?.shownIn ?? key;
}

/** What decides which settings tabs a person is offered. */
export interface SettingsTabAccess {
  canModerate: boolean;
  isOperator: boolean;
  customEmoji: boolean;
  botsManageable: boolean;
  agentAvailable: boolean;
  desktopShellAvailable: boolean;
  inDirectSpace: boolean;
  /** Whether the home server keeps the person's macros as their own commands, which Macros edits. */
  accountMacros: boolean;
  /** Whether this app runs plugins as local processes, which Plugin development installs. */
  pluginHost: boolean;
}

/**
 * The settings tabs offered under `access`, in display order.
 *
 * @param access - The person's role, the server's features and where they are.
 */
export function visibleSettingsTabs(access: SettingsTabAccess): SettingsTabEntry[] {
  return SETTINGS_TABS.filter(
    (tab) =>
      (!["workspace", "workspace-moderation"].includes(tab.key) || access.canModerate) &&
      (tab.key !== "moderation" || access.isOperator) &&
      (tab.key !== "emoji" || access.customEmoji) &&
      (tab.key !== "bots" || access.botsManageable) &&
      (!AGENT_TABS.includes(tab.key) || access.agentAvailable) &&
      (tab.key !== "desktop" || access.desktopShellAvailable) &&
      (tab.key !== "plugin-dev" || access.pluginHost) &&
      (tab.key !== "commands" || !access.accountMacros) &&
      !(access.inDirectSpace && WORKSPACE_ONLY_TABS.includes(tab.key)),
  );
}

/**
 * The id of the command that opens Settings on `key`: the key lowercased, every run of
 * characters outside `a-z0-9` replaced by one underscore.
 */
export function settingsTabCommandId(key: SettingsTab): string {
  return `settings.open.${key.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
}
