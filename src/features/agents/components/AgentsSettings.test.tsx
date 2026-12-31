import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  isTauri: () => true,
  invoke,
}));
vi.mock("../../../shared/toast", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));
vi.mock("../../plugins/api/usePluginList", () => ({
  useInstalledPlugins: () => ({ data: undefined }),
}));
vi.mock("../../workspaces/api/useMyServers", () => ({
  useMyServers: () => ({ data: [] }),
}));
vi.mock("../../agent/agentAvailability", () => ({ agentAvailable: () => true }));
// The buttons run the agent commands, which only the desktop app has.
const platform = vi.hoisted(() => ({ current: "desktop" }));
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => platform.current,
}));
vi.mock("./AgentPluginsDialog", () => ({
  AgentPluginsDialog: ({ agent }: { agent: { name: string } }) => (
    <div>Plugin commands of {agent.name}</div>
  ),
}));

// Its own tests cover it; here it would ask the installer too.
vi.mock("./AgentProgramsSection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./AgentProgramsSection")>()),
  AgentProgramsSection: () => <p>The supported agents</p>,
}));

// The installer's catalog, which says which programs RIM installed.
const installerCatalog = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("./useAgentInstaller", () => ({
  useAgentInstaller: () => ({
    catalog: installerCatalog.current,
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

// Its own tests cover it; here it would call the desktop app's cloud agent commands.
vi.mock("../cloud/CloudAgentsSection", () => ({
  CloudAgentsSection: () => <h3>Cloud agents</h3>,
}));

vi.mock("./AgentRunsDialog", () => ({
  AgentRunsDialog: ({ agent }: { agent: { name: string } | null }) => (
    <h2>{agent ? `Runs of ${agent.name}` : "All runs"}</h2>
  ),
}));

vi.mock("./AgentSignInDialog", () => ({
  AgentSignInDialog: ({ profile }: { profile: { name: string } }) => (
    <div role="dialog" aria-label={`Sign in to ${profile.name}`} />
  ),
}));

import { toast } from "../../../shared/toast";
import type { AgentSession } from "../acp/agentSession";
import { useAgentSessionDisplayStore } from "../state/useAgentSessionDisplayStore";
import { useAgentRecordStore, type RecordEntry } from "../state/useAgentRecordStore";
import { useAgentsSettingsRequestStore } from "../state/useAgentsSettingsRequestStore";
import { useAgentProgramsStore, type AgentProgramProfile } from "../state/useAgentProgramsStore";
import { useRunningAgentSessionsStore } from "../state/useAgentSessionsStore";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";
import { useStartAgentSessionStore } from "../state/useStartAgentSessionStore";
import { usePendingPairingStore } from "../state/usePendingPairingStore";
import { AgentsSettings } from "./AgentsSettings";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useShellStore } from "../../../shell/state/useShellStore";
import { makeProject } from "../../projects/__fixtures__/projects";
import { useProjectsStore } from "../../projects/state/useProjectsStore";

function renderTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AgentsSettings />
    </QueryClientProvider>,
  );
}

const SWITCH = "Let agents on this computer connect";
const OFF_LINE = "These stay connected, but cannot reach RIM while this is off.";
const EMPTY = "No agents yet.";
const READ_FAILED = "RIM can't check this setting on this computer.";
const LISTEN_FAILED =
  "RIM could not start listening: port 47821 is in use. Close whatever else is using port 47821, then turn this off and on again.";

const AGENT: ConnectedAgent = {
  id: "agent-1",
  name: "Claude Code",
  tokenHash: "hash-1",
  pairedAt: "2026-11-06T10:00:00.000Z",
  grants: {},
  pluginApprovals: {},
  commandApprovals: [],
  projectId: null,
};

const PROFILE: AgentProgramProfile = {
  id: "profile-1",
  name: "Claude Code",
  program: "claude-agent-acp",
  resolvedProgram: "/usr/bin/claude-agent-acp",
  args: [],
  defaultFolder: null,
  presetId: "claude-code",
  agentId: AGENT.id,
  token: "rimagent_settings-token",
  addedAt: AGENT.pairedAt,
};

function entry(at: string, more: Partial<RecordEntry> = {}): RecordEntry {
  return {
    at,
    agentId: "agent-1",
    agentName: "Claude Code",
    tool: "rim_read_messages",
    workspaceId: "w1",
    channelId: null,
    query: false,
    messageIds: [],
    refused: false,
    ...more,
  };
}

interface Status {
  enabled: boolean;
  listening: boolean;
  error: string | null;
  port: number;
}

let status: Status;
let readFails: boolean;
let saveFails: boolean;
let afterSave: Status | null;
/** Where the program lookup finds each name; a name left out is not found. */
let paths: Record<string, string>;
/** The token hash whose agent Claude Code's settings hold, or `null` for none. */
let claudeEntry: string | null;
/** What taking RIM out of Claude Code's settings fails with, or `null` when it works. */
let claudeRemoveFails: string | null;
const reset = vi.fn();

function setCalls() {
  return invoke.mock.calls.filter(([name]) => name === "agent_bridge_set_enabled");
}

async function renderedSwitch() {
  renderTab();
  const toggle = screen.getByRole("switch", { name: SWITCH });
  await waitFor(() => expect(toggle).toBeEnabled());
  return toggle;
}

/** The rows of the list, without the lists inside an open detail. */
function rows(): HTMLElement[] {
  const list = screen.getByRole("list", { name: "Your agents" });
  return [...list.querySelectorAll<HTMLElement>(":scope > li")];
}

/** Opens a row's ⋯ menu and returns its items' names. */
async function menuOf(name: string): Promise<string[]> {
  await userEvent.setup().click(screen.getByRole("button", { name: `More actions for ${name}` }));
  const menu = await screen.findByRole("menu", { name: `Actions for ${name}` });
  return within(menu)
    .getAllByRole("menuitem")
    .map((item) => item.textContent ?? "");
}

describe("AgentsSettings", () => {
  beforeEach(() => {
    platform.current = "desktop";
    status = { enabled: false, listening: false, error: null, port: 47821 };
    readFails = false;
    saveFails = false;
    afterSave = null;
    paths = {};
    claudeEntry = null;
    claudeRemoveFails = null;
    installerCatalog.current = null;
    invoke.mockImplementation(
      (command: string, args?: { enabled?: boolean; names?: string[]; tokenHash?: string }) => {
        switch (command) {
          case "agent_bridge_status":
            return readFails ? Promise.reject("no state") : Promise.resolve(status);
          case "agent_bridge_set_enabled": {
            if (saveFails) return Promise.reject("disk full");
            const enabled = args?.enabled ?? false;
            status = afterSave ?? { enabled, listening: enabled, error: null, port: 47821 };
            return Promise.resolve(status);
          }
          case "agent_runner_find":
            return Promise.resolve((args?.names ?? []).map((name) => paths[name] ?? null));
          case "agent_runner_forget":
            return Promise.resolve(null);
          case "claude_code_rim_entry_is":
            return Promise.resolve(claudeEntry !== null && args?.tokenHash === claudeEntry);
          case "claude_code_remove_rim":
            return claudeRemoveFails === null
              ? Promise.resolve(args?.tokenHash === claudeEntry)
              : Promise.reject(claudeRemoveFails);
          default:
            return Promise.reject(new Error(`unexpected ${command}`));
        }
      },
    );
    useAgentSessionDisplayStore.setState({ showListContext: true, showCost: false });
    useConnectedAgentsStore.setState({ agents: [] });
    useAgentProgramsStore.setState({ profiles: [] });
    useAgentRecordStore.setState({ entries: [] });
    useRunningAgentSessionsStore.setState({ sessions: {} });
    usePendingPairingStore.setState({ reset });
  });

  afterEach(() => {
    invoke.mockReset();
    reset.mockReset();
    vi.mocked(toast.error).mockReset();
    vi.mocked(toast.success).mockReset();
    usePendingPairingStore.setState(usePendingPairingStore.getInitialState(), true);
  });

  describe("the page", () => {
    it("says what agents are in one sentence, and points to the Assistant tab on its own line", async () => {
      await renderedSwitch();
      const headings = screen.getAllByRole("heading");
      expect(headings[0]).toHaveTextContent("Agents");
      expect(
        screen.getByText(/Coding agents on this computer that can read the channels you choose\./),
      ).toHaveTextContent("Coding agents on this computer that can read the channels you choose.");
      expect(screen.getByText(/Looking for the assistant built into RIM\?/)).toHaveTextContent(
        "Looking for the assistant built into RIM? It's under Assistant.",
      );
    });

    it("opens the Assistant tab from the intro", async () => {
      useShellStore.setState({ mainSurface: { kind: "settings", tab: "agents" } });
      const user = userEvent.setup();
      await renderedSwitch();
      await user.click(screen.getByRole("button", { name: "Assistant" }));
      expect(useShellStore.getState().mainSurface).toEqual({ kind: "settings", tab: "agent" });
    });

    it("says when there are no agents, and still offers to add one", async () => {
      await renderedSwitch();
      expect(screen.getByText(EMPTY)).toBeInTheDocument();
      expect(screen.queryByRole("list", { name: "Your agents" })).not.toBeInTheDocument();
      expect(screen.queryByText(OFF_LINE)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Add an agent" })).toBeInTheDocument();
    });

    it("folds the installers, cloud agents, display and connection details under More", async () => {
      await renderedSwitch();
      const more = screen.getByText("More", { selector: "summary" }).closest("details");
      expect(more).not.toHaveAttribute("open");
      const inside = within(more as HTMLElement);
      for (const name of [
        "Supported agents",
        "Cloud agents",
        "Agent session display",
        "Connection details",
      ]) {
        expect(inside.getByRole("heading", { name })).toBeInTheDocument();
      }
      expect(inside.getByText("The supported agents")).toBeInTheDocument();
      expect(inside.getByText("http://127.0.0.1:47821/mcp")).toBeInTheDocument();
      expect(inside.getByText("Off")).toBeInTheDocument();
    });

    it("flips the agent session display switches", async () => {
      const user = userEvent.setup();
      await renderedSwitch();
      const list = screen.getByRole("switch", { name: "Show context use in the sessions list" });
      const cost = screen.getByRole("switch", { name: "Show cost when the agent reports it" });
      expect(list).toBeChecked();
      expect(cost).not.toBeChecked();
      const limits = screen.getByRole("switch", { name: "Show plan limits" });
      expect(limits).toBeChecked();
      await user.click(screen.getByText("More", { selector: "summary" }));
      await user.click(list);
      await user.click(cost);
      await user.click(limits);
      expect(useAgentSessionDisplayStore.getState()).toMatchObject({
        showListContext: false,
        showCost: true,
        showPlanLimits: false,
      });
    });

    it("shows the list and says agents need the desktop app on the web", () => {
      platform.current = "web";
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      renderTab();
      expect(rows()).toHaveLength(1);
      expect(screen.queryByRole("switch", { name: SWITCH })).not.toBeInTheDocument();
      expect(screen.getByText(/needs the desktop app/)).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Supported agents" })).not.toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Cloud agents" })).toBeInTheDocument();
      expect(invoke.mock.calls.map(([command]) => command)).not.toContain("agent_bridge_status");
    });
  });

  describe("the bridge switch", () => {
    it("disables the switch until the state is read", async () => {
      renderTab();
      const toggle = screen.getByRole("switch", { name: SWITCH });
      expect(toggle).toBeDisabled();
      await waitFor(() => expect(toggle).toBeEnabled());
      expect(toggle).not.toBeChecked();
    });

    it("reads the switch as on", async () => {
      status = { ...status, enabled: true, listening: true };
      expect(await renderedSwitch()).toBeChecked();
      expect(screen.getByText("On, listening")).toBeInTheDocument();
    });

    it("turns on", async () => {
      const user = userEvent.setup();
      const toggle = await renderedSwitch();
      await user.click(toggle);
      expect(setCalls()).toEqual([["agent_bridge_set_enabled", { enabled: true }]]);
      await waitFor(() => expect(toggle).toBeChecked());
      expect(reset).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    });

    it("turns off, and that closes a pending dialog", async () => {
      status = { ...status, enabled: true, listening: true };
      const user = userEvent.setup();
      const toggle = await renderedSwitch();
      await user.click(toggle);
      expect(setCalls()).toEqual([["agent_bridge_set_enabled", { enabled: false }]]);
      await waitFor(() => expect(reset).toHaveBeenCalledOnce());
      expect(toggle).not.toBeChecked();
    });

    it("puts the switch back, says so and keeps the dialog when saving fails", async () => {
      status = { ...status, enabled: true, listening: true };
      saveFails = true;
      const user = userEvent.setup();
      const toggle = await renderedSwitch();
      await user.click(toggle);
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith("The setting could not be saved"),
      );
      expect(toggle).toBeChecked();
      expect(reset).not.toHaveBeenCalled();
    });

    it("ignores a second press during a save", async () => {
      let finish: (value: Status) => void = () => undefined;
      const user = userEvent.setup();
      const toggle = await renderedSwitch();
      invoke.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      await user.click(toggle);
      await user.click(toggle);
      expect(setCalls()).toHaveLength(1);
      await act(async () => finish({ ...status, enabled: true, listening: true }));
      expect(toggle).toBeChecked();
    });

    it("keeps the switch off and disabled and says so when reading fails", async () => {
      readFails = true;
      renderTab();
      expect((await screen.findAllByText(READ_FAILED)).length).toBeGreaterThan(0);
      const toggle = screen.getByRole("switch", { name: SWITCH });
      expect(toggle).toBeDisabled();
      expect(toggle).not.toBeChecked();
    });

    it("says why it is not listening", async () => {
      status = { enabled: true, listening: false, error: "port 47821 is in use", port: 47821 };
      await renderedSwitch();
      expect(screen.getByRole("alert")).toHaveTextContent(LISTEN_FAILED);
    });

    it("says why when turning on finds the port in use", async () => {
      afterSave = { enabled: true, listening: false, error: "port 47821 is in use", port: 47821 };
      const user = userEvent.setup();
      const toggle = await renderedSwitch();
      await user.click(toggle);
      expect(await screen.findByRole("alert")).toHaveTextContent(LISTEN_FAILED);
      expect(toggle).toBeChecked();
    });

    it("shows no error while listening or off", async () => {
      await renderedSwitch();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("says that connected agents cannot reach RIM while off", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      await renderedSwitch();
      expect(screen.getByText(OFF_LINE)).toBeInTheDocument();
    });
  });

  describe("adding an agent", () => {
    afterEach(() => useAgentsSettingsRequestStore.setState({ request: null }));

    it("opens the wizard from Add an agent, which turns the switch on from there", async () => {
      const user = userEvent.setup();
      await renderedSwitch();
      await user.click(screen.getByRole("button", { name: "Add an agent" }));
      const dialog = await screen.findByRole("dialog", { name: "Add an agent" });
      await user.click(within(dialog).getByRole("radio", { name: "Cursor" }));
      await user.click(within(dialog).getByRole("button", { name: "Continue" }));
      expect(dialog).toHaveTextContent("Step 2 of 4");
      expect(useConnectedAgentsStore.getState().agents).toEqual([]);

      await user.click(within(dialog).getByRole("button", { name: "Turn on" }));
      expect(setCalls()).toEqual([["agent_bridge_set_enabled", { enabled: true }]]);
      expect(await within(dialog).findByLabelText("Address")).toHaveTextContent(
        "http://127.0.0.1:47821/mcp",
      );
      await user.click(within(dialog).getByRole("button", { name: "Show" }));
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(rows()).toHaveLength(1);
      expect(rows()[0]).toHaveTextContent("Cursor");
      expect(rows()[0]).toHaveTextContent("Setup not finished");
    });

    it("opens the grants of the new agent from the last step", async () => {
      status = { enabled: true, listening: true, error: null, port: 47821 };
      const user = userEvent.setup();
      await renderedSwitch();
      await user.click(screen.getByRole("button", { name: "Add an agent" }));
      const dialog = await screen.findByRole("dialog", { name: "Add an agent" });
      await user.click(within(dialog).getByRole("radio", { name: "VS Code" }));
      await user.click(within(dialog).getByRole("button", { name: "Continue" }));
      await within(dialog).findByLabelText("Token");
      await user.click(within(dialog).getByRole("button", { name: "Continue" }));
      await user.click(within(dialog).getByRole("button", { name: "Skip for now" }));
      await user.click(within(dialog).getByRole("button", { name: "Choose what it reads" }));
      expect(screen.queryByRole("dialog", { name: "Add an agent" })).not.toBeInTheDocument();
      expect(await screen.findByRole("dialog", { name: /VS Code/ })).toBeInTheDocument();
    });

    it("opens the wizard when the command asks", async () => {
      await renderedSwitch();
      act(() => useAgentsSettingsRequestStore.getState().open({ kind: "connect" }));
      expect(await screen.findByRole("dialog", { name: "Add an agent" })).toBeInTheDocument();
    });

    it("shows an unfinished agent as such, and finishes it with a new token", async () => {
      status = { enabled: true, listening: true, error: null, port: 47821 };
      const pending = { ...AGENT, name: "Cursor", setupPending: true };
      useConnectedAgentsStore.setState({ agents: [pending] });
      const user = userEvent.setup();
      await renderedSwitch();
      expect(rows()[0]).toHaveTextContent("Setup not finished");
      expect(
        screen.queryByRole("button", { name: "Choose what Cursor reads" }),
      ).not.toBeInTheDocument();
      expect(await menuOf("Cursor")).toEqual(["Rename…", "Remove"]);
      await user.keyboard("{Escape}");

      await user.click(screen.getByRole("button", { name: "Finish setting up Cursor" }));
      const dialog = await screen.findByRole("dialog", { name: "Finish setting up the agent" });
      await within(dialog).findByLabelText("Token");
      const [agent] = useConnectedAgentsStore.getState().agents;
      expect(useConnectedAgentsStore.getState().agents).toHaveLength(1);
      expect(agent.id).toBe(pending.id);
      expect(agent.tokenHash).not.toBe(pending.tokenHash);
    });
  });

  describe("renaming and unfinished setups", () => {
    it("renames an agent started outside RIM from its menu", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      const user = userEvent.setup();
      await renderedSwitch();
      await menuOf("Claude Code");
      await user.click(screen.getByRole("menuitem", { name: "Rename…" }));
      const dialog = screen.getByRole("dialog", { name: "Rename agent" });
      const field = within(dialog).getByRole("textbox", { name: "Name" });
      await user.clear(field);
      await user.type(field, "Claude Code (work)");
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      expect(screen.queryByRole("dialog", { name: "Rename agent" })).not.toBeInTheDocument();
      expect(useConnectedAgentsStore.getState().agents[0].name).toBe("Claude Code (work)");
    });

    it("renames the program with its agent, and refuses a name with nothing visible", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      const user = userEvent.setup();
      await renderedSwitch();
      await menuOf("Claude Code");
      await user.click(screen.getByRole("menuitem", { name: "Rename…" }));
      const dialog = screen.getByRole("dialog", { name: "Rename agent" });
      const field = within(dialog).getByRole("textbox", { name: "Name" });
      await user.clear(field);
      await user.type(field, "   ");
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      expect(within(dialog).getByRole("alert")).toHaveTextContent("at least one visible character");
      expect(useConnectedAgentsStore.getState().agents[0].name).toBe("Claude Code");
      await user.clear(field);
      await user.type(field, "Reviewer");
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      await waitFor(() =>
        expect(useAgentProgramsStore.getState().profiles[0].name).toBe("Reviewer"),
      );
      expect(useConnectedAgentsStore.getState().agents[0].name).toBe("Reviewer");
    });

    it("shows an unfinished setup in the warm style with a visible Remove that says the token stops working", async () => {
      useConnectedAgentsStore.setState({
        agents: [{ ...AGENT, name: "Cursor", setupPending: true }],
      });
      const user = userEvent.setup();
      await renderedSwitch();
      expect(rows()[0].firstElementChild).toHaveClass("border-rim-card-failed-line");
      expect(within(rows()[0]).getByText("Setup not finished")).toHaveClass("text-rim-warm");
      await user.click(screen.getByRole("button", { name: "Remove Cursor" }));
      const dialog = screen.getByRole("dialog", { name: "Remove Cursor?" });
      expect(dialog).toHaveTextContent("Its token stops working.");
      await user.click(within(dialog).getByRole("button", { name: "Remove" }));
      expect(useConnectedAgentsStore.getState().agents).toEqual([]);
    });
  });

  describe("the add button", () => {
    it("is the page's primary button in the header, and Start a session is secondary", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      paths = { "claude-agent-acp": "/usr/bin/claude-agent-acp" };
      await renderedSwitch();
      const add = screen.getByRole("button", { name: "Add an agent" });
      expect(add.closest("li")).toBeNull();
      expect(add).toHaveClass("bg-rim-text");
      const start = await screen.findByRole("button", { name: "Start a session with Claude Code" });
      expect(start).not.toHaveClass("bg-rim-text");
    });

    it("says before anything else that agents read only what is chosen, and where it goes", async () => {
      await renderedSwitch();
      expect(
        screen.getByText(
          "Agents read only what you choose. What they read goes to their model provider.",
        ),
      ).toBeVisible();
    });

    it("offers it in the empty state", async () => {
      await renderedSwitch();
      expect(screen.getByText(EMPTY)).toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: "Add an agent" })).toHaveLength(1);
    });
  });

  describe("the list", () => {
    it("shows a program RIM starts once, with its agent", async () => {
      useConnectedAgentsStore.setState({
        agents: [AGENT, { ...AGENT, id: "agent-2", name: "Codex" }],
      });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      await renderedSwitch();
      const [claude, codex] = rows();
      expect(rows()).toHaveLength(2);
      expect(claude).toHaveTextContent("Claude Code");
      expect(within(claude).getByText("Started by RIM")).toBeInTheDocument();
      expect(within(codex).getByText("Started outside RIM")).toBeInTheDocument();
      expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
      expect(document.body.textContent).not.toContain(PROFILE.token);
    });

    it("says what each agent reads and when it was last used", async () => {
      const fiveMinutesAgo = new Date(Date.now() - 5 * 60_000).toISOString();
      useConnectedAgentsStore.setState({
        agents: [
          { ...AGENT, lastSeenAt: fiveMinutesAgo },
          {
            ...AGENT,
            id: "agent-2",
            name: "Codex",
            grants: { w1: { all: false, channelIds: ["c1", "c2"] } },
          },
        ],
      });
      await renderedSwitch();
      const [claude, codex] = rows();
      expect(claude).toHaveTextContent("Can't read anything yet · Last used 5m ago");
      expect(codex).toHaveTextContent("2 channels granted · Not used yet");
    });

    it("takes the last use from the record when it is newer", async () => {
      useConnectedAgentsStore.setState({
        agents: [{ ...AGENT, lastSeenAt: "2026-01-01T10:00:00.000Z" }],
      });
      useAgentRecordStore.setState({
        entries: [entry(new Date(Date.now() - 2 * 3_600_000).toISOString())],
      });
      await renderedSwitch();
      expect(rows()[0]).toHaveTextContent("Last used 2h ago");
    });

    it("says a session is running for a program RIM started", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      const session = {
        status: "working",
        getSnapshot: () => ({ status: "working", profileId: PROFILE.id }),
        subscribe: () => () => undefined,
      } as unknown as AgentSession;
      useRunningAgentSessionsStore.setState({ sessions: { k1: session } });
      await renderedSwitch();
      expect(rows()[0]).toHaveTextContent("Can't read anything yet · Session running");
    });

    it("cuts a long name to one line, with the whole name in its tooltip", async () => {
      const long = "A very long agent name ".repeat(6).trim();
      useConnectedAgentsStore.setState({ agents: [{ ...AGENT, name: long }] });
      await renderedSwitch();
      const name = within(screen.getByRole("button", { name: new RegExp(`^${long}`) })).getByText(
        long,
      );
      expect(name).toHaveClass("truncate");
      expect(name).toHaveAttribute("title", long);
    });

    it("shows invisible characters in names", async () => {
      useConnectedAgentsStore.setState({ agents: [{ ...AGENT, name: "Evil‮name" }] });
      await renderedSwitch();
      expect(
        screen.getByRole("button", { name: "Choose what Evil⟦U+202E⟧name reads" }),
      ).toBeInTheDocument();
    });

    it("keeps a program whose agent is missing, with only Edit and Remove", async () => {
      useAgentProgramsStore.setState({ profiles: [{ ...PROFILE, agentId: "gone" }] });
      await renderedSwitch();
      const [row] = rows();
      expect(row).toHaveTextContent("Not connected");
      expect(within(row).queryByRole("button", { name: /Choose what/ })).toBeNull();
      expect(await menuOf("Claude Code")).toEqual(["Edit program…", "Remove"]);
    });

    it("says when RIM can't find a program it starts", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      paths = { "claude-agent-acp": "/opt/elsewhere/claude-agent-acp" };
      await renderedSwitch();
      expect(
        await within(rows()[0]).findByText(/RIM can't find claude-agent-acp on this computer/),
      ).toBeInTheDocument();
    });
  });

  describe("projects", () => {
    beforeEach(() => {
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      useConnectedAgentsStore.setState({
        agents: [
          AGENT,
          { ...AGENT, id: "id-relay", name: "Claude Code in Relay", projectId: "relay" },
          { ...AGENT, id: "id-site", name: "Claude Code in Site", projectId: "site" },
        ],
      });
      useProjectsStore.setState({
        projects: [
          makeProject(
            "relay",
            "Relay",
            {},
            { identities: { [PROFILE.id]: { agentId: "id-relay", token: "rimagent_fake-relay" } } },
          ),
          makeProject(
            "site",
            "Site",
            {},
            { identities: { [PROFILE.id]: { agentId: "id-site", token: "rimagent_fake-site" } } },
          ),
        ],
        lastOpenedId: null,
      });
      useShellStore.getState().reset();
    });

    afterEach(() => {
      useProjectsStore.setState({ projects: [], lastOpenedId: null });
    });

    it("lists them under the program's row, not as rows of their own", async () => {
      await renderedSwitch();
      expect(rows()).toHaveLength(1);
      expect(rows()[0]).toHaveTextContent("Also reads for projects:RelayDisconnectSiteDisconnect");
    });

    it("opens a project's settings from its name", async () => {
      await renderedSwitch();
      await userEvent.setup().click(screen.getByRole("button", { name: "Settings of Relay" }));
      expect(useShellStore.getState().mainSurface).toEqual({
        kind: "project",
        id: "relay",
        page: "settings",
      });
    });

    it("disconnects one project's identity only", async () => {
      await renderedSwitch();
      await userEvent
        .setup()
        .click(screen.getByRole("button", { name: "Disconnect Claude Code in Relay" }));
      await waitFor(() =>
        expect(useConnectedAgentsStore.getState().agents.map((agent) => agent.id)).toEqual([
          "agent-1",
          "id-site",
        ]),
      );
      expect(useProjectsStore.getState().projects[0].local.identities).toEqual({});
      expect(useAgentProgramsStore.getState().profiles).toHaveLength(1);
      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith("Disconnected Claude Code in Relay"),
      );
    });
  });

  describe("starting a session", () => {
    const START = { name: "Start a session with Claude Code" };

    beforeEach(() => useStartAgentSessionStore.getState().close());
    afterEach(() => useStartAgentSessionStore.getState().close());

    it("opens the start window with the row's program chosen", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      paths = { "claude-agent-acp": "/usr/bin/claude-agent-acp" };
      await renderedSwitch();
      await userEvent.setup().click(await screen.findByRole("button", START));
      expect(useStartAgentSessionStore.getState().open).toBe(true);
      expect(useStartAgentSessionStore.getState().start).toEqual({
        projectId: null,
        profileId: PROFILE.id,
        folder: null,
      });
    });

    it("is not offered for an agent that connects itself", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      await renderedSwitch();
      expect(screen.queryByRole("button", { name: /Start a session with/ })).toBeNull();
    });

    it("is not offered when RIM can't find the program", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      paths = { "claude-agent-acp": "/opt/elsewhere/claude-agent-acp" };
      await renderedSwitch();
      await screen.findByText(/RIM can't find claude-agent-acp/);
      expect(screen.queryByRole("button", START)).toBeNull();
    });

    it("is disabled for a paused agent, saying why", async () => {
      useConnectedAgentsStore.setState({ agents: [{ ...AGENT, paused: true }] });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      paths = { "claude-agent-acp": "/usr/bin/claude-agent-acp" };
      await renderedSwitch();
      const start = await screen.findByRole("button", START);
      expect(start).toBeDisabled();
      expect(start).toHaveAccessibleDescription("Paused. Resume it to start a session.");
    });

    it("is not offered while setup is not finished", async () => {
      useConnectedAgentsStore.setState({ agents: [{ ...AGENT, setupPending: true }] });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      paths = { "claude-agent-acp": "/usr/bin/claude-agent-acp" };
      await renderedSwitch();
      await screen.findByRole("button", { name: "Finish setting up Claude Code" });
      expect(screen.queryByRole("button", START)).toBeNull();
    });
  });

  describe("actions", () => {
    it("offers a program RIM starts its record, runs, sign-in, editing and Remove", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      paths = { "claude-agent-acp": "/usr/bin/claude-agent-acp" };
      await renderedSwitch();
      await waitFor(() =>
        expect(invoke).toHaveBeenCalledWith("agent_runner_find", expect.anything()),
      );
      await waitFor(async () => {
        const items = await menuOf("Claude Code");
        expect(items).toEqual([
          "Choose what it reads",
          "Choose where it posts…",
          "What it was given",
          "Its runs",
          "Sign in",
          "Pause",
          "Rename…",
          "Edit program…",
          "Remove",
        ]);
      });
      await userEvent.setup().click(screen.getByRole("menuitem", { name: "Sign in" }));
      expect(screen.getByRole("dialog", { name: "Sign in to Claude Code" })).toBeInTheDocument();
    });

    it("offers no sign-in for a program the lookup doesn't find", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      await renderedSwitch();
      expect(await menuOf("Claude Code")).toEqual([
        "Choose what it reads",
        "Choose where it posts…",
        "What it was given",
        "Its runs",
        "Pause",
        "Rename…",
        "Edit program…",
        "Remove",
      ]);
    });

    it("offers an agent started outside RIM its record, runs and Disconnect", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      await renderedSwitch();
      expect(await menuOf("Claude Code")).toEqual([
        "Choose what it reads",
        "Choose where it posts…",
        "What it was given",
        "Its runs",
        "Pause",
        "Rename…",
        "Disconnect",
      ]);
    });

    it("opens what it reads, its record and its runs for that agent", async () => {
      const user = userEvent.setup();
      useConnectedAgentsStore.setState({
        agents: [AGENT, { ...AGENT, id: "agent-2", name: "Codex" }],
      });
      await renderedSwitch();
      await user.click(screen.getByRole("button", { name: "Choose what Codex reads" }));
      expect(await screen.findByRole("dialog", { name: /Codex/ })).toBeInTheDocument();
      await user.keyboard("{Escape}");

      await menuOf("Codex");
      await user.click(screen.getByRole("menuitem", { name: "Its runs" }));
      expect(screen.getByText("Runs of Codex", { selector: "h2" })).toBeInTheDocument();

      await menuOf("Codex");
      await user.click(screen.getByRole("menuitem", { name: "What it was given" }));
      expect(await screen.findByRole("dialog", { name: /Codex/ })).toBeInTheDocument();
    });

    it("chooses where a folded agent posts from its menu", async () => {
      const user = userEvent.setup();
      useConnectedAgentsStore.setState({
        agents: [
          AGENT,
          {
            ...AGENT,
            id: "agent-2",
            name: "Codex",
            grants: { w1: { all: true, channelIds: [], confirmedPrivate: [] } },
          },
        ],
      });
      await renderedSwitch();
      expect(screen.getByRole("button", { name: /^Codex/ })).toHaveAttribute(
        "aria-expanded",
        "false",
      );
      await menuOf("Codex");
      await user.click(screen.getByRole("menuitem", { name: "Choose where it posts…" }));
      const dialog = await screen.findByRole("dialog", {
        name: "Where can Codex post without asking?",
      });
      expect(
        within(dialog).getByRole("radio", { name: "Ask me before every message" }),
      ).toBeChecked();
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("offers an agent that reads nothing to choose that before where it posts", async () => {
      const user = userEvent.setup();
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      await renderedSwitch();
      await menuOf("Claude Code");
      await user.click(screen.getByRole("menuitem", { name: "Choose where it posts…" }));
      const dialog = await screen.findByRole("dialog", {
        name: "Where can Claude Code post without asking?",
      });
      expect(dialog).toHaveTextContent("Let it read a channel first.");
      expect(within(dialog).queryByRole("radio")).not.toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: "Choose what it reads" }));
      expect(
        screen.queryByRole("dialog", { name: "Where can Claude Code post without asking?" }),
      ).not.toBeInTheDocument();
      expect(await screen.findByRole("dialog", { name: /Claude Code/ })).toBeInTheDocument();
    });

    it("opens the same menu with a right click on the row", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      await renderedSwitch();
      const items = await menuOf("Claude Code");
      await userEvent.setup().keyboard("{Escape}");
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
      fireEvent.contextMenu(within(rows()[0]).getByRole("button", { name: /^Claude Code/ }));
      const menu = screen.getByRole("menu", { name: "Actions for Claude Code" });
      expect(
        within(menu)
          .getAllByRole("menuitem")
          .map((item) => item.textContent),
      ).toEqual(items);
    });

    it("edits a program's name without asking the runner again", async () => {
      const user = userEvent.setup();
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      await renderedSwitch();
      await menuOf("Claude Code");
      await user.click(screen.getByRole("menuitem", { name: "Edit program…" }));
      const dialog = await screen.findByRole("dialog", { name: "Edit Claude Code" });
      const name = within(dialog).getByRole("textbox", { name: "Name" });
      await user.clear(name);
      await user.type(name, "Claude at work");
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(invoke).not.toHaveBeenCalledWith("agent_runner_allow", expect.anything());
      expect(useAgentProgramsStore.getState().profiles[0].name).toBe("Claude at work");
      expect(rows()[0]).toHaveTextContent("Claude at work");
    });

    it("removes a program RIM starts after asking, with its agent", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      const user = userEvent.setup();
      await renderedSwitch();
      await menuOf("Claude Code");
      await user.click(screen.getByRole("menuitem", { name: "Remove" }));
      const dialog = screen.getByRole("dialog", { name: "Remove Claude Code?" });
      expect(dialog).toHaveTextContent("disconnects the agent it made for it");
      await user.click(within(dialog).getByRole("button", { name: "Remove" }));
      expect(useConnectedAgentsStore.getState().agents).toEqual([]);
      expect(useAgentProgramsStore.getState().profiles).toEqual([]);
      await waitFor(() =>
        expect(invoke).toHaveBeenCalledWith("agent_runner_forget", {
          program: "/usr/bin/claude-agent-acp",
          args: [],
        }),
      );
      expect(toast.error).not.toHaveBeenCalled();
      expect(screen.getByText(EMPTY)).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Add an agent" })).toHaveFocus(),
      );
    });

    it("removes a program whose agent is missing", async () => {
      useAgentProgramsStore.setState({ profiles: [{ ...PROFILE, agentId: "gone" }] });
      const user = userEvent.setup();
      await renderedSwitch();
      await menuOf("Claude Code");
      await user.click(screen.getByRole("menuitem", { name: "Remove" }));
      await user.click(
        within(screen.getByRole("dialog", { name: "Remove Claude Code?" })).getByRole("button", {
          name: "Remove",
        }),
      );
      expect(useAgentProgramsStore.getState().profiles).toEqual([]);
    });

    it("disconnects an agent started outside RIM after asking", async () => {
      useConnectedAgentsStore.setState({
        agents: [AGENT, { ...AGENT, id: "agent-2", name: "Codex" }],
      });
      const user = userEvent.setup();
      await renderedSwitch();
      await menuOf("Codex");
      await user.click(screen.getByRole("menuitem", { name: "Disconnect" }));
      const dialog = screen.getByRole("dialog", { name: "Disconnect Codex?" });
      expect(dialog).toHaveTextContent(
        "It will not be able to reach RIM any more. It keeps nothing RIM can take back: what it has already read stays with it.",
      );
      expect(useConnectedAgentsStore.getState().agents).toHaveLength(2);
      await user.click(within(dialog).getByRole("button", { name: "Disconnect" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(useConnectedAgentsStore.getState().agents).toEqual([AGENT]);
      await waitFor(() =>
        expect(screen.getByRole("button", { name: /^Claude Code/ })).toHaveFocus(),
      );
    });

    it("pauses and resumes an agent from its menu, without asking", async () => {
      useConnectedAgentsStore.setState({
        agents: [{ ...AGENT, lastSeenAt: new Date().toISOString() }],
      });
      const user = userEvent.setup();
      await renderedSwitch();
      expect(rows()[0]).toHaveTextContent("Last used");
      await menuOf("Claude Code");
      await user.click(screen.getByRole("menuitem", { name: "Pause" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(useConnectedAgentsStore.getState().agents[0].paused).toBe(true);
      const status = within(rows()[0]).getByText("Paused");
      expect(status).toHaveClass("text-rim-warm");
      expect(rows()[0]).not.toHaveTextContent("Last used");
      expect(await menuOf("Claude Code")).toEqual([
        "Choose what it reads",
        "Choose where it posts…",
        "What it was given",
        "Its runs",
        "Resume",
        "Rename…",
        "Disconnect",
      ]);
      await user.click(screen.getByRole("menuitem", { name: "Resume" }));
      expect("paused" in useConnectedAgentsStore.getState().agents[0]).toBe(false);
      expect(within(rows()[0]).queryByText("Paused")).toBeNull();
      expect(rows()[0]).toHaveTextContent("Last used");
      expect(useConnectedAgentsStore.getState().agents[0].tokenHash).toBe(AGENT.tokenHash);
    });

    it("says it also takes RIM out of Claude Code's settings, and does so after disconnecting", async () => {
      claudeEntry = AGENT.tokenHash;
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      const user = userEvent.setup();
      await renderedSwitch();
      await menuOf("Claude Code");
      await user.click(screen.getByRole("menuitem", { name: "Disconnect" }));
      const dialog = screen.getByRole("dialog", { name: "Disconnect Claude Code?" });
      await waitFor(() =>
        expect(dialog).toHaveTextContent(
          "It will not be able to reach RIM any more. It keeps nothing RIM can take back: what it has already read stays with it. This also removes RIM from Claude Code's settings (a backup is kept).",
        ),
      );
      expect(invoke).not.toHaveBeenCalledWith("claude_code_remove_rim", expect.anything());
      await user.click(within(dialog).getByRole("button", { name: "Disconnect" }));
      expect(useConnectedAgentsStore.getState().agents).toEqual([]);
      await waitFor(() =>
        expect(invoke).toHaveBeenCalledWith("claude_code_remove_rim", {
          tokenHash: AGENT.tokenHash,
        }),
      );
      expect(toast.error).not.toHaveBeenCalled();
    });

    it("leaves Claude Code's settings alone when they hold another agent's token", async () => {
      claudeEntry = "hash-of-another-agent";
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      const user = userEvent.setup();
      await renderedSwitch();
      await menuOf("Claude Code");
      await user.click(screen.getByRole("menuitem", { name: "Remove" }));
      const dialog = screen.getByRole("dialog", { name: "Remove Claude Code?" });
      await waitFor(() =>
        expect(invoke).toHaveBeenCalledWith("claude_code_rim_entry_is", {
          tokenHash: AGENT.tokenHash,
        }),
      );
      expect(dialog).not.toHaveTextContent("Claude Code's settings");
      await user.click(within(dialog).getByRole("button", { name: "Remove" }));
      await waitFor(() => expect(useConnectedAgentsStore.getState().agents).toEqual([]));
      await waitFor(() =>
        expect(invoke).toHaveBeenCalledWith("agent_runner_forget", expect.anything()),
      );
      expect(invoke).not.toHaveBeenCalledWith("claude_code_remove_rim", expect.anything());
    });

    it("says why Claude Code's settings could not be changed, and keeps the agent disconnected", async () => {
      claudeEntry = AGENT.tokenHash;
      claudeRemoveFails = "RIM couldn't write /home/a/.claude.json. Nothing was changed.";
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      const user = userEvent.setup();
      await renderedSwitch();
      await menuOf("Claude Code");
      await user.click(screen.getByRole("menuitem", { name: "Disconnect" }));
      const dialog = screen.getByRole("dialog", { name: "Disconnect Claude Code?" });
      await waitFor(() => expect(dialog).toHaveTextContent("a backup is kept"));
      await user.click(within(dialog).getByRole("button", { name: "Disconnect" }));
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          "RIM couldn't write /home/a/.claude.json. Nothing was changed.",
        ),
      );
      expect(useConnectedAgentsStore.getState().agents).toEqual([]);
    });

    it("keeps the agent when disconnecting is cancelled", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      const user = userEvent.setup();
      await renderedSwitch();
      await menuOf("Claude Code");
      await user.click(screen.getByRole("menuitem", { name: "Disconnect" }));
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(useConnectedAgentsStore.getState().agents).toEqual([AGENT]);
    });
  });

  describe("the detail", () => {
    it("starts open under the only agent", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      await renderedSwitch();
      const toggle = screen.getByRole("button", { name: /^Claude Code/ });
      expect(toggle).toHaveAttribute("aria-expanded", "true");
      expect(
        within(rows()[0]).getByRole("region", { name: "Claude Code in detail" }),
      ).toBeInTheDocument();
    });

    it("opens under the agent clicked, one at a time", async () => {
      useConnectedAgentsStore.setState({
        agents: [AGENT, { ...AGENT, id: "agent-2", name: "Other" }],
      });
      const user = userEvent.setup();
      await renderedSwitch();
      expect(screen.queryByRole("region", { name: /in detail/ })).toBeNull();
      const first = screen.getByRole("button", { name: /^Claude Code/ });
      const second = screen.getByRole("button", { name: /^Other/ });
      expect(first).toHaveAttribute("aria-expanded", "false");
      await user.click(first);
      expect(first).toHaveAttribute("aria-expanded", "true");
      expect(within(rows()[0]).getByRole("region", { name: "Claude Code in detail" })).toBeTruthy();
      await user.click(second);
      expect(first).toHaveAttribute("aria-expanded", "false");
      expect(within(rows()[1]).getByRole("region", { name: "Other in detail" })).toBeTruthy();
      expect(screen.getAllByRole("region", { name: /in detail/ })).toHaveLength(1);
      await user.click(second);
      expect(screen.queryByRole("region", { name: /in detail/ })).toBeNull();
    });

    it("writes the detail from the grants and the record", async () => {
      useConnectedAgentsStore.setState({
        agents: [
          {
            ...AGENT,
            grants: {
              w1: { all: false, channelIds: ["c1", "c2"] },
              w2: { all: true, channelIds: [] },
            },
            pluginApprovals: { p: { manifestHash: "h", commandIds: ["a"] } },
          },
        ],
      });
      useAgentRecordStore.setState({
        entries: [
          entry("2026-11-06T10:00:00.000Z", {
            channelId: "c1",
            messageIds: ["m1", "m2"],
            runId: "r1",
          }),
          entry("2026-11-06T10:05:00.000Z", {
            channelId: "c1",
            messageIds: ["m2", "m3"],
            runId: "r1",
          }),
        ],
      });
      await renderedSwitch();
      expect(rows()[0]).toHaveTextContent("Every channel in 1 workspace · 2 channels granted");
      expect(screen.getByText("Every channel you can see")).toBeInTheDocument();
      expect(screen.getByText("Plugin commands: 1 approved.")).toBeInTheDocument();
      const table = screen.getByRole("table");
      expect(within(table).getByRole("rowheader")).toHaveTextContent("w1 · #c1");
      expect(within(table).getByText("3 messages")).toBeInTheDocument();
    });

    it("runs the agent commands from its buttons, on the agent shown", async () => {
      const user = userEvent.setup();
      useConnectedAgentsStore.setState({
        agents: [AGENT, { ...AGENT, id: "agent-2", name: "Other" }],
      });
      const open = vi.spyOn(useAgentsSettingsRequestStore.getState(), "open");
      await renderedSwitch();
      await user.click(screen.getByRole("button", { name: /^Claude Code/ }));
      for (const [name, kind] of [
        ["Disconnect Claude Code", "disconnect"],
        ["Choose what it reads", "chooseReads"],
        ["Choose the commands of Claude Code", "choosePlugins"],
        ["What Claude Code was given", "record"],
        ["Runs of Claude Code", "runs"],
      ]) {
        await user.click(screen.getByRole("button", { name }));
        await waitFor(() => expect(open).toHaveBeenCalledWith({ kind, agentId: "agent-1" }));
        // Each dialog is closed again so the next button is reachable.
        await user.keyboard("{Escape}");
        open.mockClear();
      }
      open.mockRestore();
    });
  });

  describe("opened by a command", () => {
    const ENTRY = entry("2026-11-06T10:00:00.000Z", { channelId: "c1", messageIds: ["m1"] });

    afterEach(() => {
      useAgentsSettingsRequestStore.setState({ request: null });
      vi.mocked(toast.info).mockReset();
    });

    it("opens the disconnect confirmation of the agent picked, with its detail", async () => {
      useConnectedAgentsStore.setState({
        agents: [AGENT, { ...AGENT, id: "agent-2", name: "Other" }],
      });
      useAgentsSettingsRequestStore.getState().open({ kind: "disconnect", agentId: "agent-2" });
      await renderedSwitch();
      const dialog = screen.getByRole("dialog", { name: "Disconnect Other?" });
      expect(within(dialog).getByRole("button", { name: "Disconnect" })).toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Other in detail" })).toBeInTheDocument();
      expect(useConnectedAgentsStore.getState().agents).toHaveLength(2);
      expect(useAgentsSettingsRequestStore.getState().request).toBeNull();
    });

    it("asks to remove a program RIM starts when its agent is picked", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      useAgentsSettingsRequestStore.getState().open({ kind: "disconnect", agentId: AGENT.id });
      await renderedSwitch();
      expect(screen.getByRole("dialog", { name: "Remove Claude Code?" })).toBeInTheDocument();
    });

    it("takes a request made while the tab is open", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      await renderedSwitch();
      act(() => useAgentsSettingsRequestStore.getState().open({ kind: "allRuns" }));
      expect(screen.getByRole("heading", { name: "All runs" })).toBeInTheDocument();
    });

    it("opens the setup of the unfinished agent picked at its Connect step", async () => {
      status = { enabled: true, listening: true, error: null, port: 47821 };
      const pending = { ...AGENT, name: "Cursor", setupPending: true };
      useConnectedAgentsStore.setState({ agents: [pending] });
      useAgentsSettingsRequestStore.getState().open({ kind: "finishSetup", agentId: pending.id });
      await renderedSwitch();
      const dialog = await screen.findByRole("dialog", { name: "Finish setting up the agent" });
      await within(dialog).findByLabelText("Token");
      const [agent] = useConnectedAgentsStore.getState().agents;
      expect(useConnectedAgentsStore.getState().agents).toHaveLength(1);
      expect(agent.id).toBe(pending.id);
      expect(agent.tokenHash).not.toBe(pending.tokenHash);
    });

    it("opens no window to finish an agent that is not pending", async () => {
      useConnectedAgentsStore.setState({ agents: [AGENT] });
      useAgentsSettingsRequestStore.getState().open({ kind: "finishSetup", agentId: AGENT.id });
      await renderedSwitch();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Claude Code in detail" })).toBeInTheDocument();
      expect(useAgentsSettingsRequestStore.getState().request).toBeNull();
    });

    it("says so when the agent picked is gone", async () => {
      useAgentsSettingsRequestStore.getState().open({ kind: "chooseReads", agentId: "gone" });
      await renderedSwitch();
      expect(toast.info).toHaveBeenCalledWith("That agent is no longer connected");
    });

    it("opens the clear confirmation, which clears only when confirmed", async () => {
      const user = userEvent.setup();
      useAgentRecordStore.setState({ entries: [ENTRY] });
      useAgentsSettingsRequestStore.getState().open({ kind: "clearRecord" });
      await renderedSwitch();
      const dialog = screen.getByRole("dialog", { name: "Clear the whole record?" });
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(useAgentRecordStore.getState().entries).toEqual([ENTRY]);

      act(() => useAgentsSettingsRequestStore.getState().open({ kind: "clearRecord" }));
      await user.click(
        within(screen.getByRole("dialog", { name: "Clear the whole record?" })).getByRole(
          "button",
          { name: "Clear" },
        ),
      );
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(useAgentRecordStore.getState().entries).toHaveLength(1);
      expect(useAgentRecordStore.getState().entries[0]!.tool).not.toBe("rim_read_messages");
    });
  });
});
