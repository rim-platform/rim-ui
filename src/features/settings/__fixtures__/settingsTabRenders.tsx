import { vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";

vi.mock("../../../core/runtime/RuntimeProvider", () => ({
  useRuntime: vi.fn(() => ({
    platform: "desktop",
    capabilities: {
      pluginHost: true,
      webPlugins: true,
      agent: true,
      identityKeys: true,
      identityBackup: true,
    },
  })),
}));
const keys = vi.hoisted(() => ({
  fetchMyKeyIdentity: vi.fn(),
  reconcileDeviceKeys: vi.fn(),
  defaultDeviceName: vi.fn(),
  deviceKeepsRecoveryKit: vi.fn(),
  requestKeyStorage: vi.fn(),
  confirmRecoveryKitSaved: vi.fn(),
  syncKeyLog: vi.fn(),
  settleDeviceKeys: vi.fn(),
  rotateIdentityKey: vi.fn(),
  publishProfileCard: vi.fn(),
  profileCardIsStale: vi.fn(),
  profileCardRelays: vi.fn(),
}));
vi.mock("../../key-identity/api/keyIdentity", () => keys);
const backup = vi.hoisted(() => ({ sync: vi.fn() }));
vi.mock("../../key-identity/api/identityBackup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../key-identity/api/identityBackup")>()),
  syncIdentityBackup: backup.sync,
}));
vi.mock("../../workspaces/api/useCurrentUser", () => ({
  useCurrentUser: () => ({
    data: { id: "u-alice", username: "alice", displayName: "Alice", principalId: null },
  }),
}));
vi.mock("../../../core/tauri/safeInvoke", () => ({ safeInvoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => null),
  isTauri: () => false,
}));
vi.mock("../../updater/components/AboutLogFolder", () => ({
  AboutLogFolder: () => <button type="button">Open log folder</button>,
}));
vi.mock("../../updater/components/AboutNotices", () => ({
  AboutNotices: () => <p>Third-party licences</p>,
}));
vi.mock("../../updater/components/AboutUpdates", () => ({
  AboutVersion: () => <p>Version 9.9.9</p>,
  AboutUpdates: () => <button type="button">Check for updates</button>,
}));
vi.mock("../../updater/components/AboutServer", () => ({
  AboutServerVersion: () => <p>Server 8.8.8</p>,
  AboutServerApiBanner: () => null,
  AboutServerFeatures: () => null,
}));
vi.mock("../../plugins/registry/components/RegistryNotes", () => ({ RegistryNotes: () => null }));
vi.mock("../../plugins/registry/signing", () => ({
  usePluginSigning: () => ({ canSign: false, identity: undefined }),
}));
vi.mock("../../plugins/api/usePluginList", () => ({
  usePluginList: vi.fn(() => ({ data: [], isLoading: false })),
  useInstalledPlugins: vi.fn(() => ({ data: [], isLoading: false })),
}));
vi.mock("../../plugins/api/usePluginActions", () => ({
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
vi.mock("../../plugins/api/usePluginCapabilities", () => ({
  useApproveCapabilities: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  useGrantCommands: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  useRevokeCapability: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}));
vi.mock("../../commands/api/useCommands", () => ({
  useCommands: vi.fn(() => ({ data: [] })),
  reloadCommands: vi.fn(),
  fetchCommandList: vi.fn(async () => []),
}));

const requestMock = vi.fn();
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
vi.mock("../../../shared/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), dismiss: vi.fn() },
}));

vi.mock("../../agents/components/AgentProgramsSection", () => ({
  AgentProgramsSection: () => null,
}));
vi.mock("../../agents/cloud/CloudAgentsSection", () => ({ CloudAgentsSection: () => null }));
vi.mock("../../agents/components/useAgentInstaller", () => ({
  useAgentInstaller: () => ({
    catalog: null,
    catalogError: null,
    busy: null,
    progress: null,
    errors: {},
    justInstalled: null,
    install: () => Promise.resolve(),
    remove: () => Promise.resolve(),
    dismissJustInstalled: () => undefined,
  }),
}));

import { PluginSettingsPage } from "../../plugins/components/PluginSettingsPage";
import { usePluginList } from "../../plugins/api/usePluginList";
import type { PluginInfo } from "../../plugins/types";
import { queryKeys } from "../../../core/query/keys";
import { KeyIdentitySettings } from "../../key-identity/components/KeyIdentitySettings";
import { RelayIdentitySettings } from "../../key-identity/components/RelayIdentitySettings";
import { WorkspaceNameSettings } from "../components/WorkspaceNameSettings";
import { WorkspaceInvites } from "../components/WorkspaceInvites";
import { PublicLinkSettings } from "../components/PublicLinkSettings";
import { WorkspaceDmPolicySettings } from "../../dm-policy/components/WorkspaceDmPolicySettings";
import { WorkspacePluginSettings } from "../../plugins/registry/components/WorkspacePluginSettings";
import { WorkspaceOwnerSettings } from "../components/WorkspaceOwnerSettings";
import { DmMembers, DmOutside } from "../../../core/graphql/generated/schema-types";
import { recordStayedMacros } from "../../macros/runtime/macroMoves";
import {
  ServerMemberRoleGql,
  WorkspaceInviteState,
} from "../../../core/graphql/generated/schema-types";
import { BotsSettings } from "../../bots/components/BotsSettings";
import { useRelayStore } from "../../relay/state/useRelayStore";
import {
  abuseReport,
  ipBlock,
  moderationHandlers,
  principalBlock,
} from "../../instance-moderation/__fixtures__/instanceModeration";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import { serverInfoQueryClient } from "../../../test/serverInfo";
import {
  baseReadHandlers,
  routeRequests,
  workspaceMembers,
} from "../../conversations/__fixtures__/conversations";
import { AboutRim } from "../components/AboutRim";
import { AccountSettings } from "../components/AccountSettings";
import { LanguageTimeSettings } from "../components/LanguageTimeSettings";
import { ModerationSettings } from "../components/ModerationSettings";
import { ProfileSettings } from "../components/ProfileSettings";
import { AgentsSettings } from "../../agents/components/AgentsSettings";
import { useAgentProgramsStore } from "../../agents/state/useAgentProgramsStore";
import { useConnectedAgentsStore } from "../../agents/state/useConnectedAgentsStore";
import { invoke } from "@tauri-apps/api/core";
import { AgentSettingsPanel } from "../../agent/settings/AgentSettingsPanel";
import { KeyboardShortcutsSettings } from "../../commands/components/KeyboardShortcutsSettings";
import { UserCommandSettings } from "../../commands/components/UserCommandSettings";
import { DesktopSettings } from "../../desktop-shell/components/DesktopSettings";
import { DmSettings } from "../../dm-policy/components/DmSettings";
import { EmojiManagement } from "../../emoji/components/EmojiManagement";
import { InstanceModerationSettings } from "../../instance-moderation/components/InstanceModerationSettings";
import { MacroSettings } from "../../macros/components/MacroSettings";
import { MessageDisplaySettings } from "../../messages/components/MessageDisplaySettings";
import { NotificationSettings } from "../../notifications/components/NotificationSettings";
import { PipelineSettings } from "../../pipelines/components/PipelineSettings";
import { PluginDevSettings } from "../../plugins/components/PluginDevSettings";
import { ContactsSettings } from "../../relay/components/ContactsSettings";
import { WorkspaceStateSettings } from "../../workspace-state/components/WorkspaceStateSettings";
import {
  BOT_EVENTS,
  INCOMING_WEBHOOKS,
  WEBHOOK_FORMATS,
  WORKSPACE_RENAME,
} from "../../updater/api/serverCapabilities";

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
    manifest_hash: "",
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

/** A heading or button that only exists once a tab has loaded what it asks for. */
interface Settled {
  role: "button" | "heading";
  name: string | RegExp;
}

/**
 * Renders a tab for a signed-in moderator of workspace `ws-1` on a server that offers every
 * feature, and gives the tab time to load what it asks for.
 *
 * @param tab - The tab to render.
 * @param options - `settled` for the heading or button that only exists once the tab has loaded
 *   (without it the render waits a fixed 400 ms), `handlers` for what the tab asks beyond the common reads, `relay` to start the relay
 *   session, and `prepare` to seed the query client.
 * @returns The element holding the rendered tab.
 */
async function renderTab(
  tab: ReactElement,
  options: {
    settled?: Settled;
    handlers?: Record<string, (vars: Record<string, unknown>) => unknown>;
    relay?: boolean;
    prepare?: (qc: ReturnType<typeof serverInfoQueryClient>) => void;
  },
): Promise<HTMLElement> {
  useRelayStore.getState().reset();
  if (options.relay) {
    useRelayStore.getState().setStarted(
      { serverId: "rims1_relay", roles: ["host", "relay"], directSpaceId: "direct-1" },
      {
        endpoint: "http://localhost:8080/api",
        userId: "u1",
        principalId: OWN_PRINCIPAL,
        deviceId: "d1",
      },
      [],
    );
  }
  routeRequests(requestMock, {
    ...options.handlers,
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
  signIn(qc);
  options.prepare?.(qc);
  let container!: HTMLElement;
  await act(async () => {
    container = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>{tab}</MemoryRouter>
      </QueryClientProvider>,
    ).container;
    if (!options.settled) await new Promise((resolve) => setTimeout(resolve, 400));
  });
  if (options.settled) {
    await screen.findByRole(options.settled.role, { name: options.settled.name });
  }
  return container;
}

/** Signs `me` in on a server that offers account deletion. */
function signIn(qc: ReturnType<typeof serverInfoQueryClient>) {
  useAuthStore.setState({ session: { userId: "me" } });
  qc.setQueryData(queryKeys.accountDeletion("me"), { supported: true, scheduledFor: null });
}

/** A tab that shows a one-sentence intro: Row.budget for a simple one. */
const SIMPLE_BUDGET = 600;
/** The same for a tab with several sections. */
const TAB_BUDGET = 1000;

function tabRow(tab: string, budget: number, element: () => ReactElement, settled?: Settled): Row {
  return { tab, budget, render: () => renderTab(element(), { settled }) };
}

const OWN_PRINCIPAL = "rimp1_txDLbnipi5i3kCJtJwBOUixzv_MY8OnU0mcy--Tyje0";

const OWN_KEYS = {
  principalId: "rimp1_alice",
  keySeq: 0,
  keyLog: [],
  devices: [
    {
      deviceId: "d-this",
      publicKey: "pk1",
      name: "Laptop",
      keySeq: 0,
      certificate: { payload: "{}", signature: "ed25519:s" },
      addedAt: "2026-10-09T07:00:00Z",
      lastUsedAt: null,
      revokedAt: null,
    },
  ],
  profileCard: null,
};

/** Renders a key settings tab on a desktop that holds the account's identity key. */
async function renderKeyTab(
  tab: ReactElement,
  settled: { role: "button" | "heading"; name: string },
  relay = false,
): Promise<HTMLElement> {
  useRelayStore.getState().reset();
  if (relay) {
    useRelayStore.getState().setStarted(
      { serverId: "rims1_relay", roles: ["host", "relay"], directSpaceId: "direct-1" },
      {
        endpoint: "http://localhost:8080/api",
        userId: "u1",
        principalId: OWN_PRINCIPAL,
        deviceId: "d1",
      },
      [],
    );
  }
  backup.sync.mockResolvedValue({
    archive: "ready",
    holdsIdentityKey: true,
    hasBackupKey: false,
    backedUp: false,
    wrapped: false,
  });
  Object.values(keys).forEach((fn) => fn.mockReset());
  keys.fetchMyKeyIdentity.mockResolvedValue(OWN_KEYS);
  keys.syncKeyLog.mockResolvedValue({ principalId: "rimp1_alice", seq: 0, holdsIdentityKey: true });
  keys.settleDeviceKeys.mockResolvedValue({ deviceId: "d-this" });
  keys.profileCardRelays.mockReturnValue(["http://localhost:8080"]);
  keys.profileCardIsStale.mockReturnValue(false);
  keys.reconcileDeviceKeys.mockResolvedValue(null);
  keys.defaultDeviceName.mockResolvedValue("Laptop");
  keys.deviceKeepsRecoveryKit.mockReturnValue(false);
  keys.requestKeyStorage.mockResolvedValue("persisted");
  keys.publishProfileCard.mockResolvedValue(undefined);
  const qc = serverInfoQueryClient();
  signIn(qc);
  const { container } = render(<QueryClientProvider client={qc}>{tab}</QueryClientProvider>);
  await screen.findByRole(settled.role, { name: settled.name });
  return container;
}

/** The Workspace tab as an owner sees it, with one invite. */
async function renderWorkspace(): Promise<HTMLElement> {
  useWorkspaceStore.setState({ workspaceId: "ws-1" });
  routeRequests(requestMock, {
    "query Server(": () => ({ server: { id: "ws-1", name: "Acme", viewerRole: "OWNER" } }),
    "query ServerMembers": () => ({
      serverMembers: [
        { ...workspaceMembers[0], memberRole: ServerMemberRoleGql.OWNER },
        workspaceMembers[1],
      ],
    }),
    "query WorkspaceInvites": () => ({
      workspaceInvites: {
        items: [
          {
            id: "inv-1",
            role: ServerMemberRoleGql.MEMBER,
            useCount: 0,
            maxUses: 10,
            expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
            createdAt: new Date(Date.now() - 86_400_000).toISOString(),
            createdById: "me",
            revokedAt: null,
            state: WorkspaceInviteState.ACTIVE,
            createdBy: { id: "me", username: "me", displayName: "Ivana", avatarUrl: null },
          },
        ],
        next: null,
        prev: null,
        pageInfo: { hasNext: false, hasPrev: false },
      },
    }),
    "query WorkspaceDmPolicy": () => ({
      server: { id: "ws-1", dmOutsideFloor: "NONE", dmMemberDefault: "DIRECT" },
    }),
    "query PublicJoinLink": () => ({
      publicJoinLink: {
        serverId: "ws-1",
        enabled: false,
        mode: "DIRECT",
        role: "MEMBER",
        allowRemote: true,
        enabledAt: null,
        issuedAt: null,
        token: null,
        url: null,
        joinsLastDay: 0,
        joinsLastWeek: 0,
        openRequests: 0,
      },
    }),
  });
  const qc = serverInfoQueryClient(
    {},
    { defaultWorkspace: "ws-default", capabilities: [WORKSPACE_RENAME] },
  );
  signIn(qc);
  const { container } = render(
    <QueryClientProvider client={qc}>
      <div className="space-y-10">
        <WorkspaceNameSettings serverId="ws-1" />
        <WorkspaceInvites serverId="ws-1" />
        <PublicLinkSettings serverId="ws-1" />
        <WorkspaceDmPolicySettings serverId="ws-1" />
        <WorkspacePluginSettings serverId="ws-1" />
        <WorkspaceOwnerSettings serverId="ws-1" />
      </div>
    </QueryClientProvider>,
  );
  await screen.findByText("Revoke");
  await screen.findByText("Delete workspace", { selector: "h3" });
  await screen.findByText("From outside the workspace");
  return container;
}

export interface Row {
  /** The tab's name in failure messages. */
  tab: string;
  /** The most characters the tab shows before anything is opened. */
  budget: number;
  /** Renders the tab in the state that shows the most text and waits until it has settled. */
  render: () => Promise<HTMLElement>;
}

/** Every settings tab rendered in the state that shows the most, with the text budget of each. */
export const ROWS: Row[] = [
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
  tabRow("profile", TAB_BUDGET, () => <ProfileSettings />, { role: "button", name: "Change…" }),
  tabRow(
    "account & devices",
    TAB_BUDGET,
    () => <AccountSettings onNavigateToWorkspace={vi.fn()} />,
    {
      role: "heading",
      name: "Delete account",
    },
  ),
  tabRow("language & time", SIMPLE_BUDGET, () => <LanguageTimeSettings />, {
    role: "heading",
    name: "Clock",
  }),
  tabRow("desktop", SIMPLE_BUDGET, () => <DesktopSettings />, {
    role: "heading",
    name: "Desktop",
  }),
  {
    tab: "contacts, with the relay on",
    budget: TAB_BUDGET,
    render: async () => {
      const container = await renderTab(<ContactsSettings />, {
        settled: { role: "heading", name: "Add a contact" },
        relay: true,
        prepare: (qc) => qc.setQueryData(queryKeys.relayContacts, []),
      });
      await screen.findByText("No contacts yet.");
      return container;
    },
  },
  tabRow("messages", TAB_BUDGET, () => <MessageDisplaySettings />, {
    role: "heading",
    name: "Unread",
  }),
  {
    tab: "direct messages, with the relay on",
    budget: TAB_BUDGET,
    render: async () => {
      const container = await renderTab(<DmSettings />, {
        settled: { role: "heading", name: "Blocked people" },
        relay: true,
        handlers: {
          "query MyDmSettings": () => ({
            myDmSettings: {
              outside: DmOutside.REQUESTS,
              workspaces: [
                {
                  workspaceId: "ws-1",
                  members: DmMembers.DIRECT,
                  memberDefault: DmMembers.REQUESTS,
                },
              ],
              effectiveOutside: DmOutside.REQUESTS,
              outsideFloorFrom: null,
            },
          }),
          "query MyServers": () => ({ myServers: [{ id: "ws-1", name: "Acme", owner: null }] }),
        },
        prepare: (qc) => {
          qc.setQueryData(queryKeys.myBlockedPrincipals, []);
          qc.setQueryData(queryKeys.myReadReceipts, "on");
        },
      });
      await screen.findByText("Read messages");
      await screen.findByText("Outside your workspaces");
      await screen.findByText("Blocked people");
      return container;
    },
  },
  {
    tab: "notifications, with a workspace",
    budget: TAB_BUDGET,
    render: async () => {
      useWorkspaceStore.setState({ workspaceId: "ws-1" });
      return renderTab(<NotificationSettings />, {
        settled: { role: "heading", name: "Pause notifications" },
        handlers: {
          "query MyNotificationSettings": () => ({
            myNotificationSettings: {
              serverId: "ws-1",
              defaultLevel: "ALL",
              keywords: [],
              dnd: null,
              dndPaused: false,
              dndPausedUntil: null,
              digest: "OFF",
            },
          }),
        },
      });
    },
  },
  tabRow("emoji", SIMPLE_BUDGET, () => <EmojiManagement serverId="ws-1" />, {
    role: "heading",
    name: "Upload Emoji",
  }),
  {
    tab: "keyboard & shortcuts, keybinds loaded",
    budget: TAB_BUDGET,
    render: () =>
      renderTab(<KeyboardShortcutsSettings />, {
        settled: { role: "heading", name: "Keybinds" },
        handlers: { "query ResolvedKeybinds": () => ({ resolvedKeybinds: [] }) },
      }),
  },
  tabRow("commands", TAB_BUDGET, () => <UserCommandSettings />, {
    role: "button",
    name: "New command",
  }),
  {
    tab: "macros, one that stayed in a workspace",
    budget: TAB_BUDGET,
    render: async () => {
      recordStayedMacros("me", "ws-2", [
        {
          workspaceId: "ws-2",
          workspaceName: "Design",
          macroId: "m-1",
          title: "Old triage",
          reason: "unknown command step `x.y`",
        },
      ]);
      return renderTab(<MacroSettings />, {
        settled: { role: "heading", name: "Not moved yet" },
      });
    },
  },
  tabRow("pipelines", TAB_BUDGET, () => <PipelineSettings />, {
    role: "button",
    name: "New Pipeline",
  }),
  {
    tab: "agents, on the desktop with one program RIM starts",
    budget: TAB_BUDGET,
    render: async () => {
      const agentId = "agent-1";
      const paired = "2026-11-06T10:00:00.000Z";
      Object.assign(window, { __TAURI_INTERNALS__: {} });
      vi.mocked(invoke).mockImplementation(async (command: string, args?: unknown) => {
        if (command === "agent_bridge_status") {
          return { enabled: true, listening: true, error: null, port: 47821 };
        }
        if (command === "agent_runner_find") {
          const { names } = args as { names: string[] };
          return names.map((name) => `/usr/bin/${name}`);
        }
        return null;
      });
      useConnectedAgentsStore.setState({
        agents: [
          {
            id: agentId,
            name: "Claude Code",
            tokenHash: "hash-1",
            pairedAt: paired,
            grants: { "ws-1": { all: false, channelIds: ["c1", "c2"] } },
            pluginApprovals: {},
            commandApprovals: [],
            projectId: null,
          },
        ],
      });
      useAgentProgramsStore.setState({
        profiles: [
          {
            id: "profile-1",
            name: "Claude Code",
            program: "claude-agent-acp",
            resolvedProgram: "/usr/bin/claude-agent-acp",
            args: [],
            defaultFolder: null,
            presetId: "claude-code",
            agentId,
            token: "rimagent_fixture-token",
            addedAt: paired,
          },
        ],
      });
      try {
        return await renderTab(<AgentsSettings />, {
          settled: { role: "button", name: "Start a session with Claude Code" },
        });
      } finally {
        delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
        useConnectedAgentsStore.setState({ agents: [] });
        useAgentProgramsStore.setState({ profiles: [] });
        vi.mocked(invoke).mockImplementation(async () => null);
      }
    },
  },
  tabRow("assistant", TAB_BUDGET, () => <AgentSettingsPanel />, {
    role: "heading",
    name: "Plugin commands it may run",
  }),
  tabRow("workspace moderation", TAB_BUDGET, () => <ModerationSettings serverId="ws-1" />, {
    role: "heading",
    name: "Reports",
  }),
  {
    tab: "instance moderation, not an operator",
    budget: TAB_BUDGET,
    render: async () => {
      const container = await renderTab(<InstanceModerationSettings />, {
        settled: { role: "heading", name: "Instance operators only" },
        handlers: moderationHandlers({
          operator: false,
          reports: [],
          principalBlocks: [],
          ipBlocks: [],
        }),
      });
      await screen.findByText("Instance operators only");
      return container;
    },
  },
  {
    tab: "instance moderation, an operator",
    budget: TAB_BUDGET,
    render: async () => {
      const container = await renderTab(<InstanceModerationSettings />, {
        settled: { role: "heading", name: "Blocked addresses" },
        relay: true,
        handlers: {
          ...moderationHandlers({
            operator: true,
            reports: [abuseReport("r1")],
            principalBlocks: [principalBlock("rimp1_mallory")],
            ipBlocks: [ipBlock("203.0.113.0/24")],
          }),
          "query DirectSpaceMessageReports": () => ({
            messageReports: {
              items: [],
              next: null,
              pageInfo: { hasNext: false, hasPrev: false },
            },
          }),
        },
      });
      await screen.findByText("Blocked addresses");
      await screen.findByText("Reported direct messages");
      return container;
    },
  },
  tabRow("state", SIMPLE_BUDGET, () => <WorkspaceStateSettings serverId="ws-1" />, {
    role: "button",
    name: "New entry",
  }),
  tabRow("plugin development", TAB_BUDGET, () => <PluginDevSettings />, {
    role: "heading",
    name: "Sign and publish",
  }),
  tabRow("about", SIMPLE_BUDGET, () => <AboutRim />, {
    role: "button",
    name: "Check for updates",
  }),
  {
    tab: "account & devices, this device holds the identity key",
    budget: 1500,
    render: () =>
      renderKeyTab(<AccountSettings onNavigateToWorkspace={vi.fn()} />, {
        role: "heading",
        name: "Link a device",
      }),
  },
  {
    tab: "security, this device holds the identity key",
    budget: 1500,
    render: () =>
      renderKeyTab(<KeyIdentitySettings />, { role: "button", name: "Replace identity key..." }),
  },
  {
    tab: "workspace, an owner with one invite",
    budget: 1500,
    render: renderWorkspace,
  },
  {
    tab: "relay & identity, the relay on and this device holds the identity key",
    budget: 1500,
    render: () =>
      renderKeyTab(
        <MemoryRouter>
          <RelayIdentitySettings />
        </MemoryRouter>,
        { role: "button", name: "Turn on backup" },
        true,
      ),
  },
];
