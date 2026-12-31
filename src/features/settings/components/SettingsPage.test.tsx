import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// Mock all sub-panels to avoid pulling in their complex dependencies
vi.mock("./ProfileSettings", () => ({
  ProfileSettings: () => <div data-testid="profile-settings">Profile Panel</div>,
}));

vi.mock("../../relay/components/ContactsSettings", () => ({
  ContactsSettings: () => {
    throw new TypeError(
      "Failed to fetch dynamically imported module: https://rim.test/assets/ContactsSettings-x.js",
    );
  },
}));

vi.mock("./AccountSettings", () => ({
  AccountSettings: () => <div data-testid="account-settings">Account Panel</div>,
}));

vi.mock("../../commands/components/KeyboardSettings", () => ({
  KeyboardSettings: () => <div data-testid="keyboard-settings">Keyboard Panel</div>,
}));

vi.mock("../../commands/components/KeybindSettings", () => ({
  KeybindSettings: () => <div data-testid="keybind-settings">Keybinds Panel</div>,
}));

vi.mock("../../key-identity/components/RelayIdentitySettings", () => ({
  RelayIdentitySettings: () => <div data-testid="relay-identity-settings">Relay Panel</div>,
}));

vi.mock("../../plugins/components/PluginDevSettings", () => ({
  PluginDevSettings: () => <div data-testid="plugin-dev-settings">Plugin Dev Panel</div>,
}));

vi.mock("../../commands/components/UserCommandSettings", () => ({
  UserCommandSettings: () => <div data-testid="command-settings">Commands Panel</div>,
}));

vi.mock("../../plugins/components/PluginSettingsPage", () => ({
  PluginSettingsPage: () => <div data-testid="plugin-settings">Plugins Panel</div>,
}));

vi.mock("../../plugins/components/PluginAiConsentPanel", () => ({
  PluginAiConsentPanel: () => <div data-testid="plugin-ai-settings">Plugin AI Panel</div>,
}));

vi.mock("../../agent/settings/AgentSettingsPanel", () => ({
  AgentSettingsPanel: ({ showPluginCommands }: { showPluginCommands?: boolean }) => (
    <div data-testid="agent-settings">
      Assistant Panel
      {showPluginCommands && <p>Scrolled to Plugin commands it may run</p>}
    </div>
  ),
}));

vi.mock("../../agents/components/AgentsSettings", () => ({
  AgentsSettings: () => <div data-testid="agents-settings">Agents Panel</div>,
}));

vi.mock("../../notifications/components/NotificationSettings", () => ({
  NotificationSettings: () => <div data-testid="notification-settings">Notifications Panel</div>,
}));

vi.mock("../../macros/components/WorkspaceMacroSettings", () => ({
  WorkspaceMacroSettings: () => (
    <div data-testid="workspace-macro-settings">Workspace Macros Panel</div>
  ),
}));
vi.mock("../../macros/components/MacroSettings", () => ({
  MacroSettings: () => <div data-testid="macro-settings">Macros Panel</div>,
}));

vi.mock("../../bots/components/BotsSettings", () => ({
  BotsSettings: () => <div data-testid="bots-settings">Bots Panel</div>,
}));
vi.mock("../../emoji/components/EmojiManagement", () => ({
  EmojiManagement: () => <div data-testid="emoji-settings">Emoji Panel</div>,
}));

const mockSetMainSurface = vi.fn();

// Mutable so individual tests can point to a specific settings surface.
const mockShellState: {
  setMainSurface: typeof mockSetMainSurface;
  mainSurface: Record<string, unknown>;
  shellWidth: string;
} = {
  shellWidth: "wide",
  setMainSurface: mockSetMainSurface,
  mainSurface: { kind: "settings" },
};

vi.mock("../../../shell/state/useShellStore", () => ({
  useShellStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockShellState as unknown as Record<string, unknown>),
}));

// The open space — mutable per test.
const mockWorkspace = { workspaceId: "ws-1" };

vi.mock("../../workspaces/state/useWorkspaceStore", () => ({
  useWorkspaceStore: (selector: (s: Record<string, unknown>) => unknown) => selector(mockWorkspace),
}));

// The viewer's moderation role — mutable per test.
const mockGate = { canModerate: false };

vi.mock("../../workspaces/api/useMyServerRole", () => ({
  useCanModerate: () => mockGate.canModerate,
  useMyServerRole: () => undefined,
}));

// Whether the viewer is an instance operator — mutable per test.
const mockOperator = { isOperator: false };

vi.mock("../../instance-moderation/api/instanceModeration", () => ({
  useIsInstanceOperator: () => ({ isOperator: mockOperator.isOperator, isPending: false }),
}));
vi.mock("../../instance-moderation/components/InstanceModerationSettings", () => ({
  InstanceModerationSettings: () => <div data-testid="instance-moderation">Instance</div>,
}));

vi.mock("../../plugins/registry/components/WorkspacePluginSettings", () => ({
  WorkspacePluginSettings: () => null,
}));
vi.mock("./ModerationSettings", () => ({
  ModerationSettings: () => <div data-testid="moderation-settings">Moderation</div>,
}));
vi.mock("./WorkspaceInvites", () => ({
  WorkspaceInvites: () => null,
}));
vi.mock("./PublicLinkSettings", () => ({
  PublicLinkSettings: ({ onOpenRequests }: { onOpenRequests?: () => void }) => (
    <button type="button" onClick={onOpenRequests}>
      Public link panel
    </button>
  ),
}));
// Open join requests of the workspace, as the badge counts them — mutable per test.
const mockRequests = vi.hoisted(() => ({ count: { count: 0, more: false } }));
vi.mock("../../workspaces/api/publicJoinLink", async () => {
  const actual = await vi.importActual<typeof import("../../workspaces/api/publicJoinLink")>(
    "../../workspaces/api/publicJoinLink",
  );
  return {
    ...actual,
    useJoinRequestCount: (_serverId: string | null, enabled: boolean) => ({
      data: enabled ? mockRequests.count : undefined,
    }),
  };
});
vi.mock("./WorkspaceOwnerSettings", () => ({
  WorkspaceOwnerSettings: () => null,
}));
vi.mock("../../dm-policy/components/WorkspaceDmPolicySettings", () => ({
  WorkspaceDmPolicySettings: () => <div data-testid="workspace-dm-settings">Workspace DMs</div>,
}));
vi.mock("../../dm-policy/components/DmSettings", () => ({
  DmSettings: () => <div data-testid="dm-settings">Who can message me</div>,
}));

vi.mock("../../updater/components/AboutUpdates", () => ({
  AboutVersion: () => <p>Version 9.9.9</p>,
  AboutUpdates: () => <div data-testid="about-updates">Updates</div>,
}));
vi.mock("../../updater/components/AboutLogFolder", () => ({
  AboutLogFolder: () => <button type="button">Open log folder</button>,
}));
vi.mock("../../updater/components/AboutNotices", () => ({
  AboutNotices: () => <div data-testid="about-notices">Third-party licences</div>,
}));
vi.mock("../../updater/components/AboutServer", () => ({
  AboutServerVersion: () => <p>Server 8.8.8</p>,
  AboutServerApiBanner: () => <p role="status">Newer server API</p>,
  AboutServerFeatures: () => <ul aria-label="Server features" />,
}));

import { queryClient } from "../../../core/query/queryClient";
import { queryKeys } from "../../../core/query/keys";
import { SettingsPage } from "./SettingsPage";
import { expectReachableByKeyboard } from "../../../test/keyboard";
import {
  withServerInfo,
  type FakeFeatures,
  type FakeServerDetails,
} from "../../../test/serverInfo";
import { ServerFeatureState } from "../../../core/graphql/generated/schema-types";
import { DIRECT_SPACE_ID, startRelayWithDirectSpace } from "../../../test/directSpace";
import { useRelayStore } from "../../relay/state/useRelayStore";

/** Makes the runtime the desktop app (Tauri) or, with `false`, the web. */
function inDesktopApp(desktop: boolean) {
  const w = window as { __TAURI_INTERNALS__?: unknown };
  if (desktop) w.__TAURI_INTERNALS__ = {};
  else delete w.__TAURI_INTERNALS__;
}

function renderSettings(features: FakeFeatures = {}, details: FakeServerDetails = {}) {
  return render(<SettingsPage />, { wrapper: withServerInfo(features, details) });
}

describe("SettingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset to default settings surface with no tab hint between tests.
    mockShellState.mainSurface = { kind: "settings" };
    mockShellState.shellWidth = "wide";
    mockGate.canModerate = false;
    mockOperator.isOperator = false;
    mockWorkspace.workspaceId = "ws-1";
    mockRequests.count = { count: 0, more: false };
    localStorage.removeItem("rim:settings-advanced-open");
  });

  afterEach(() => useRelayStore.getState().reset());

  it("renders with header and tabs", () => {
    renderSettings();
    expect(screen.getByText("Settings")).toBeInTheDocument();
    expect(screen.getByText("Profile")).toBeInTheDocument();
    expect(screen.getByText("Keyboard & shortcuts")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Keybinds" })).not.toBeInTheDocument();
    expect(screen.getByText("Commands")).toBeInTheDocument();
    expect(screen.getByText("Plugins")).toBeInTheDocument();
    expect(screen.queryByText("Plugin AI")).not.toBeInTheDocument();
    expect(screen.queryByText("Assistant")).not.toBeInTheDocument();
    expect(screen.queryByText("AI Keys")).not.toBeInTheDocument();
    expect(screen.getByText("Account & devices")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "About" })).toBeInTheDocument();
  });

  it("groups the tabs under section labels and drops a group with nothing visible", () => {
    renderSettings({ custom_emoji: ServerFeatureState.DISABLED });
    expect(screen.getAllByRole("group")).toEqual(
      ["You", "Messaging", "Shortcuts & automation", "Tools & AI", "Advanced", "About"].map(
        (name) => screen.getByRole("group", { name }),
      ),
    );
    const messaging = screen.getByRole("group", { name: "Messaging" });
    expect(
      within(messaging)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Messages", "Direct messages", "Notifications", "History"]);
    const automation = screen.getByRole("group", { name: "Shortcuts & automation" });
    expect(
      within(automation)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Keyboard & shortcuts", "Commands", "Macros", "Pipelines"]);
    const tools = screen.getByRole("group", { name: "Tools & AI" });
    expect(
      within(tools)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Plugins"]);
  });

  it("reaches every tab and the close button by keyboard and opens Keyboard & shortcuts with Enter", async () => {
    const user = userEvent.setup();
    renderSettings();
    const keyboard = screen.getByRole("button", { name: "Keyboard & shortcuts" });
    await expectReachableByKeyboard(user, [
      screen.getByRole("button", { name: "Close settings" }),
      ...["Profile", "Commands", "Plugins", "Account & devices", "Advanced", "About"].map((name) =>
        screen.getByRole("button", { name }),
      ),
      keyboard,
    ]);
    keyboard.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("keyboard-settings")).toBeInTheDocument();
  });

  it("moves between tabs with Up and Down, across section labels", async () => {
    const user = userEvent.setup();
    renderSettings();
    screen.getByRole("button", { name: "Contacts" }).focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("button", { name: "Messages" })).toHaveFocus();
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(screen.getByRole("button", { name: "Security" })).toHaveFocus();
  });

  it("puts the cursor in the search field when Settings opens, and keeps the tab strip's keys", async () => {
    const user = userEvent.setup();
    renderSettings();
    const search = screen.getByRole("combobox", { name: "Search settings" });
    expect(search).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(search).toHaveFocus();
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toContainElement(search);
  });

  it("shows Profile tab content by default", () => {
    renderSettings();
    expect(screen.getByTestId("profile-settings")).toBeInTheDocument();
  });

  it("shows the keybinds first, then the keyboard options, on Keyboard & shortcuts", async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(screen.getByRole("button", { name: "Keyboard & shortcuts" }));
    const keybinds = screen.getByTestId("keybind-settings");
    const keyboard = screen.getByTestId("keyboard-settings");
    expect(keybinds.compareDocumentPosition(keyboard) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(screen.getByRole("heading", { name: "Keyboard & shortcuts" })).toBeInTheDocument();
    expect(screen.queryByTestId("profile-settings")).not.toBeInTheDocument();
  });

  it("switches to Commands tab", async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(screen.getByText("Commands"));
    expect(screen.getByTestId("command-settings")).toBeInTheDocument();
  });

  it("switches to Plugins tab", async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(screen.getByText("Plugins"));
    expect(await screen.findByTestId("plugin-settings")).toBeInTheDocument();
  });

  it("switches to Assistant tab", async () => {
    inDesktopApp(true);
    try {
      const user = userEvent.setup();
      renderSettings();

      await user.click(screen.getByRole("button", { name: "Assistant" }));
      expect(await screen.findByTestId("agent-settings")).toBeInTheDocument();
      expect(screen.queryByText(/Scrolled to Plugin commands/)).not.toBeInTheDocument();
    } finally {
      inDesktopApp(false);
    }
  });

  it("switches to the Agents tab, listed in Tools & AI after Plugins and Assistant", async () => {
    inDesktopApp(true);
    try {
      const user = userEvent.setup();
      renderSettings();

      const tools = screen.getByRole("group", { name: "Tools & AI" });
      const names = within(tools)
        .getAllByRole("button")
        .map((button) => button.textContent);
      expect(names).toEqual(["Plugins", "Assistant", "Agents"]);
      await user.click(screen.getByRole("button", { name: "Agents" }));
      expect(await screen.findByTestId("agents-settings")).toBeInTheDocument();
    } finally {
      inDesktopApp(false);
    }
  });

  it("lists Agents only in the desktop app", () => {
    const web = renderSettings();
    expect(screen.queryByRole("button", { name: "Agents" })).not.toBeInTheDocument();
    web.unmount();
    inDesktopApp(true);
    try {
      renderSettings();
      expect(screen.getByRole("button", { name: "Agents" })).toBeInTheDocument();
    } finally {
      inDesktopApp(false);
    }
  });

  it("lists Assistant only in the desktop app, and Plugin AI nowhere", () => {
    const web = renderSettings();
    expect(screen.queryByRole("button", { name: "Assistant" })).not.toBeInTheDocument();
    expect(screen.queryByText("Plugin AI")).not.toBeInTheDocument();
    web.unmount();
    inDesktopApp(true);
    try {
      renderSettings();
      expect(screen.getByRole("button", { name: "Assistant" })).toBeInTheDocument();
      expect(screen.queryByText("Plugin AI")).not.toBeInTheDocument();
    } finally {
      inDesktopApp(false);
    }
  });

  it("opens the Assistant tab at its plugin commands for a link to plugin-ai", async () => {
    inDesktopApp(true);
    try {
      mockShellState.mainSurface = { kind: "settings", tab: "plugin-ai" };
      const user = userEvent.setup();
      renderSettings();
      expect(await screen.findByTestId("agent-settings")).toHaveTextContent(
        "Scrolled to Plugin commands it may run",
      );
      expect(screen.getByRole("button", { name: "Assistant" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await user.click(screen.getByRole("button", { name: "Agents" }));
      await user.click(screen.getByRole("button", { name: "Assistant" }));
      expect(await screen.findByTestId("agent-settings")).not.toHaveTextContent(
        "Scrolled to Plugin commands",
      );
    } finally {
      inDesktopApp(false);
    }
  });

  it.each(["agents", "agent", "plugin-ai"])(
    "opens Profile for a link to the %s tab on the web",
    (tab) => {
      mockShellState.mainSurface = { kind: "settings", tab };
      renderSettings();
      expect(screen.getByTestId("profile-settings")).toBeInTheDocument();
      expect(screen.queryByTestId("agents-settings")).not.toBeInTheDocument();
      expect(screen.queryByTestId("agent-settings")).not.toBeInTheDocument();
      expect(screen.queryByTestId("plugin-ai-settings")).not.toBeInTheDocument();
    },
  );

  it("switches to Account tab", async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(screen.getByText("Account & devices"));
    expect(screen.getByTestId("account-settings")).toBeInTheDocument();
  });

  it("says on About what each part of RIM is for, in plain words", async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.click(screen.getByRole("button", { name: "About" }));
    expect(screen.getByText("What's in RIM")).toBeInTheDocument();
    expect(
      screen.getByText("Commands: everything you can click, also from Ctrl+K or a key"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Assistant: an AI panel with your own key (desktop)"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Core Capabilities")).not.toBeInTheDocument();
    expect(screen.queryByText(/Tauri 2|capability-based/)).not.toBeInTheDocument();
  });

  it("shows the server's instance notice at the top of About, and none without one", async () => {
    const user = userEvent.setup();
    const { unmount } = renderSettings({}, { instanceNotice: "Run by Acme." });
    await user.click(screen.getByRole("button", { name: "About" }));
    expect(screen.getByRole("note", { name: "Notice from this server" })).toHaveTextContent(
      "Run by Acme.",
    );
    unmount();

    renderSettings();
    await user.click(screen.getByRole("button", { name: "About" }));
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("switches to About tab and shows about panel", async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(screen.getByRole("button", { name: "About" }));
    // About panel renders an "About RIM" heading plus product blurb.
    expect(screen.getByRole("heading", { name: "About RIM" })).toBeInTheDocument();
    expect(screen.getByText("Version 9.9.9")).toBeInTheDocument();
    expect(screen.getByText("Server 8.8.8")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Newer server API");
    expect(screen.getByTestId("about-updates")).toBeInTheDocument();
    expect(screen.getByTestId("about-notices")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open log folder" })).toBeInTheDocument();
    expect(
      screen.getByText("The version of this app and of the server it is connected to."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Website" })).toHaveAttribute(
      "href",
      "https://rim-platform.org/",
    );
    expect(screen.getByRole("link", { name: "Source" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Licence (Apache-2.0)" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Security policy" })).toBeInTheDocument();
    expect(
      screen.queryByText(/Rust \+ Actix|Tailwind|not another chat app/),
    ).not.toBeInTheDocument();
  });

  it("close button navigates to conversation surface", async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(screen.getByLabelText("Close settings"));
    expect(mockSetMainSurface).toHaveBeenCalledWith({ kind: "conversation" });
  });

  it("Notifications tab renders", async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(screen.getByText("Notifications"));
    expect(screen.getByTestId("notification-settings")).toBeInTheDocument();
  });

  it("Messages tab shows the inline media switch", async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(screen.getByText("Messages"));
    expect(screen.getByRole("switch", { name: "Show inline media" })).toBeInTheDocument();
  });

  it("Macros tab renders the workspace's macros where the home server keeps none", async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(screen.getByText("Macros"));
    expect(screen.getByTestId("workspace-macro-settings")).toBeInTheDocument();
    expect(screen.getByText("Commands")).toBeInTheDocument();
  });

  it("Macros tab renders the person's macros, and Commands opens it, where the home server keeps them", async () => {
    queryClient.setQueryData(queryKeys.serverInfo, { capabilities: ["account_macros"] });
    try {
      mockShellState.mainSurface = { kind: "settings", tab: "commands" };
      renderSettings();

      expect(screen.getByTestId("macro-settings")).toBeInTheDocument();
      expect(screen.queryByText("Commands")).not.toBeInTheDocument();
    } finally {
      queryClient.clear();
    }
  });

  // ── Tab routing via MainSurface ─────────────────────────────────────────────

  it("opens on the Plugins tab when surface.tab is 'plugins'", async () => {
    mockShellState.mainSurface = { kind: "settings", tab: "plugins" };
    renderSettings();
    expect(await screen.findByTestId("plugin-settings")).toBeInTheDocument();
    expect(screen.queryByTestId("profile-settings")).not.toBeInTheDocument();
  });

  it("falls back to Profile tab when surface has no tab hint", () => {
    mockShellState.mainSurface = { kind: "settings" };
    renderSettings();
    expect(screen.getByTestId("profile-settings")).toBeInTheDocument();
  });

  it("falls back to Profile tab when surface.tab is an unknown value", () => {
    mockShellState.mainSurface = { kind: "settings", tab: "does-not-exist" };
    renderSettings();
    expect(screen.getByTestId("profile-settings")).toBeInTheDocument();
  });

  it("opens Keyboard & shortcuts when surface.tab is 'keybinds'", () => {
    mockShellState.mainSurface = { kind: "settings", tab: "keybinds" };
    renderSettings();
    expect(screen.getByTestId("keybind-settings")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Keyboard & shortcuts" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.queryByTestId("profile-settings")).not.toBeInTheDocument();
  });

  describe("Advanced group", () => {
    const advanced = () => screen.getByRole("button", { name: "Advanced" });

    it("is folded by default, with State, Relay & identity and Plugin development inside", async () => {
      const user = userEvent.setup();
      renderSettings();
      expect(advanced()).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("button", { name: "State" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Relay & identity" })).not.toBeInTheDocument();

      await user.click(advanced());
      expect(advanced()).toHaveAttribute("aria-expanded", "true");
      const group = screen.getByRole("group", { name: "Advanced" });
      expect(
        within(group)
          .getAllByRole("button")
          .map((button) => button.textContent),
      ).toEqual(["Advanced", "State", "Relay & identity"]);
      await user.click(screen.getByRole("button", { name: "Relay & identity" }));
      expect(await screen.findByTestId("relay-identity-settings")).toBeInTheDocument();
    });

    it("lists Plugin development in the desktop app", async () => {
      inDesktopApp(true);
      try {
        const user = userEvent.setup();
        renderSettings();
        await user.click(advanced());
        await user.click(screen.getByRole("button", { name: "Plugin development" }));
        expect(await screen.findByTestId("plugin-dev-settings")).toBeInTheDocument();
      } finally {
        inDesktopApp(false);
      }
    });

    it("remembers being opened and folded", async () => {
      const user = userEvent.setup();
      const { unmount } = renderSettings();
      await user.click(advanced());
      expect(localStorage.getItem("rim:settings-advanced-open")).toBe("true");
      unmount();

      renderSettings();
      expect(advanced()).toHaveAttribute("aria-expanded", "true");
      await user.click(advanced());
      expect(localStorage.getItem("rim:settings-advanced-open")).toBe("false");
      expect(screen.queryByRole("button", { name: "State" })).not.toBeInTheDocument();
    });

    it("opens by itself when a tab in it is shown", async () => {
      mockShellState.mainSurface = { kind: "settings", tab: "relay-identity" };
      renderSettings();
      expect(advanced()).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByRole("button", { name: "Relay & identity" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      expect(await screen.findByTestId("relay-identity-settings")).toBeInTheDocument();
      expect(localStorage.getItem("rim:settings-advanced-open")).toBeNull();
    });

    it("opens by itself when the search shows a tab in it", async () => {
      const user = userEvent.setup();
      const ui = () => <SettingsPage />;
      const { rerender } = render(ui(), { wrapper: withServerInfo() });
      expect(advanced()).toHaveAttribute("aria-expanded", "false");

      await user.type(screen.getByRole("combobox", { name: "Search settings" }), "switch relays");
      await user.click(screen.getByRole("option", { name: /Switch relays/ }));
      expect(mockSetMainSurface).toHaveBeenCalledWith({ kind: "settings", tab: "relay-identity" });

      mockShellState.mainSurface = { kind: "settings", tab: "relay-identity" };
      rerender(ui());
      expect(advanced()).toHaveAttribute("aria-expanded", "true");
      expect(await screen.findByTestId("relay-identity-settings")).toBeInTheDocument();
    });

    it("is an ordinary group of the menu in a narrow window", () => {
      mockShellState.shellWidth = "narrow";
      renderSettings();
      const menu = screen.getByRole("combobox", { name: "Settings sections" });
      const group = menu.querySelector('optgroup[label="Advanced"]')!;
      expect(
        Array.from(group.querySelectorAll("option")).map((option) => option.textContent),
      ).toEqual(["State", "Relay & identity"]);
    });
  });

  describe("Desktop tab", () => {
    afterEach(() => inDesktopApp(false));

    it("is listed in the desktop app, after Security", () => {
      inDesktopApp(true);
      renderSettings();
      const names = within(screen.getByRole("navigation", { name: "Settings sections" }))
        .getAllByRole("button")
        .map((button) => button.textContent);
      expect(names.indexOf("Desktop")).toBe(names.indexOf("Security") + 1);
    });

    it("is hidden on the web", () => {
      inDesktopApp(false);
      renderSettings();
      expect(screen.queryByRole("button", { name: "Desktop" })).not.toBeInTheDocument();
    });
  });

  describe("Workspace tab", () => {
    it("is hidden for an ordinary member, even when deep-linked", () => {
      mockShellState.mainSurface = { kind: "settings", tab: "workspace" };
      renderSettings();
      expect(screen.queryByRole("button", { name: "Workspace" })).not.toBeInTheDocument();
      expect(screen.queryByTestId("moderation-settings")).not.toBeInTheDocument();
      expect(screen.getByTestId("profile-settings")).toBeInTheDocument();
    });

    it("offers workspace settings and a separate moderation tab to a moderator", async () => {
      mockGate.canModerate = true;
      const user = userEvent.setup();
      renderSettings();

      await user.click(screen.getByRole("button", { name: "Workspace" }));
      expect(await screen.findByTestId("workspace-dm-settings")).toBeInTheDocument();
      expect(screen.queryByTestId("moderation-settings")).not.toBeInTheDocument();
      await user.click(
        within(screen.getByRole("group", { name: "Workspace" })).getByRole("button", {
          name: "Moderation",
        }),
      );
      expect(await screen.findByTestId("moderation-settings")).toBeInTheDocument();
    });
  });

  describe("join request badge", () => {
    const moderationEntry = () =>
      within(screen.getByRole("group", { name: "Workspace" })).getByRole("button", {
        name: /^Moderation/,
      });

    it("counts a workspace's open join requests on the Moderation entry", () => {
      mockGate.canModerate = true;
      mockRequests.count = { count: 3, more: false };
      renderSettings();
      expect(moderationEntry()).toHaveAccessibleName("Moderation, 3 join requests");
    });

    it("says there are more than a page of them", () => {
      mockGate.canModerate = true;
      mockRequests.count = { count: 100, more: true };
      renderSettings();
      expect(moderationEntry()).toHaveTextContent("100+");
    });

    it("shows no badge without open requests", () => {
      mockGate.canModerate = true;
      renderSettings();
      expect(moderationEntry()).toHaveAccessibleName("Moderation");
    });

    it("counts them in the server's default workspace too", () => {
      mockGate.canModerate = true;
      mockRequests.count = { count: 3, more: false };
      renderSettings({}, { defaultWorkspace: "ws-1" });
      expect(moderationEntry()).toHaveAccessibleName("Moderation, 3 join requests");
    });

    it("opens the moderation tab from the public link's open requests", async () => {
      mockGate.canModerate = true;
      mockShellState.mainSurface = { kind: "settings", tab: "workspace" };
      const user = userEvent.setup();
      renderSettings();
      await user.click(await screen.findByRole("button", { name: "Public link panel" }));
      expect(await screen.findByTestId("moderation-settings")).toBeInTheDocument();
    });
  });

  it("opens a workspace moderation deep link for moderators", async () => {
    mockGate.canModerate = true;
    mockShellState.mainSurface = { kind: "settings", tab: "workspace-moderation" };
    renderSettings();
    expect(await screen.findByTestId("moderation-settings")).toBeInTheDocument();
  });

  it("hides workspace moderation in the direct space", () => {
    mockGate.canModerate = true;
    startRelayWithDirectSpace();
    mockWorkspace.workspaceId = DIRECT_SPACE_ID;
    mockShellState.mainSurface = { kind: "settings", tab: "workspace-moderation" };
    renderSettings();
    expect(screen.queryByRole("button", { name: "Moderation" })).not.toBeInTheDocument();
    expect(screen.getByTestId("profile-settings")).toBeInTheDocument();
  });

  describe("Moderation tab", () => {
    it("is hidden for a non-operator, whom a deep link takes to the operators-only page", async () => {
      mockShellState.mainSurface = { kind: "settings", tab: "moderation" };
      renderSettings();
      expect(screen.queryByRole("group", { name: "Instance" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Moderation" })).not.toBeInTheDocument();
      expect(await screen.findByTestId("instance-moderation")).toBeInTheDocument();
      expect(screen.queryByTestId("profile-settings")).not.toBeInTheDocument();
    });

    it("is offered to an instance operator under Instance", async () => {
      mockOperator.isOperator = true;
      const user = userEvent.setup();
      renderSettings();

      const instance = screen.getByRole("group", { name: "Instance" });
      await user.click(within(instance).getByRole("button", { name: "Instance moderation" }));
      expect(await screen.findByTestId("instance-moderation")).toBeInTheDocument();
    });
  });

  it("lists the server's features in About", async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.click(screen.getByRole("button", { name: "About" }));
    expect(screen.getByRole("list", { name: "Server features" })).toBeInTheDocument();
  });

  describe("Bots tab", () => {
    it("is offered to a moderator and opens the bots panel", async () => {
      mockGate.canModerate = true;
      const user = userEvent.setup();
      renderSettings();
      const workspace = screen.getByRole("group", { name: "Workspace" });
      await user.click(within(workspace).getByRole("button", { name: "Bots & webhooks" }));
      expect(await screen.findByTestId("bots-settings")).toBeInTheDocument();
    });

    it("is hidden from a member, even when deep-linked", () => {
      mockShellState.mainSurface = { kind: "settings", tab: "bots" };
      renderSettings();
      expect(screen.queryByRole("button", { name: "Bots & webhooks" })).not.toBeInTheDocument();
      expect(screen.getByTestId("profile-settings")).toBeInTheDocument();
    });

    it("is hidden while the bots feature is switched off", () => {
      mockGate.canModerate = true;
      mockShellState.mainSurface = { kind: "settings", tab: "bots" };
      renderSettings({ bots: ServerFeatureState.DISABLED });
      expect(screen.queryByRole("button", { name: "Bots & webhooks" })).not.toBeInTheDocument();
      expect(screen.getByTestId("profile-settings")).toBeInTheDocument();
    });

    it("is hidden in a direct space", () => {
      startRelayWithDirectSpace();
      mockWorkspace.workspaceId = DIRECT_SPACE_ID;
      mockGate.canModerate = true;
      renderSettings();
      expect(screen.queryByRole("button", { name: "Bots & webhooks" })).not.toBeInTheDocument();
    });
  });

  describe("Emoji tab", () => {
    it("is offered while the server runs custom emoji", () => {
      renderSettings();
      expect(screen.getByRole("button", { name: "Emoji" })).toBeInTheDocument();
    });

    it("is hidden, even when deep-linked, while custom emoji is switched off", () => {
      mockShellState.mainSurface = { kind: "settings", tab: "emoji" };
      renderSettings({ custom_emoji: ServerFeatureState.DISABLED });
      expect(screen.queryByRole("button", { name: "Emoji" })).not.toBeInTheDocument();
      expect(screen.getByTestId("profile-settings")).toBeInTheDocument();
    });
  });

  it("hides Pipelines, State and Emoji in a direct space, even when deep-linked", () => {
    startRelayWithDirectSpace();
    mockWorkspace.workspaceId = DIRECT_SPACE_ID;
    mockShellState.mainSurface = { kind: "settings", tab: "pipelines" };
    renderSettings();

    fireEvent.click(screen.getByRole("button", { name: "Advanced" }));
    for (const name of ["Pipelines", "State", "Emoji"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "Relay & identity" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Keyboard & shortcuts" })).toBeInTheDocument();
    expect(screen.getByTestId("profile-settings")).toBeInTheDocument();
  });

  it("keeps a section that could not load inside the section", async () => {
    const user = userEvent.setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderSettings();
    await user.click(screen.getByRole("button", { name: "Contacts" }));
    expect(await screen.findByText("This part of the app could not load")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Profile" }));
    expect(screen.getByTestId("profile-settings")).toBeInTheDocument();
  });

  it("moves focus to the search field when a settings tab is opened, unless it is already inside the panel", () => {
    const panel = () => (
      <main data-panel="mainSurface" tabIndex={-1} data-testid="panel">
        <SettingsPage />
      </main>
    );
    mockShellState.mainSurface = { kind: "settings", tab: "agents" };
    const wrapper = withServerInfo();
    const { rerender } = render(panel(), { wrapper });
    expect(screen.getByRole("combobox", { name: "Search settings" })).toHaveFocus();

    screen.getByRole("button", { name: "Close settings" }).focus();
    mockShellState.mainSurface = { kind: "settings", tab: "bots" };
    rerender(
      <main data-panel="mainSurface" tabIndex={-1} data-testid="panel">
        <SettingsPage />
      </main>,
    );
    expect(screen.getByRole("button", { name: "Close settings" })).toHaveFocus();
  });

  it("turns the section list into one menu above the content in a narrow window", async () => {
    const user = userEvent.setup();
    mockShellState.shellWidth = "narrow";
    mockGate.canModerate = true;
    renderSettings();

    expect(screen.queryByRole("navigation", { name: "Settings sections" })).not.toBeInTheDocument();
    const menu = screen.getByRole("combobox", { name: "Settings sections" });
    expect(menu).toHaveValue("profile");
    const labels = within(menu)
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(labels).toEqual(
      expect.arrayContaining(["Profile", "Keyboard & shortcuts", "Plugins", "Workspace"]),
    );

    await user.selectOptions(menu, "keyboard");
    expect(screen.getByTestId("keybind-settings")).toBeInTheDocument();
    expect(menu).toHaveValue("keyboard");
  });

  it("keeps the section list beside the content in a medium window", () => {
    mockShellState.shellWidth = "medium";
    renderSettings();
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Settings sections" })).not.toBeInTheDocument();
  });
});
