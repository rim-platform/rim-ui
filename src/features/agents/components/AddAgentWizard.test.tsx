import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchChannels: vi.fn(),
  fetchMyServers: vi.fn(),
  claudeCodeProbe: vi.fn(),
  claudeCodeAddRim: vi.fn(),
}));
vi.mock("../acp/agentRunner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../acp/agentRunner")>()),
  claudeCodeProbe: mocks.claudeCodeProbe,
  claudeCodeAddRim: mocks.claudeCodeAddRim,
}));
vi.mock("../../conversations/api/useChannels", () => ({
  BROWSE_FILTER: { joinedOnly: false, includeArchived: false },
  fetchChannels: mocks.fetchChannels,
}));
vi.mock("../../workspaces/api/useMyServers", () => ({
  useMyServers: () => mocks.fetchMyServers(),
}));
vi.mock("../../plugins/api/usePluginList", () => ({
  useInstalledPlugins: () => ({ data: undefined }),
}));
vi.mock("../../../shared/toast", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));
vi.mock("./AgentSignInDialog", () => ({
  AgentSignInDialog: ({ profile }: { profile: { name: string } }) => (
    <div role="dialog" aria-label={`Sign in to ${profile.name}`} />
  ),
}));

import type { AcpPreset } from "../acp/acpPresets";
import type { ClaudeCodeProbe } from "../acp/agentRunner";
import type { CatalogInstalledAgent, InstallerCatalog } from "../acp/agentInstaller";
import type { AgentBridgeStatus } from "../api/agentBridge";
import { sha256Base64Url } from "../runtime/agentCrypto";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { useAgentProgramsStore, type AgentProgramProfile } from "../state/useAgentProgramsStore";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";
import { useStartAgentSessionStore } from "../state/useStartAgentSessionStore";
import { AddAgentWizard } from "./AddAgentWizard";
import type { AgentInstallerState } from "./useAgentInstaller";

const ON: AgentBridgeStatus = { enabled: true, listening: true, error: null, port: 47999 };
const OFF: AgentBridgeStatus = { ...ON, enabled: false, listening: false };
const NO_MORE = { hasNext: false, hasPrev: false };
const TOKEN_SHAPE = /^rimagent_[A-Za-z0-9_-]{43}$/;

const INSTALLED: CatalogInstalledAgent = {
  presetId: "claude-code",
  version: "1.0.0",
  program: "/rim/agents/claude-agent-acp",
  args: [],
  installedAt: 0,
  runsOnNode: false,
  diskBytes: null,
};

const PROFILE: AgentProgramProfile = {
  id: "profile-1",
  name: "Claude Code",
  program: INSTALLED.program,
  resolvedProgram: INSTALLED.program,
  args: [],
  defaultFolder: null,
  presetId: "claude-code",
  agentId: "agent-rim",
  token: "rimagent_profile",
  addedAt: "2026-12-12T10:00:00.000Z",
};

const RIM_AGENT: ConnectedAgent = {
  id: "agent-rim",
  name: "Claude Code",
  tokenHash: "hash-rim",
  pairedAt: PROFILE.addedAt,
  grants: {},
  pluginApprovals: {},
  commandApprovals: [],
  projectId: null,
};

function catalog(installed: CatalogInstalledAgent | null): InstallerCatalog {
  return {
    agents: [
      {
        presetId: "claude-code",
        name: "Claude Code",
        available: { version: "1.0.0", license: "proprietary", source: "npm", size: null },
        installed,
        problem: null,
      },
    ],
    node: null,
    nodeDownload: null,
    totalBytes: 0,
  };
}

/** What the next install does: succeed, or fail with a sentence. */
let installFails: string | null;
const installs = vi.fn<(presetId: string) => void>();
const onClose = vi.fn();
const onTurnOn = vi.fn();
const onChooseReads = vi.fn<(agentId: string) => void>();

/** The wizard with an installer that installs Claude Code at once. */
function Harness({
  status,
  finishing,
  web = false,
}: {
  status: AgentBridgeStatus | null;
  finishing?: ConnectedAgent;
  web?: boolean;
}) {
  const [installed, setInstalled] = useState<CatalogInstalledAgent | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const installer: AgentInstallerState = {
    catalog: catalog(installed),
    catalogError: null,
    busy: null,
    progress: null,
    errors,
    justInstalled: null,
    install: async (preset: AcpPreset) => {
      installs(preset.id);
      if (installFails !== null) {
        setErrors({ [preset.id]: installFails });
        return;
      }
      useConnectedAgentsStore.getState().add(RIM_AGENT);
      useAgentProgramsStore.getState().add(PROFILE);
      setInstalled(INSTALLED);
      setErrors({});
    },
    remove: () => Promise.resolve(),
    dismissJustInstalled: () => undefined,
  };
  return (
    <AddAgentWizard
      status={status}
      onTurnOn={onTurnOn}
      facts={web ? null : { installer, found: new Map() }}
      finishing={finishing}
      onClose={onClose}
      onChooseReads={onChooseReads}
    />
  );
}

function open(status: AgentBridgeStatus | null = ON, finishing?: ConnectedAgent, web = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <Harness status={status} finishing={finishing} web={web} />
    </QueryClientProvider>,
  );
  const rerender = (next: AgentBridgeStatus | null) =>
    view.rerender(
      <QueryClientProvider client={client}>
        <Harness status={next} finishing={finishing} />
      </QueryClientProvider>,
    );
  return { ...view, rerender };
}

function dialog() {
  return screen.getByRole("dialog", { name: /Add an agent|Finish setting up the agent/ });
}

function agents() {
  return useConnectedAgentsStore.getState().agents;
}

type User = ReturnType<typeof userEvent.setup>;

const CONFIG = "/home/someone/.claude.json";
const BACKUP = `${CONFIG}.rim-backup`;

/** What the Claude Code probe answers: the command line and its settings, no rim server. */
function probeResult(overrides: Partial<ClaudeCodeProbe> = {}): ClaudeCodeProbe {
  return {
    cliFound: true,
    configPath: CONFIG,
    configExists: true,
    rimEntry: null,
    readable: true,
    ...overrides,
  };
}

/** The list of the window's steps. */
function stepList() {
  return within(dialog()).getByRole("list", { name: "Steps" });
}

/** The step the list marks as the current one. */
function currentStep() {
  const current = within(stepList())
    .getAllByRole("listitem")
    .filter((item) => item.getAttribute("aria-current") === "step");
  expect(current).toHaveLength(1);
  return current[0];
}

/** The "Do it by hand" section of the Connect step. */
function byHand(): HTMLDetailsElement {
  const details = within(dialog()).getByText("Do it by hand").closest("details");
  if (!details) throw new Error("no Do it by hand section");
  return details;
}

/** Opens the Connect step for Claude Code run by the person. */
async function selfClaudeCode(user: User) {
  await pickTool(user, "Claude Code");
  await user.click(within(dialog()).getByRole("radio", { name: /I run it myself/ }));
  await next(user);
  await within(dialog()).findByLabelText("Token");
}

async function next(user: User) {
  await user.click(within(dialog()).getByRole("button", { name: "Continue" }));
}

async function pickTool(user: User, name: string) {
  await user.click(within(dialog()).getByRole("radio", { name: new RegExp(`^${name}`) }));
  await next(user);
}

/** The plain token the Connect step shows. */
async function shownToken(user: User): Promise<string> {
  await within(dialog()).findByLabelText("Token");
  await user.click(within(dialog()).getByRole("button", { name: "Show" }));
  return within(dialog()).getByLabelText("Token").textContent ?? "";
}

beforeEach(() => {
  installFails = null;
  mocks.claudeCodeProbe.mockResolvedValue(probeResult());
  useRelayStore.setState({ info: null, spaces: {} });
  mocks.fetchMyServers.mockReturnValue({
    data: [{ id: "w1", name: "Acme" }],
    isPending: false,
    isError: false,
    isSuccess: true,
  });
  mocks.fetchChannels.mockResolvedValue({
    items: [
      { id: "c1", title: "general", isPrivate: false, encryptedAt: null },
      { id: "c2", title: "engineering", isPrivate: false, encryptedAt: null },
    ],
    pageInfo: NO_MORE,
  });
});

afterEach(() => {
  vi.clearAllMocks();
  useConnectedAgentsStore.setState({ agents: [] });
  useAgentProgramsStore.setState({ profiles: [] });
  useStartAgentSessionStore.getState().close();
});

describe("AddAgentWizard", () => {
  it("lets RIM install and start the tool, then choose what it reads", async () => {
    const user = userEvent.setup();
    open();
    expect(dialog()).toHaveTextContent("Step 1 of 5");
    expect(
      within(dialog())
        .getAllByRole("radio")
        .map((radio) => radio.closest("label")?.querySelector("span span")?.textContent),
    ).toEqual([
      "Claude Code",
      "Codex",
      "Gemini CLI",
      "Copilot CLI",
      "opencode",
      "Cursor",
      "VS Code",
      "Other (MCP)",
    ]);
    await pickTool(user, "Claude Code");

    expect(dialog()).toHaveTextContent("Step 2 of 5");
    expect(currentStep()).toHaveTextContent("2 How it runs");
    expect(stepList()).toHaveTextContent("1 Tool · Claude Code");
    expect(stepList()).toHaveTextContent("3 Connect4 Access5 Done");
    expect(within(dialog()).getByRole("radio", { name: /RIM starts it/ })).toBeChecked();
    expect(dialog()).toHaveTextContent(
      "RIM installs Claude Code, you sign in once, and its sessions open right here in RIM. No token, no terminal.",
    );
    expect(dialog()).toHaveTextContent(
      "You keep using Claude Code in your terminal. RIM gives it a token and can add it to Claude Code's settings for you.",
    );
    expect(dialog()).toHaveTextContent(
      "Nothing is shared yet. You choose what it can read in step 4.",
    );
    await next(user);

    expect(dialog()).toHaveTextContent("Step 3 of 5");
    expect(within(dialog()).getByRole("button", { name: "Continue" })).toBeDisabled();
    await user.click(within(dialog()).getByRole("button", { name: "Install Claude Code" }));
    expect(installs).toHaveBeenCalledWith("claude-code");
    expect(await within(dialog()).findByText(/Claude Code is ready/)).toBeInTheDocument();
    await user.click(within(dialog()).getByRole("button", { name: "Sign in" }));
    expect(screen.getByRole("dialog", { name: "Sign in to Claude Code" })).toBeInTheDocument();
    await next(user);

    expect(dialog()).toHaveTextContent("Step 4 of 5");
    const continueButton = within(dialog()).getByRole("button", { name: "Continue" });
    expect(continueButton).toBeDisabled();
    await user.click(await within(dialog()).findByRole("checkbox", { name: /engineering/ }));
    expect(continueButton).toBeEnabled();
    await user.click(continueButton);
    expect(agents().find((agent) => agent.id === RIM_AGENT.id)?.grants).toEqual({
      w1: { all: false, channelIds: ["c2"] },
    });

    expect(dialog()).toHaveTextContent("Step 5 of 5");
    expect(currentStep()).toHaveTextContent("5 Done");
    expect(stepList()).toHaveTextContent("2 How it runs · RIM starts it");
    expect(stepList()).toHaveTextContent("4 Access · 1 channel");
    expect(dialog()).toHaveTextContent("How it runsRIM starts it");
    expect(dialog()).toHaveTextContent("What it reads1 channel granted");
    expect(
      within(dialog()).getByText("Ready. RIM starts Claude Code when you start a session."),
    ).toBeInTheDocument();
    expect(dialog()).not.toHaveTextContent("Waiting for");
    act(() => useConnectedAgentsStore.getState().touch(RIM_AGENT.id, new Date().toISOString()));
    expect(dialog()).not.toHaveTextContent("Connected just now");
    expect(agents().filter((agent) => agent.setupPending)).toEqual([]);
    await user.click(within(dialog()).getByRole("button", { name: "Start a session" }));
    expect(onClose).toHaveBeenCalled();
    expect(useStartAgentSessionStore.getState()).toMatchObject({
      open: true,
      start: { projectId: null, profileId: PROFILE.id, folder: null },
    });
  });

  it("offers the person's own run when installing fails", async () => {
    installFails = "The download failed.";
    const user = userEvent.setup();
    open();
    await pickTool(user, "Claude Code");
    await next(user);
    await user.click(within(dialog()).getByRole("button", { name: "Install Claude Code" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("The download failed.");
    expect(within(dialog()).getByRole("button", { name: "Try again" })).toBeInTheDocument();
    await user.click(within(dialog()).getByRole("button", { name: "Run it myself instead" }));
    expect(await shownToken(user)).toMatch(TOKEN_SHAPE);
    expect(agents()).toMatchObject([{ name: "Claude Code", setupPending: true }]);
  });

  it("gives a tool the person runs a token, then shows when it connects", async () => {
    const user = userEvent.setup();
    open();
    await pickTool(user, "Codex");
    await user.click(within(dialog()).getByRole("radio", { name: /I run it myself/ }));
    await next(user);

    const token = await shownToken(user);
    expect(token).toMatch(TOKEN_SHAPE);
    expect(within(dialog()).queryByRole("tablist")).toBeNull();
    expect(within(dialog()).getByLabelText("Codex setup")).toBeInTheDocument();
    expect(within(dialog()).getByLabelText("Address")).toHaveTextContent(
      "http://127.0.0.1:47999/mcp",
    );
    expect(agents()).toHaveLength(1);
    const [agent] = agents();
    expect(agent).toMatchObject({ name: "Codex", setupPending: true, grants: {} });
    expect(agent.tokenHash).toBe(await sha256Base64Url(token));
    await next(user);

    await user.click(await within(dialog()).findByRole("checkbox", { name: /engineering/ }));
    await next(user);
    expect(dialog()).toHaveTextContent("How it runsYou run it");
    expect(dialog()).toHaveTextContent(
      "Open Codex where you use it and try: “What did the team decide about the release in #engineering?”",
    );
    expect(within(dialog()).queryByRole("button", { name: "Start a session" })).toBeNull();
    expect(within(dialog()).getByText("Waiting for Codex to connect…")).toBeInTheDocument();

    act(() => useConnectedAgentsStore.getState().touch(agent.id, new Date().toISOString()));
    expect(within(dialog()).getByText("Connected just now")).toBeInTheDocument();
    expect(agents()[0].setupPending).toBeUndefined();
    await user.click(within(dialog()).getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows every tool's setup only for Other (MCP)", async () => {
    const user = userEvent.setup();
    open();
    await pickTool(user, "Other \\(MCP\\)");
    await shownToken(user);
    expect(within(dialog()).getByRole("tab", { name: "Generic" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(dialog()).getByRole("tab", { name: "Codex" })).toBeInTheDocument();
  });

  it("skips How it runs for a tool RIM can't start", async () => {
    const user = userEvent.setup();
    open();
    await pickTool(user, "Cursor");
    expect(dialog()).toHaveTextContent("Step 2 of 4");
    expect(within(dialog()).getByRole("heading", { name: "Connect Cursor" })).toBeInTheDocument();
    expect(await shownToken(user)).toMatch(TOKEN_SHAPE);
    await user.click(within(dialog()).getByRole("button", { name: "Back" }));
    expect(dialog()).toHaveTextContent("Step 1 of 4");
  });

  describe("closing early", () => {
    it("leaves nothing from the first two steps", async () => {
      const user = userEvent.setup();
      open();
      await user.click(within(dialog()).getByRole("button", { name: "Cancel" }));
      expect(onClose).toHaveBeenCalledTimes(1);
      await pickTool(user, "Codex");
      await user.keyboard("{Escape}");
      expect(onClose).toHaveBeenCalledTimes(2);
      expect(agents()).toEqual([]);
    });

    it("leaves nothing while the bridge is off", async () => {
      const user = userEvent.setup();
      open(OFF);
      await pickTool(user, "Cursor");
      await user.click(within(dialog()).getByRole("button", { name: "Cancel" }));
      expect(agents()).toEqual([]);
    });

    it("makes no token while the bridge is on but not listening, and says why", async () => {
      const user = userEvent.setup();
      open({ ...ON, listening: false, error: "address in use" });
      await pickTool(user, "Cursor");
      expect(
        await within(dialog()).findByText(/RIM could not start listening: address in use/),
      ).toBeInTheDocument();
      expect(within(dialog()).queryByLabelText("Token")).toBeNull();
      expect(agents()).toEqual([]);
    });

    it("removes the agent it added when its token was never shown", async () => {
      const user = userEvent.setup();
      open();
      await pickTool(user, "Cursor");
      await within(dialog()).findByLabelText("Token");
      expect(agents()).toHaveLength(1);
      expect(dialog()).not.toHaveTextContent("Closing keeps it");
      await user.click(within(dialog()).getByRole("button", { name: "Back" }));
      expect(agents()).toEqual([]);

      await next(user);
      await within(dialog()).findByLabelText("Token");
      expect(agents()).toHaveLength(1);
      await user.click(within(dialog()).getByRole("button", { name: "Cancel" }));
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(agents()).toEqual([]);
    });

    it("keeps the agent once its token was copied", async () => {
      const user = userEvent.setup();
      open();
      await pickTool(user, "Cursor");
      await within(dialog()).findByLabelText("Token");
      await user.click(within(dialog()).getByRole("button", { name: "Copy Cursor setup" }));
      expect(dialog()).toHaveTextContent(
        "Closing keeps it as Setup not finished in Settings › Agents, where you can finish or remove it.",
      );
      await user.keyboard("{Escape}");
      expect(agents()).toMatchObject([{ name: "Cursor", setupPending: true }]);
    });

    it("removes the agent it added when the person goes back and lets RIM start it", async () => {
      const user = userEvent.setup();
      open();
      await selfClaudeCode(user);
      expect(agents()).toHaveLength(1);
      await user.click(within(dialog()).getByRole("button", { name: "Back" }));
      expect(agents()).toEqual([]);
      await user.click(within(dialog()).getByRole("radio", { name: /RIM starts it/ }));
      await next(user);
      expect(
        await within(dialog()).findByRole("button", { name: "Install Claude Code" }),
      ).toBeInTheDocument();
      expect(agents()).toEqual([]);
    });

    it("keeps the one agent whose token was shown, as not set up", async () => {
      const user = userEvent.setup();
      open();
      await pickTool(user, "Cursor");
      await shownToken(user);
      await user.click(within(dialog()).getByRole("button", { name: "Back" }));
      await next(user);
      await within(dialog()).findByLabelText("Token");
      await user.click(within(dialog()).getByRole("button", { name: "Cancel" }));
      expect(agents()).toMatchObject([{ name: "Cursor", setupPending: true }]);
    });

    it("keeps the agent when closed at Access or Done", async () => {
      const user = userEvent.setup();
      open();
      await pickTool(user, "Cursor");
      await shownToken(user);
      await next(user);
      await user.keyboard("{Escape}");
      expect(onClose).toHaveBeenCalled();
      expect(agents()).toHaveLength(1);
    });
  });

  describe("an unfinished agent of the same tool", () => {
    const pending: ConnectedAgent = {
      ...RIM_AGENT,
      id: "agent-old",
      name: "Cursor",
      setupPending: true,
    };

    it("is reused with a new token by default", async () => {
      useConnectedAgentsStore.setState({ agents: [pending] });
      const user = userEvent.setup();
      open();
      await pickTool(user, "Cursor");
      expect(within(dialog()).getByRole("radio", { name: /Use the unfinished one/ })).toBeChecked();
      expect(within(dialog()).queryByLabelText("Token")).toBeNull();
      await user.click(within(dialog()).getByRole("button", { name: "Show the token" }));
      const token = await shownToken(user);
      expect(agents()).toHaveLength(1);
      expect(agents()[0]).toMatchObject({ id: "agent-old", name: "Cursor", setupPending: true });
      expect(agents()[0].tokenHash).toBe(await sha256Base64Url(token));
    });

    it("is kept when the person adds another", async () => {
      useConnectedAgentsStore.setState({ agents: [pending] });
      const user = userEvent.setup();
      open();
      await pickTool(user, "Cursor");
      await user.click(within(dialog()).getByRole("radio", { name: /Add another/ }));
      await user.click(within(dialog()).getByRole("button", { name: "Show the token" }));
      await shownToken(user);
      expect(agents()).toHaveLength(2);
      expect(agents()[0]).toEqual(pending);
    });

    it("gets a new token at once when the window opens to finish it", async () => {
      useConnectedAgentsStore.setState({ agents: [pending] });
      const user = userEvent.setup();
      open(ON, pending);
      expect(dialog()).toHaveTextContent("Step 2 of 4");
      const token = await shownToken(user);
      expect(agents()).toHaveLength(1);
      expect(agents()[0].tokenHash).toBe(await sha256Base64Url(token));
    });
  });

  it("goes on without saving after Skip for now, and offers choosing later", async () => {
    const user = userEvent.setup();
    open();
    await pickTool(user, "Cursor");
    await shownToken(user);
    await next(user);
    expect(within(dialog()).getByRole("button", { name: "Continue" })).toBeDisabled();
    await user.click(within(dialog()).getByRole("button", { name: "Skip for now" }));
    expect(agents()[0].grants).toEqual({});
    expect(agents()[0].scopeChangedAt).toBeUndefined();
    expect(dialog()).toHaveTextContent("What it readsCan't read anything yet");
    expect(stepList()).toHaveTextContent("3 Access · Nothing yet");
    expect(dialog()).toHaveTextContent(
      "Cursor can't read any channels yet. Choose what it reads now or later in Settings › Agents.",
    );
    expect(dialog()).not.toHaveTextContent("is connected");
    expect(dialog()).not.toHaveTextContent("Open Cursor where you use it");
    act(() => useConnectedAgentsStore.getState().touch(agents()[0].id, new Date().toISOString()));
    expect(dialog()).toHaveTextContent("Cursor is connected, but it can't read any channels yet.");
    await user.click(within(dialog()).getByRole("button", { name: "Choose what it reads" }));
    expect(onClose).toHaveBeenCalled();
    expect(onChooseReads).toHaveBeenCalledWith(agents()[0].id);
  });

  it("offers to turn the bridge on, and shows the token only once it is on", async () => {
    const user = userEvent.setup();
    const { rerender } = open(OFF);
    await pickTool(user, "Cursor");
    expect(dialog()).toHaveTextContent(
      "Agents can't connect while Let agents on this computer connect is off.",
    );
    expect(within(dialog()).queryByLabelText("Token")).toBeNull();
    expect(within(dialog()).getByRole("button", { name: "Continue" })).toBeDisabled();
    await user.click(within(dialog()).getByRole("button", { name: "Turn on" }));
    expect(onTurnOn).toHaveBeenCalledWith(true);
    expect(agents()).toEqual([]);

    rerender(ON);
    await waitFor(() => expect(within(dialog()).getByLabelText("Token")).toBeInTheDocument());
    expect(agents()).toHaveLength(1);
  });
  describe("adding it to Claude Code", () => {
    it("writes the rim server, waits for Claude Code, and goes on when it connects", async () => {
      mocks.claudeCodeAddRim.mockResolvedValue({ configPath: CONFIG, backupPath: BACKUP });
      const user = userEvent.setup();
      open();
      await selfClaudeCode(user);
      expect(
        await within(dialog()).findByText(
          `Found Claude Code's command line and its settings, ${CONFIG}.`,
          {},
          { timeout: 4000 },
        ),
      ).toBeInTheDocument();
      expect(dialog()).toHaveTextContent(
        "RIM writes the entry and keeps a backup, you start or restart Claude Code, and this step waits for it.",
      );
      expect(byHand().open).toBe(false);
      expect(dialog()).not.toHaveTextContent("Waiting for Claude Code");
      // The wizard learns that the step offers to add it one render after the step shows it.
      const waitless = await within(dialog()).findByRole("button", {
        name: "Continue without waiting",
      });
      expect(waitless).toBeEnabled();
      expect(within(dialog()).queryByRole("button", { name: "Continue" })).toBeNull();
      const token = await shownToken(user);

      await user.click(
        within(dialog()).getByRole("button", { name: "Add it to Claude Code for me" }),
      );
      expect(mocks.claudeCodeAddRim).toHaveBeenCalledWith(
        "http://127.0.0.1:47999/mcp",
        token,
        false,
      );
      expect(
        await within(dialog()).findByText(
          `Added rim to ${CONFIG}. A copy of the old file is ${BACKUP}.`,
          {},
          { timeout: 4000 },
        ),
      ).toBeInTheDocument();
      expect(dialog()).toHaveTextContent(
        "Now start or restart Claude Code; a session that's already open won't see it.",
      );
      expect(dialog()).toHaveTextContent(/Waiting for Claude Code… 0:0\d/);
      expect(
        within(dialog()).getByRole("button", { name: "Continue without waiting" }),
      ).toBeInTheDocument();
      expect(mocks.claudeCodeProbe).toHaveBeenCalledTimes(1);

      const [agent] = agents();
      act(() => useConnectedAgentsStore.getState().touch(agent.id, new Date().toISOString()));
      const heading = await within(dialog()).findByRole(
        "heading",
        {
          name: "What can Claude Code read?",
        },
        { timeout: 4000 },
      );
      expect(heading).toHaveAttribute("title", "What can Claude Code read?");
      expect(within(dialog()).getByText("Claude Code is connected.")).toHaveAttribute(
        "role",
        "status",
      );
      expect(currentStep()).toHaveTextContent("4 Access");
    });

    it("gives the connected Claude Code agent a new token on Update, adding no other", async () => {
      const address = "http://127.0.0.1:47999/mcp";
      const grants = { w1: { all: false, channelIds: ["c2"] } };
      const older: ConnectedAgent = {
        ...RIM_AGENT,
        id: "agent-older",
        tokenHash: "hash-older",
        lastSeenAt: "2026-12-01T10:00:00.000Z",
      };
      const latest: ConnectedAgent = {
        ...RIM_AGENT,
        id: "agent-latest",
        tokenHash: "hash-latest",
        grants,
        lastSeenAt: "2026-12-13T10:00:00.000Z",
      };
      // RIM starts this one, so its token is the profile's and must not change.
      const started: ConnectedAgent = { ...RIM_AGENT, lastSeenAt: "2026-12-14T09:00:00.000Z" };
      useConnectedAgentsStore.setState({ agents: [older, latest, started] });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      mocks.claudeCodeProbe.mockResolvedValue(probeResult({ rimEntry: { url: address } }));
      mocks.claudeCodeAddRim.mockResolvedValue({ configPath: CONFIG, backupPath: BACKUP });
      const user = userEvent.setup();
      open();
      await selfClaudeCode(user);
      expect(agents()).toHaveLength(4);
      expect(
        await within(dialog()).findByText(
          `Claude Code already has a rim server (${address}). Updating it gives Claude Code a new token; it keeps what it can read.`,
        ),
      ).toBeInTheDocument();
      await user.click(within(dialog()).getByRole("button", { name: "Update it" }));
      expect(
        await within(dialog()).findByText(
          `Updated rim in ${CONFIG}. A copy of the old file is ${BACKUP}.`,
        ),
      ).toBeInTheDocument();

      expect(agents().map((agent) => agent.id)).toEqual([older.id, latest.id, started.id]);
      const written = mocks.claudeCodeAddRim.mock.calls[0];
      expect(written[0]).toBe(address);
      expect(written[2]).toBe(true);
      const updated = agents()[1];
      expect(updated).toMatchObject({ grants, setupPending: true });
      expect(updated.tokenHash).toBe(await sha256Base64Url(written[1] as string));
      expect(agents()[0]).toEqual(older);
      expect(agents()[2]).toEqual(started);

      act(() => useConnectedAgentsStore.getState().touch(latest.id, new Date().toISOString()));
      expect(
        await within(dialog()).findByRole("heading", { name: "What can Claude Code read?" }),
      ).toBeInTheDocument();
      expect(await within(dialog()).findByRole("checkbox", { name: /engineering/ })).toBeChecked();
      expect(agents()).toHaveLength(3);
    });

    it("offers to update a server called rim that has no address", async () => {
      mocks.claudeCodeProbe.mockResolvedValue(probeResult({ rimEntry: { url: null } }));
      mocks.claudeCodeAddRim.mockResolvedValue({ configPath: CONFIG, backupPath: BACKUP });
      const user = userEvent.setup();
      open();
      await selfClaudeCode(user);
      expect(
        await within(dialog()).findByText(
          "Claude Code already has a server called rim that isn't RIM's. Updating it replaces that server.",
        ),
      ).toBeInTheDocument();
      expect(
        within(dialog()).queryByRole("button", { name: "Add it to Claude Code for me" }),
      ).toBeNull();
      await user.click(within(dialog()).getByRole("button", { name: "Update it" }));
      expect(mocks.claudeCodeAddRim).toHaveBeenCalledWith(
        "http://127.0.0.1:47999/mcp",
        expect.stringMatching(TOKEN_SHAPE),
        true,
      );
    });

    it("says when Claude Code hasn't connected after two minutes, and checks again", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        mocks.claudeCodeAddRim.mockResolvedValue({ configPath: CONFIG, backupPath: null });
        const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
        open();
        await selfClaudeCode(user);
        await user.click(
          await within(dialog()).findByRole("button", { name: "Add it to Claude Code for me" }),
        );
        expect(await within(dialog()).findByText(`Added rim to ${CONFIG}.`)).toBeInTheDocument();

        act(() => vi.advanceTimersByTime(42_000));
        expect(dialog()).toHaveTextContent("Waiting for Claude Code… 0:42");
        expect(byHand().open).toBe(false);

        act(() => vi.advanceTimersByTime(80_000));
        expect(within(dialog()).getByRole("alert")).toHaveTextContent(
          "Claude Code hasn't connected yet.",
        );
        expect(dialog()).not.toHaveTextContent("Waiting for Claude Code");
        expect(byHand().open).toBe(true);

        mocks.claudeCodeProbe.mockResolvedValue(
          probeResult({ rimEntry: { url: "http://127.0.0.1:47999/mcp" } }),
        );
        await user.click(within(dialog()).getByRole("button", { name: "Check again" }));
        expect(await within(dialog()).findByText(/Waiting for Claude Code… 0:0/)).toBeVisible();
        expect(mocks.claudeCodeProbe).toHaveBeenCalledTimes(2);
        expect(within(dialog()).queryByRole("alert")).toBeNull();
      } finally {
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
      }
    });

    it("offers to update a rim server that is already there", async () => {
      mocks.claudeCodeProbe.mockResolvedValue(
        probeResult({ rimEntry: { url: "http://127.0.0.1:47821/mcp" } }),
      );
      mocks.claudeCodeAddRim.mockResolvedValue({ configPath: CONFIG, backupPath: BACKUP });
      const user = userEvent.setup();
      open();
      await selfClaudeCode(user);
      expect(
        await within(dialog()).findByText(
          "Claude Code already has a rim server (http://127.0.0.1:47821/mcp).",
        ),
      ).toBeInTheDocument();
      expect(
        within(dialog()).queryByRole("button", { name: "Add it to Claude Code for me" }),
      ).toBeNull();
      const token = await shownToken(user);
      await user.click(within(dialog()).getByRole("button", { name: "Update it" }));
      expect(mocks.claudeCodeAddRim).toHaveBeenCalledWith(
        "http://127.0.0.1:47999/mcp",
        token,
        true,
      );
      expect(
        await within(dialog()).findByText(
          `Updated rim in ${CONFIG}. A copy of the old file is ${BACKUP}.`,
        ),
      ).toBeInTheDocument();
    });

    it("won't change a settings file it can't read", async () => {
      mocks.claudeCodeProbe.mockResolvedValue(probeResult({ readable: false }));
      const user = userEvent.setup();
      open();
      await selfClaudeCode(user);
      expect(
        await within(dialog()).findByText(`RIM can't read ${CONFIG}, so it won't change it.`),
      ).toBeInTheDocument();
      expect(within(dialog()).queryByRole("button", { name: /Add it|Update it/ })).toBeNull();
      expect(byHand().open).toBe(true);
    });

    it("points to RIM starts it when Claude Code isn't found", async () => {
      mocks.claudeCodeProbe.mockResolvedValue(
        probeResult({ cliFound: false, configExists: false }),
      );
      const user = userEvent.setup();
      open();
      await selfClaudeCode(user);
      expect(
        await within(dialog()).findByText(
          "RIM didn't find Claude Code's command line. If you use Claude Code inside the Claude app, choose RIM starts it instead.",
        ),
      ).toBeInTheDocument();
      expect(within(dialog()).queryByRole("button", { name: /Add it|Update it/ })).toBeNull();
      expect(byHand().open).toBe(true);
    });

    it("points to RIM starts it when only the settings file is found", async () => {
      mocks.claudeCodeProbe.mockResolvedValue(probeResult({ cliFound: false }));
      const user = userEvent.setup();
      open();
      await selfClaudeCode(user);
      expect(
        await within(dialog()).findByText(
          "RIM didn't find Claude Code's command line. If you use Claude Code inside the Claude app, choose RIM starts it instead.",
        ),
      ).toBeInTheDocument();
      expect(within(dialog()).queryByRole("button", { name: /Add it|Update it/ })).toBeNull();
      expect(byHand().open).toBe(true);
      expect(within(dialog()).getByRole("button", { name: "Continue" })).toBeEnabled();
      expect(agents()).toHaveLength(1);

      await user.click(within(dialog()).getByRole("button", { name: "Let RIM start it" }));
      expect(
        await within(dialog()).findByRole("button", { name: "Install Claude Code" }),
      ).toBeInTheDocument();
      expect(agents()).toEqual([]);
    });

    it("says nothing changed when the person cancels", async () => {
      mocks.claudeCodeAddRim.mockRejectedValue(new Error("cancelled"));
      const user = userEvent.setup();
      open();
      await selfClaudeCode(user);
      await user.click(
        await within(dialog()).findByRole("button", { name: "Add it to Claude Code for me" }),
      );
      expect(
        await within(dialog()).findByText("You said no, so nothing was changed."),
      ).toBeInTheDocument();
      expect(
        within(dialog()).getByRole("button", { name: "Add it to Claude Code for me" }),
      ).toBeEnabled();
      expect(byHand().open).toBe(false);
      expect(dialog()).not.toHaveTextContent("Waiting for Claude Code");
    });

    it("shows why a write was refused and opens Do it by hand", async () => {
      mocks.claudeCodeAddRim.mockRejectedValue(
        new Error(`${CONFIG} isn't valid JSON, so RIM won't change it.`),
      );
      const user = userEvent.setup();
      open();
      await selfClaudeCode(user);
      await user.click(
        await within(dialog()).findByRole("button", { name: "Add it to Claude Code for me" }),
      );
      expect(await within(dialog()).findByRole("alert")).toHaveTextContent(
        `${CONFIG} isn't valid JSON, so RIM won't change it.`,
      );
      expect(byHand().open).toBe(true);
      expect(dialog()).not.toHaveTextContent("Waiting for Claude Code");
    });

    it("offers a session in RIM on Done when a program starts Claude Code", async () => {
      useConnectedAgentsStore.setState({ agents: [RIM_AGENT] });
      useAgentProgramsStore.setState({ profiles: [PROFILE] });
      mocks.claudeCodeProbe.mockResolvedValue(probeResult({ readable: false }));
      const user = userEvent.setup();
      open();
      await selfClaudeCode(user);
      await shownToken(user);
      await next(user);
      await user.click(within(dialog()).getByRole("button", { name: "Skip for now" }));
      await user.click(within(dialog()).getByRole("button", { name: "Start a session in RIM" }));
      expect(onClose).toHaveBeenCalled();
      expect(useStartAgentSessionStore.getState()).toMatchObject({
        open: true,
        start: { projectId: null, profileId: PROFILE.id, folder: null },
      });
    });

    it("is not offered on the web or for other tools", async () => {
      const user = userEvent.setup();
      const view = open(ON, undefined, true);
      await pickTool(user, "Claude Code");
      expect(await shownToken(user)).toMatch(TOKEN_SHAPE);
      expect(within(dialog()).queryByText("Do it by hand")).toBeNull();
      view.unmount();

      open();
      await pickTool(user, "Codex");
      await user.click(within(dialog()).getByRole("radio", { name: /I run it myself/ }));
      await next(user);
      await shownToken(user);
      expect(within(dialog()).queryByText("Do it by hand")).toBeNull();
      expect(mocks.claudeCodeProbe).not.toHaveBeenCalled();
    });
  });
});
