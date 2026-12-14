import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
vi.mock("../../agent/agentAvailability", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../agent/agentAvailability")>()),
  agentAvailable: () => true,
}));
vi.mock("../../agents/acp/agentRunner", () => ({
  allowAgentProgram: vi.fn(() => Promise.resolve(true)),
  forgetAgentProgram: vi.fn(() => Promise.resolve()),
  allowedAgentPrograms: vi.fn(() => Promise.resolve([])),
  findAgentPrograms: vi.fn((names: string[]) => Promise.resolve(names.map(() => null))),
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { renderWithProviders } from "../../../test/utils";
import {
  useAgentProgramsStore,
  type AgentProgramProfile,
} from "../../agents/state/useAgentProgramsStore";
import { useAgentRecordStore, type RecordEntry } from "../../agents/state/useAgentRecordStore";
import {
  useConnectedAgentsStore,
  type ConnectedAgent,
} from "../../agents/state/useConnectedAgentsStore";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { makeChannel, makeProject, serveProjects } from "../__fixtures__/projects";
import { CLAUDE_UNREADABLE, OWN_SETTINGS, claudeOwnSentence } from "../state/projectAgents";
import { useProjectsStore, type Project } from "../state/useProjectsStore";
import { ProjectPage } from "./ProjectPage";
import { formatDateTime } from "../../../shared/utils/formatTime";

function program(id: string, name: string, presetId: string | null): AgentProgramProfile {
  return {
    id,
    name,
    program: `/usr/bin/${id}`,
    resolvedProgram: `/usr/bin/${id}`,
    args: [],
    defaultFolder: null,
    presetId,
    agentId: `own-${id}`,
    token: `rimagent_own-${id}`,
    addedAt: "2026-12-10T10:00:00.000Z",
  };
}

const CLAUDE = program("p-claude", "Claude Code", "claude-code");
const CODEX = program("p-codex", "Codex", "codex");

function connected(id: string, projectId: string | null): ConnectedAgent {
  return {
    id,
    name: id,
    tokenHash: `hash-${id}`,
    pairedAt: "2026-12-10T10:00:00.000Z",
    grants: {},
    pluginApprovals: {},
    commandApprovals: [],
    projectId,
  };
}

function read(agentId: string, at: string): RecordEntry {
  return {
    at,
    agentId,
    agentName: agentId,
    tool: "rim_read_messages",
    workspaceId: "w1",
    channelId: "c1",
    query: false,
    messageIds: ["m1"],
    refused: false,
  };
}

const project = () => useProjectsStore.getState().projects[0];
const agentIds = () => useConnectedAgentsStore.getState().agents.map((agent) => agent.id);

function setProject(local: Partial<Project["local"]>) {
  useProjectsStore.setState({
    projects: [makeProject("a", "Relay", { w1: { all: false, channelIds: ["c1"] } }, local)],
    lastOpenedId: "a",
  });
}

function show() {
  renderWithProviders(<ProjectPage id="a" page="settings" />);
  return userEvent.setup();
}

const section = () => screen.getByRole("region", { name: "What agents can read" });

describe("What agents can read", () => {
  beforeEach(() => {
    requestMock.mockReset();
    serveProjects(requestMock, { channels: { w1: [makeChannel("w1", "c1", "docs")] } });
    useRelayStore.setState({ info: null, spaces: {}, origins: {}, forked: [] });
    useAgentProgramsStore.setState({ profiles: [CLAUDE, CODEX] });
    useConnectedAgentsStore.setState({
      agents: [
        connected("own-p-claude", null),
        connected("own-p-codex", null),
        connected("id-claude", "a"),
        connected("id-codex", "a"),
      ],
    });
    useAgentRecordStore.setState({
      entries: [
        read("id-claude", "2026-12-10T07:46:00.000Z"),
        read("own-p-codex", "2026-12-10T08:00:00.000Z"),
      ],
    });
    setProject({
      identities: {
        "p-claude": { agentId: "id-claude", token: "rimagent_fake-claude" },
        "p-codex": { agentId: "id-codex", token: "rimagent_fake-codex" },
      },
    });
    useShellStore.getState().reset();
    useShellStore.getState().setMainSurface({ kind: "project", id: "a", page: "settings" });
  });

  afterEach(() => {
    useAgentProgramsStore.setState({ profiles: [] });
    useConnectedAgentsStore.setState({ agents: [] });
    useAgentRecordStore.setState({ entries: [] });
    useProjectsStore.setState({ projects: [], lastOpenedId: null });
  });

  it("turns reads on and off at once, naming the project's places", async () => {
    const user = show();
    const check = await within(section()).findByRole("checkbox", {
      name: "Agents can read #docs in Alpha",
    });
    expect(check).not.toBeChecked();
    expect(screen.getAllByRole("checkbox", { name: /agents/iu })).toHaveLength(1);
    await user.click(check);
    expect(project().local.agentsRead).toBe(true);
    expect(
      useConnectedAgentsStore.getState().agents.find((a) => a.id === "id-claude")?.grants,
    ).toEqual({ w1: { all: false, channelIds: ["c1"] } });
    await user.click(check);
    expect(project().local.agentsRead).toBe(false);
    expect(project().local.identities["p-claude"]).toBeDefined();
  });

  it("lists each program's identity with its last read", () => {
    show();
    const list = within(section()).getByRole("list", { name: "Agents in this project" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Claude Code");
    expect(rows[0]).toHaveTextContent(`Last read ${formatDateTime("2026-12-10T07:46:00.000Z")}`);
    expect(rows[1]).toHaveTextContent("Codex");
    expect(rows[1]).toHaveTextContent("No reads yet");
  });

  it("disconnects one identity only", async () => {
    const user = show();
    await user.click(
      within(section()).getByRole("button", { name: "Disconnect Claude Code in this project" }),
    );
    expect(agentIds()).toEqual(["own-p-claude", "own-p-codex", "id-codex"]);
    expect(Object.keys(project().local.identities)).toEqual(["p-codex"]);
    expect(useAgentProgramsStore.getState().profiles).toHaveLength(2);
  });

  it("warns about Claude Code's own connections its last session turned off", async () => {
    setProject({
      identities: { "p-claude": { agentId: "id-claude", token: "rimagent_fake-claude" } },
      ownRimConnections: { "p-claude": { names: ["rim", "rim-local"], readable: true } },
    });
    const user = show();
    expect(
      within(section()).getByText(claudeOwnSentence(["rim", "rim-local"])),
    ).toBeInTheDocument();
    expect(within(section()).queryByText(OWN_SETTINGS)).toBeNull();
    await user.click(within(section()).getByRole("button", { name: "See that connection" }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "settings", tab: "agents" });
  });

  it("says when Claude Code's settings could not be read", () => {
    setProject({
      identities: { "p-claude": { agentId: "id-claude", token: "rimagent_fake-claude" } },
      ownRimConnections: { "p-claude": { names: [], readable: false } },
    });
    show();
    expect(within(section()).getByText(CLAUDE_UNREADABLE)).toBeInTheDocument();
    expect(within(section()).queryByRole("button", { name: "See that connection" })).toBeNull();
  });

  it("says nothing of Claude Code when its last session found none", () => {
    setProject({
      identities: { "p-claude": { agentId: "id-claude", token: "rimagent_fake-claude" } },
      ownRimConnections: { "p-claude": { names: [], readable: true } },
    });
    show();
    expect(within(section()).queryByText(/Claude Code also has/u)).toBeNull();
    expect(within(section()).queryByText(CLAUDE_UNREADABLE)).toBeNull();
  });

  it("warns about agents connected by their own settings, for other programs", () => {
    useConnectedAgentsStore.getState().add(connected("paired-by-itself", null));
    show();
    expect(within(section()).getByText(OWN_SETTINGS)).toBeInTheDocument();
  });

  it("does not warn about own connections when every agent is a program's or a project's", () => {
    show();
    expect(within(section()).queryByText(OWN_SETTINGS)).toBeNull();
  });

  it("deleting the project disconnects its identities", async () => {
    const user = show();
    await user.click(screen.getByRole("button", { name: "Delete project…" }));
    expect(screen.getByRole("dialog", { name: "Delete Relay?" })).toHaveTextContent(
      "The identities its agents read with are disconnected.",
    );
    await user.click(screen.getByRole("button", { name: "Delete project" }));
    expect(useProjectsStore.getState().projects).toEqual([]);
    expect(agentIds()).toEqual(["own-p-claude", "own-p-codex"]);
  });
});
