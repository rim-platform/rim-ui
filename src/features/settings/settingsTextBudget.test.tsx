import { describe, it, expect, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";

vi.mock("../../core/runtime/RuntimeProvider", () => ({
  useRuntime: vi.fn(() => ({
    platform: "desktop",
    capabilities: { pluginHost: true, webPlugins: true, agent: true },
  })),
}));
vi.mock("../../core/tauri/safeInvoke", () => ({ safeInvoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => null),
  isTauri: () => false,
}));
vi.mock("../updater/components/AboutLogFolder", () => ({
  AboutLogFolder: () => <button type="button">Open log folder</button>,
}));
vi.mock("../updater/components/AboutNotices", () => ({
  AboutNotices: () => <p>Third-party licences</p>,
}));
vi.mock("../updater/components/AboutUpdates", () => ({
  AboutVersion: () => <p>Version 9.9.9</p>,
  AboutUpdates: () => <button type="button">Check for updates</button>,
}));
vi.mock("../updater/components/AboutServer", () => ({
  AboutServerVersion: () => <p>Server 8.8.8</p>,
  AboutServerApiBanner: () => null,
  AboutServerFeatures: () => null,
}));
vi.mock("../plugins/registry/components/RegistryNotes", () => ({ RegistryNotes: () => null }));
vi.mock("../plugins/registry/signing", () => ({
  usePluginSigning: () => ({ canSign: false, identity: undefined }),
}));
vi.mock("../plugins/api/usePluginList", () => ({
  usePluginList: vi.fn(() => ({ data: [], isLoading: false })),
}));
vi.mock("../plugins/api/usePluginActions", () => ({
  usePluginEnable: vi.fn(() => ({ mutate: vi.fn() })),
  usePluginDisable: vi.fn(() => ({ mutate: vi.fn() })),
  usePluginUninstall: vi.fn(() => ({ mutate: vi.fn() })),
  usePluginInstallFromLocal: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  usePluginInstallFromLink: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  fetchLinkBundle: vi.fn(),
  usePluginInstallFromGit: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  usePluginTrustFingerprint: vi.fn(() => ({
    mutate: vi.fn(),
    isPending: false,
    variables: undefined,
  })),
  usePluginUpdate: vi.fn(() => ({ mutate: vi.fn(), isPending: false, variables: undefined })),
}));
vi.mock("../plugins/api/usePluginCapabilities", () => ({
  useApproveCapabilities: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  useGrantCommands: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  useRevokeCapability: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}));
vi.mock("../commands/api/useCommands", () => ({
  useCommands: vi.fn(() => ({ data: [] })),
  reloadCommands: vi.fn(),
  fetchCommandList: vi.fn(async () => []),
}));

const requestMock = vi.fn();
vi.mock("../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
vi.mock("../../shared/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), dismiss: vi.fn() },
}));

import { PluginSettingsPage } from "../plugins/components/PluginSettingsPage";
import { usePluginList } from "../plugins/api/usePluginList";
import type { PluginInfo } from "../plugins/types";
import { queryKeys } from "../../core/query/keys";
import { ServerMemberRoleGql } from "../../core/graphql/generated/schema-types";
import { BotsSettings } from "../bots/components/BotsSettings";
import { serverInfoQueryClient } from "../../test/serverInfo";
import { baseReadHandlers, routeRequests } from "../conversations/__fixtures__/conversations";
import { AboutRim } from "./components/AboutRim";
import { AccountSettings } from "./components/AccountSettings";
import { LanguageTimeSettings } from "./components/LanguageTimeSettings";
import { ModerationSettings } from "./components/ModerationSettings";
import { ProfileSettings } from "./components/ProfileSettings";
import { AgentSettingsPanel } from "../agent/settings/AgentSettingsPanel";
import { KeyboardShortcutsSettings } from "../commands/components/KeyboardShortcutsSettings";
import { UserCommandSettings } from "../commands/components/UserCommandSettings";
import { DesktopSettings } from "../desktop-shell/components/DesktopSettings";
import { DmSettings } from "../dm-policy/components/DmSettings";
import { EmojiManagement } from "../emoji/components/EmojiManagement";
import { InstanceModerationSettings } from "../instance-moderation/components/InstanceModerationSettings";
import { MacroSettings } from "../macros/components/MacroSettings";
import { MessageDisplaySettings } from "../messages/components/MessageDisplaySettings";
import { NotificationSettings } from "../notifications/components/NotificationSettings";
import { PipelineSettings } from "../pipelines/components/PipelineSettings";
import { PluginDevSettings } from "../plugins/components/PluginDevSettings";
import { ContactsSettings } from "../relay/components/ContactsSettings";
import { WorkspaceStateSettings } from "../workspace-state/components/WorkspaceStateSettings";
import { BOT_EVENTS, INCOMING_WEBHOOKS, WEBHOOK_FORMATS } from "../updater/api/serverCapabilities";

/**
 * The text of a rendered tab as a person sees it before opening anything: every `<details>`
 * keeps its `<summary>` and loses the rest.
 *
 * @param container - The element holding the rendered tab.
 * @returns The text with whitespace collapsed.
 */
function visibleText(container: HTMLElement): string {
  const clone = container.cloneNode(true) as HTMLElement;
  for (const details of Array.from(clone.querySelectorAll("details"))) {
    for (const child of Array.from(details.children)) {
      if (child.tagName !== "SUMMARY") child.remove();
    }
  }
  return (clone.textContent ?? "").replace(/\s+/g, " ").trim();
}

function makePlugin(overrides: Partial<PluginInfo>): PluginInfo {
  return {
    plugin_id: "dev.example.test",
    manifest_id: "dev.example.test",
    display_name: "Test Plugin",
    version: "1.0.0",
    description: "A test plugin",
    author: "Test Author",
    enabled: false,
    capabilities: [],
    approved_capabilities: [],
    approved_ai_commands: [],
    ai_callable_commands: [],
    ai_consent_required: false,
    fingerprint_changed: false,
    ...overrides,
  };
}

function bot(n: number) {
  return {
    userId: `bot-${n}`,
    serverId: "ws-1",
    name: `Bot ${n}`,
    runBy: `Team ${n}`,
    readsGoTo: `Server ${n}`,
    addedByName: "Ivana",
    createdAt: "2026-11-01T00:00:00Z",
    deactivatedAt: null,
  };
}

async function renderBots(bots: unknown[]): Promise<HTMLElement> {
  routeRequests(requestMock, {
    "query Bots(": () => ({ bots }),
    "query IncomingWebhooks(": () => ({ incomingWebhooks: [] }),
    "query WebhookFormats(": () => ({ webhookFormats: [] }),
  });
  const qc = serverInfoQueryClient(
    {},
    { capabilities: [INCOMING_WEBHOOKS, WEBHOOK_FORMATS, BOT_EVENTS] },
  );
  const ui: ReactElement = (
    <QueryClientProvider client={qc}>
      <BotsSettings serverId="ws-1" />
    </QueryClientProvider>
  );
  const { container } = render(ui);
  await screen.findByText("No incoming webhooks.");
  return container;
}

/**
 * Renders a tab for a signed-in moderator of workspace `ws-1` on a server that offers every
 * feature, and gives the tab time to load what it asks for.
 *
 * @param tab - The tab to render.
 * @returns The element holding the rendered tab.
 */
async function renderTab(tab: ReactElement): Promise<HTMLElement> {
  routeRequests(requestMock, {
    "query Server(": () => ({ server: { id: "ws-1", name: "Acme", viewerRole: "MODERATOR" } }),
    "query ServerBans": () => ({ serverBans: [] }),
    "query MessageReports": () => ({
      messageReports: { items: [], next: null, pageInfo: { hasNext: false, hasPrev: false } },
    }),
    ...baseReadHandlers,
  });
  const qc = serverInfoQueryClient();
  qc.setQueryData(queryKeys.me, {
    id: "u1",
    username: "alice",
    displayName: "Alice",
    avatarUrl: null,
    statusText: null,
    bio: null,
    principalId: null,
    handle: null,
  });
  qc.setQueryData(queryKeys.server("ws-1"), {
    id: "ws-1",
    name: "Acme",
    viewerRole: ServerMemberRoleGql.MODERATOR,
  });
  let container!: HTMLElement;
  await act(async () => {
    container = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>{tab}</MemoryRouter>
      </QueryClientProvider>,
    ).container;
    await new Promise((resolve) => setTimeout(resolve, 400));
  });
  return container;
}

/** A tab that shows a one-sentence intro: Row.budget for a simple one. */
const SIMPLE_BUDGET = 600;
/** The same for a tab with several sections. */
const TAB_BUDGET = 1000;

function tabRow(tab: string, budget: number, element: () => ReactElement): Row {
  return { tab, budget, render: () => renderTab(element()) };
}

interface Row {
  /** The tab's name in failure messages. */
  tab: string;
  /** The most characters the tab shows before anything is opened. */
  budget: number;
  /** Renders the tab in the state that shows the most text and waits until it has settled. */
  render: () => Promise<HTMLElement>;
}

const ROWS: Row[] = [
  {
    tab: "plugins",
    budget: 1500,
    render: async () => {
      const { container } = render(<PluginSettingsPage />);
      await screen.findByText("No plugins installed");
      return container;
    },
  },
  {
    tab: "plugins, two installed",
    budget: 1500,
    render: async () => {
      vi.mocked(usePluginList).mockReturnValue({
        data: [
          makePlugin({
            plugin_id: "chat.rim.github-prs",
            display_name: "GitHub Pull Requests",
            runtime_kind: "WebSandboxed",
            source: {
              kind: "link",
              url: "https://plugins.example.com/prs.rimbundle",
              sha256: "ab",
            },
          }),
          makePlugin({ plugin_id: "chat.rim.k8s-pods", display_name: "Kubernetes Pods" }),
        ],
        isLoading: false,
      } as ReturnType<typeof usePluginList>);
      const { container } = render(<PluginSettingsPage />);
      await screen.findByText("Kubernetes Pods");
      return container;
    },
  },
  {
    tab: "bots",
    budget: 1500,
    render: async () => {
      const container = await renderBots([]);
      await screen.findByText("No bots yet.");
      return container;
    },
  },
  {
    tab: "bots, two bots",
    budget: 1500,
    render: async () => {
      const container = await renderBots([bot(1), bot(2)]);
      await screen.findByText("Bot 2");
      return container;
    },
  },
  tabRow("profile", TAB_BUDGET, () => <ProfileSettings />),
  tabRow("account & devices", TAB_BUDGET, () => (
    <AccountSettings onNavigateToWorkspace={vi.fn()} />
  )),
  tabRow("language & time", SIMPLE_BUDGET, () => <LanguageTimeSettings />),
  tabRow("desktop", SIMPLE_BUDGET, () => <DesktopSettings />),
  tabRow("contacts", SIMPLE_BUDGET, () => <ContactsSettings />),
  tabRow("messages", TAB_BUDGET, () => <MessageDisplaySettings />),
  tabRow("direct messages", SIMPLE_BUDGET, () => <DmSettings />),
  tabRow("notifications", TAB_BUDGET, () => <NotificationSettings />),
  tabRow("emoji", SIMPLE_BUDGET, () => <EmojiManagement serverId="ws-1" />),
  tabRow("keyboard & shortcuts", TAB_BUDGET, () => <KeyboardShortcutsSettings />),
  tabRow("commands", TAB_BUDGET, () => <UserCommandSettings />),
  tabRow("macros", TAB_BUDGET, () => <MacroSettings />),
  tabRow("pipelines", TAB_BUDGET, () => <PipelineSettings />),
  tabRow("assistant", TAB_BUDGET, () => <AgentSettingsPanel />),
  tabRow("workspace moderation", TAB_BUDGET, () => <ModerationSettings serverId="ws-1" />),
  tabRow("instance moderation", TAB_BUDGET, () => <InstanceModerationSettings />),
  tabRow("state", SIMPLE_BUDGET, () => <WorkspaceStateSettings serverId="ws-1" />),
  tabRow("plugin development", TAB_BUDGET, () => <PluginDevSettings />),
  tabRow("about", SIMPLE_BUDGET, () => <AboutRim />),
];

describe("settings text budget", () => {
  for (const row of ROWS) {
    it(`${row.tab} shows at most ${row.budget} characters before anything is opened`, async () => {
      const container = await row.render();
      const text = visibleText(container);
      expect(text.length).toBeLessThanOrEqual(row.budget);
    });
  }
});
