import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";

vi.mock("../../core/runtime/RuntimeProvider", () => ({
  useRuntime: vi.fn(() => ({
    platform: "desktop",
    capabilities: { pluginHost: true, webPlugins: true, agent: true },
  })),
}));
vi.mock("../../core/tauri/safeInvoke", () => ({ safeInvoke: vi.fn() }));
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
import { BotsSettings } from "../bots/components/BotsSettings";
import { serverInfoQueryClient } from "../../test/serverInfo";
import { routeRequests } from "../conversations/__fixtures__/conversations";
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
