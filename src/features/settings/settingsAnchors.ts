import type { SettingsTab } from "./settingsTabs";

/** A section of a settings tab that the Settings search can jump to. */
export interface SettingsAnchor {
  /** `<tab>.<kebab-slug>`; the section's heading carries it as `data-settings-anchor`. */
  id: string;
  label: string;
  tab: SettingsTab;
  /** Other words people type for the section. */
  keywords?: readonly string[];
  /** Whether the section exists only in the desktop app, so the web search leaves it out. */
  desktopOnly?: true;
}

/** The sections of every settings tab worth finding by name, in tab order. */
export const SETTINGS_ANCHORS: readonly SettingsAnchor[] = [
  {
    id: "profile.status",
    label: "Status",
    tab: "profile",
    keywords: ["away", "do not disturb", "presence", "availability", "emoji"],
  },
  { id: "account.session", label: "Session", tab: "account", keywords: ["signed in", "device"] },
  {
    id: "account.devices",
    label: "Devices",
    tab: "account",
    keywords: ["device", "computer", "phone", "remove", "revoke"],
  },
  {
    id: "account.link-device",
    label: "Link a device",
    tab: "account",
    keywords: [
      "link",
      "new device",
      "add device",
      "second device",
      "phone",
      "laptop",
      "qr code",
      "pair",
    ],
    desktopOnly: true,
  },
  {
    id: "account.sign-out",
    label: "Sign out",
    tab: "account",
    keywords: ["log out", "logout"],
  },
  {
    id: "account.delete-account",
    label: "Delete account",
    tab: "account",
    keywords: ["close account", "remove account", "erase", "leave RIM"],
  },
  {
    id: "security.password",
    label: "Password",
    tab: "security",
    keywords: ["change password", "sign-in password"],
    desktopOnly: true,
  },
  {
    id: "security.identity-key",
    label: "Identity key",
    tab: "security",
    keywords: ["replace key", "rotate", "copied key", "compromised"],
    desktopOnly: true,
  },
  {
    id: "security.key-sign-in",
    label: "Key sign-in is on",
    tab: "security",
    keywords: ["key", "account id", "principal", "signed in"],
  },
  {
    id: "contacts.contact-link",
    label: "Your contact link",
    tab: "contacts",
    keywords: ["share", "qr code", "invite", "address"],
  },
  {
    id: "contacts.add-contact",
    label: "Add a contact",
    tab: "contacts",
    keywords: ["paste link", "scan", "friend", "person"],
  },
  {
    id: "messages.media",
    label: "Media",
    tab: "messages",
    keywords: ["images", "inline", "video"],
  },
  {
    id: "messages.unread",
    label: "Unread",
    tab: "messages",
    keywords: ["read marker", "new messages"],
  },
  {
    id: "language.language",
    label: "Language",
    tab: "language",
    keywords: ["locale", "english", "translation"],
  },
  {
    id: "language.date-format",
    label: "Dates look like",
    tab: "language",
    keywords: ["date", "format", "day", "month", "year"],
  },
  {
    id: "language.clock",
    label: "Clock",
    tab: "language",
    keywords: ["time", "24 hour", "12 hour", "24h", "12h", "24-hour", "am pm"],
  },
  {
    id: "direct-messages.outside",
    label: "Outside your workspaces",
    tab: "direct-messages",
    keywords: ["strangers", "dm requests"],
  },
  {
    id: "direct-messages.members",
    label: "Members of your workspaces",
    tab: "direct-messages",
    keywords: ["colleagues"],
  },
  {
    id: "direct-messages.read",
    label: "Read messages",
    tab: "direct-messages",
    keywords: ["read receipts", "ticks", "seen", "blue ticks"],
  },
  {
    id: "direct-messages.blocked-people",
    label: "Blocked people",
    tab: "direct-messages",
    keywords: ["unblock", "block list", "blocked"],
  },
  {
    id: "notifications.this-device",
    label: "This device",
    tab: "notifications",
    keywords: ["sound", "desktop notifications", "alerts"],
  },
  {
    id: "notifications.pause",
    label: "Pause notifications",
    tab: "notifications",
    keywords: ["mute", "snooze", "do not disturb", "quiet"],
  },
  {
    id: "notifications.workspace-rules",
    label: "Rules for this workspace",
    tab: "notifications",
    keywords: ["mute", "mentions", "channels"],
  },
  {
    id: "keyboard.keybinds",
    label: "Keybinds",
    tab: "keyboard",
    keywords: ["shortcut", "hotkey", "keystroke", "key binding"],
  },
  {
    id: "keyboard.profile",
    label: "Shortcut profile",
    tab: "keyboard",
    keywords: ["shortcuts", "hotkeys", "default"],
  },
  {
    id: "keyboard.vim-mode",
    label: "Vim mode",
    tab: "keyboard",
    keywords: ["vim", "normal mode", "hjkl"],
  },
  {
    id: "keyboard.profile-file",
    label: "Profile file",
    tab: "keyboard",
    keywords: ["export", "import", "json", "share shortcuts"],
  },
  {
    id: "macros.not-moved-yet",
    label: "Not moved yet",
    tab: "macros",
    keywords: ["workspace macros", "stayed", "move", "retry"],
  },
  {
    id: "keyboard.plugin-suggestions",
    label: "Plugin suggestions",
    tab: "keyboard",
    keywords: ["plugin commands", "unbound", "suggested shortcuts"],
  },
  { id: "emoji.upload", label: "Upload emoji", tab: "emoji", keywords: ["custom emoji", "image"] },
  {
    id: "plugins.add-a-plugin",
    label: "Add a plugin",
    tab: "plugins",
    keywords: ["install", "link", "extension", "registry"],
  },
  {
    id: "plugins.sandboxed",
    label: "Sandboxed · desktop and web",
    tab: "plugins",
    keywords: ["installed", "web plugins", "permissions", "grant"],
  },
  {
    id: "plugins.local-process",
    label: "Local process · this desktop",
    tab: "plugins",
    keywords: ["program", "native", "installed", "permissions"],
    desktopOnly: true,
  },
  {
    id: "agents.your-agents",
    label: "Your agents",
    tab: "agents",
    keywords: ["claude", "codex", "mcp", "pair", "token", "connect", "add"],
  },
  {
    id: "agents.cloud-agents",
    label: "Cloud agents",
    tab: "agents",
    keywords: ["copilot", "github", "token", "tasks", "routines"],
  },
  {
    id: "agents.supported",
    label: "Supported agents",
    tab: "agents",
    keywords: ["install", "sign in", "program", "acp", "gemini"],
  },
  {
    id: "agents.agent-sessions",
    label: "Agent session display",
    tab: "agents",
    keywords: ["cost", "context", "plan limits"],
  },
  {
    id: "agents.connection",
    label: "Connection details",
    tab: "agents",
    keywords: ["bridge", "address", "port", "model provider"],
  },
  {
    id: "agent.plugin-commands",
    label: "Plugin commands the assistant may run",
    tab: "agent",
    keywords: ["permissions", "approve", "ai"],
  },
  { id: "workspace.name", label: "Workspace name", tab: "workspace", keywords: ["rename"] },
  {
    id: "workspace.invites",
    label: "Invites",
    tab: "workspace",
    keywords: ["invite link", "add people"],
  },
  {
    id: "workspace.public-link",
    label: "Public link",
    tab: "workspace",
    keywords: ["join link", "share"],
  },
  {
    id: "workspace.direct-messages",
    label: "Direct messages in this workspace",
    tab: "workspace",
    keywords: ["dm policy"],
  },
  {
    id: "workspace.plugins",
    label: "Plugins",
    tab: "workspace",
    keywords: ["recommended", "required", "registry", "extensions"],
  },
  {
    id: "workspace.ownership",
    label: "Ownership",
    tab: "workspace",
    keywords: ["owner"],
  },
  {
    id: "workspace.transfer-ownership",
    label: "Transfer ownership",
    tab: "workspace",
    keywords: ["new owner", "hand over"],
  },
  {
    id: "workspace.delete",
    label: "Delete workspace",
    tab: "workspace",
    keywords: ["remove"],
  },
  {
    id: "workspace-moderation.bans",
    label: "Bans",
    tab: "workspace-moderation",
    keywords: ["banned", "unban"],
  },
  {
    id: "workspace-moderation.join-requests",
    label: "Join requests",
    tab: "workspace-moderation",
    keywords: ["approve", "pending", "applicants", "accept"],
  },
  {
    id: "workspace-moderation.reports",
    label: "Reports",
    tab: "workspace-moderation",
    keywords: ["reported messages", "abuse", "flagged", "review"],
  },
  {
    id: "moderation.abuse-reports",
    label: "Abuse reports",
    tab: "moderation",
    keywords: ["reported accounts", "complaints", "resolve", "operator"],
  },
  {
    id: "moderation.reported-direct-messages",
    label: "Reported direct messages",
    tab: "moderation",
    keywords: ["dm reports", "reported messages", "groups", "operator"],
  },
  {
    id: "moderation.blocked-accounts",
    label: "Blocked accounts",
    tab: "moderation",
    keywords: ["banned", "principal", "unblock", "operator"],
  },
  {
    id: "moderation.block-account",
    label: "Block an account",
    tab: "moderation",
    keywords: ["ban", "principal id", "abuse", "operator"],
  },
  {
    id: "moderation.blocked-addresses",
    label: "Blocked addresses",
    tab: "moderation",
    keywords: ["ip", "deny list", "cidr", "unblock"],
  },
  {
    id: "moderation.block-address",
    label: "Block an address",
    tab: "moderation",
    keywords: ["ip", "cidr", "deny", "ban"],
  },
  {
    id: "bots.in-this-workspace",
    label: "Bots in this workspace",
    tab: "bots",
    keywords: ["webhook", "token", "integration"],
  },
  {
    id: "bots.incoming-webhooks",
    label: "Incoming webhooks",
    tab: "bots",
    keywords: ["webhook", "url", "github", "grafana", "post"],
  },
  {
    id: "relay-identity.spaces",
    label: "Spaces through this relay",
    tab: "relay-identity",
    keywords: ["delegation", "other servers", "renew"],
  },
  {
    id: "relay-identity.switch-relays",
    label: "Switch relays",
    tab: "relay-identity",
    keywords: ["move", "relay", "another server", "migrate"],
  },
  {
    id: "relay-identity.profile-card",
    label: "Profile card",
    tab: "relay-identity",
    keywords: ["card", "relays", "publish"],
  },
  {
    id: "relay-identity.identity-key-backup",
    label: "Identity key backup",
    tab: "relay-identity",
    keywords: ["backup", "history archive", "identity key", "take over"],
  },
  {
    id: "plugin-dev.install",
    label: "Install from a folder or git",
    tab: "plugin-dev",
    keywords: ["folder", "git url", "local", "develop", "build"],
  },
  {
    id: "plugin-dev.sign-and-publish",
    label: "Sign and publish",
    tab: "plugin-dev",
    keywords: ["sign", "publish", "registry", "signature"],
  },
];
