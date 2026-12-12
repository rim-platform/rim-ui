import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ fetchChannels: vi.fn(), fetchMyServers: vi.fn() }));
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
}: {
  status: AgentBridgeStatus | null;
  finishing?: ConnectedAgent;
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
      facts={{ installer, found: new Map() }}
      finishing={finishing}
      onClose={onClose}
      onChooseReads={onChooseReads}
    />
  );
}

function open(status: AgentBridgeStatus | null = ON, finishing?: ConnectedAgent) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <Harness status={status} finishing={finishing} />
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
    expect(within(dialog()).getByRole("radio", { name: /RIM starts it/ })).toBeChecked();
    expect(dialog()).toHaveTextContent(
      "Installs it if missing, then signs in. No token, no terminal.",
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
    expect(within(dialog()).getByRole("tab", { name: "Codex" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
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
    expect(dialog()).toHaveTextContent("Cursor is connected, but it can't read any channels yet.");
    expect(dialog()).not.toHaveTextContent("Open Cursor where you use it");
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
});
