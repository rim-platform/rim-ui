import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it, expect } from "vitest";
import { ROWS } from "./__fixtures__/settingsTabRenders";

/**
 * Headings that Settings search does not need to find, by tab and heading text, each with the
 * reason.
 */
const NOT_SEARCHED: Record<string, string> = {};

/**
 * Tabs, or states of a tab, that the shared renders do not show, each with the reason. Their
 * headings are not checked here.
 */
const UNRENDERED: Record<string, string> = {
  history:
    "the history archive needs the desktop's key store and file access, which the shared mocks do not stand in for",
};

describe("settings anchor coverage", () => {
  for (const row of ROWS) {
    it(`every section heading of ${row.tab} is searchable`, async () => {
      const container = await row.render();
      const headings = Array.from(container.querySelectorAll("h2, h3, h4"));
      const unmarked = headings
        .filter((heading, index) => index > 0 || heading.tagName !== "H2")
        .filter((heading) => !heading.hasAttribute("data-settings-anchor"))
        .map((heading) => (heading.textContent ?? "").trim())
        .filter((text) => !(`${row.tab}: ${text}` in NOT_SEARCHED));
      expect(unmarked, `${row.tab}: headings without data-settings-anchor`).toEqual([]);
    });
  }

  it("names a reason for every entry it leaves out", () => {
    for (const [key, reason] of [...Object.entries(NOT_SEARCHED), ...Object.entries(UNRENDERED)]) {
      expect(reason.length, key).toBeGreaterThan(10);
    }
  });
});

const FEATURES = join(__dirname, "..");

/** Directories (under `src/features`) whose components are all parts of a Settings tab. */
const SETTINGS_DIRS = [
  "account-deletion/components",
  "agent/settings",
  "agents/cloud",
  "desktop-shell/components",
  "dm-policy/components",
  "emoji/components",
  "history-archive/components",
  "instance-moderation/components",
  "key-identity/components",
  "macros/components",
  "notifications/components",
  "pipelines/components",
  "plugins/components",
  "plugins/registry/components",
  "settings/components",
  "updater/components",
  "workspace-state/components",
];

/** Components of mixed directories that are parts of a Settings tab. */
const SETTINGS_FILES = [
  "agents/components/AgentsSettings.tsx",
  "auth/components/ChangePassword.tsx",
  "bots/components/BotsSettings.tsx",
  "bots/components/WebhooksSection.tsx",
  "commands/components/KeybindSettings.tsx",
  "commands/components/KeyboardSettings.tsx",
  "commands/components/KeyboardShortcutsSettings.tsx",
  "commands/components/UserCommandSettings.tsx",
  "messages/components/MessageDisplaySettings.tsx",
  "relay/components/BlockedPeople.tsx",
  "relay/components/ContactsSettings.tsx",
  "relay/components/RelaySpacesSettings.tsx",
  "relay/components/RelaySwitchPanel.tsx",
  "workspaces/components/JoinRequestsSection.tsx",
];

/**
 * Headings in those files that Settings search does not need to find, as `file: heading text`,
 * each with the reason.
 */
const STATIC_EXEMPT: Record<string, string> = {
  "plugins/registry/components/PluginDiscoveryPanel.tsx: From {showInvisibleCharacters(workspaceName)}":
    "the Plugins panel opened from the top bar, not Settings",
  "plugins/registry/components/PluginDiscoveryPanel.tsx: Installed":
    "the Plugins panel opened from the top bar, not Settings",
  "plugins/registry/components/PluginDiscoveryPanel.tsx: {name}":
    "the Plugins panel opened from the top bar, not Settings",
  "bots/components/WebhooksSection.tsx: Revoked":
    "labels the list of revoked webhooks inside Incoming webhooks",
  "plugins/components/PluginSettingsPage.tsx: Plugins require the desktop app":
    "the title of a notice that replaces the tab on the web, not a section",
  'workspace-state/components/WorkspaceStateSettings.tsx: {isEditing ? `Edit: ${existingEntry!.key}` : "New entry"}':
    "the title of the entry form, which names the entry being edited",
  "plugins/components/PluginRow.tsx: Permissions you granted": "repeated for each installed plugin",
  "plugins/components/PluginRow.tsx: Use it your way": "repeated for each installed plugin",
  "plugins/components/PluginRow.tsx: What the assistant and agents can do with it":
    "repeated for each installed plugin",
  "plugins/components/PluginAuditPanel.tsx: Approved permissions":
    "inside one plugin's audit panel",
  "plugins/components/PluginAuditPanel.tsx: Commands it can run": "inside one plugin's audit panel",
  "plugins/components/PluginAuditPanel.tsx: Encrypted messages read":
    "inside one plugin's audit panel",
  "plugins/components/PluginAuditPanel.tsx: Permission history": "inside one plugin's audit panel",
  "plugins/components/PluginAuditPanel.tsx: Commands it asked to run":
    "inside one plugin's audit panel",
  "plugins/components/PluginCapabilityPrompt.tsx: Commands it can run":
    "inside the permission dialog of one plugin",
  "plugins/components/PluginDetailsDialog.tsx: Permissions": "inside one plugin's details dialog",
  "plugins/components/PluginDetailsDialog.tsx: Sites it may reach":
    "inside one plugin's details dialog",
  "plugins/components/PluginDetailsDialog.tsx: Commands": "inside one plugin's details dialog",
  "plugins/components/RunsCommandsList.tsx: Commands it can run":
    "inside the dialogs that list one plugin's commands",
};

/** The `.tsx` sources under `dir`, tests and fixtures left out. */
function sourcesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__fixtures__" ? [] : sourcesUnder(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}

/**
 * The `<h3` and `<h4` elements of a source: their opening tags and their text. An opening tag
 * ends at the first `>` outside braces and outside quoted strings and template literals. A tag
 * that never ends throws.
 */
function headingsOf(source: string): { tag: string; text: string }[] {
  const found: { tag: string; text: string }[] = [];
  for (const match of source.matchAll(/<(h[34])\b/g)) {
    let depth = 0;
    let quote: string | null = null;
    let i = match.index + match[0].length;
    for (; i < source.length; i++) {
      const c = source[i];
      if (quote) {
        if (c === "\\") i++;
        else if (c === quote) quote = null;
      } else if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    if (i >= source.length) throw new Error(`Unterminated <${match[1]} tag at ${match.index}`);
    const close = source.indexOf(`</${match[1]}`, i);
    if (close <= i) throw new Error(`<${match[1]} at ${match.index} has no closing tag`);
    const text = source
      .slice(i + 1, close)
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    found.push({ tag: source.slice(match.index, i + 1), text });
  }
  return found;
}

describe("the heading scanner", () => {
  it("catches an unmarked heading after a quoted brace", () => {
    const source = `
      <h3 title={"}"} className="x">Unmarked</h3>
      <h3 data-settings-anchor="a.b">Marked</h3>`;
    expect(headingsOf(source).map((h) => [h.tag.includes("data-settings-anchor"), h.text])).toEqual(
      [
        [false, "Unmarked"],
        [true, "Marked"],
      ],
    );
  });

  it("does not end a tag at a > inside a quoted attribute", () => {
    const [heading] = headingsOf(
      `<h4 className="[&>svg]:h-3" data-settings-anchor="a.b">Marked</h4>`,
    );
    expect(heading.tag.includes("data-settings-anchor")).toBe(true);
    expect(heading.text).toBe("Marked");
  });

  it("reads a template literal in an attribute", () => {
    const [heading] = headingsOf("<h3 className={`a ${b ? '}' : ''}`}>Plain</h3>");
    expect(heading.tag.includes("data-settings-anchor")).toBe(false);
    expect(heading.text).toBe("Plain");
  });

  it("fails loudly on a tag that never ends", () => {
    expect(() => headingsOf("<h3 title={ x>Unmarked</h3>")).toThrow(/Unterminated|no closing/);
  });
});

describe("settings anchor coverage in the source", () => {
  const files = [
    ...SETTINGS_DIRS.flatMap((dir) => sourcesUnder(join(FEATURES, dir))),
    ...SETTINGS_FILES.map((file) => join(FEATURES, file)),
  ];

  it("lists files that exist", () => {
    expect(files.length).toBeGreaterThan(SETTINGS_FILES.length);
    for (const file of SETTINGS_FILES)
      expect(() => statSync(join(FEATURES, file)), file).not.toThrow();
  });

  it("marks every h3 and h4 of a settings component, bar the exempt ones", () => {
    const unmarked: string[] = [];
    const used = new Set<string>();
    for (const file of files) {
      const name = relative(FEATURES, file);
      for (const { tag, text } of headingsOf(readFileSync(file, "utf8"))) {
        if (tag.includes("data-settings-anchor")) continue;
        const key = `${name}: ${text}`;
        if (key in STATIC_EXEMPT) used.add(key);
        else unmarked.push(key);
      }
    }
    expect(unmarked, "headings without data-settings-anchor").toEqual([]);
    expect(
      Object.keys(STATIC_EXEMPT).filter((key) => !used.has(key)),
      "stale exemptions",
    ).toEqual([]);
  });
});
