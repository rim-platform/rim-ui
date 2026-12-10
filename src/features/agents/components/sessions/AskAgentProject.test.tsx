import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("../../acp/agentRunner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../acp/agentRunner")>()),
  ...(await import("../../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
  findAgentPrograms: (names: string[]) => Promise.resolve(names.map(() => "/usr/bin/fake-agent")),
}));
vi.mock("../../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../core/runtime/runtime")>()),
  detectPlatform: () => "desktop",
}));
vi.mock("../../../notifications/runtime/desktopNotification", () => ({
  showDesktopNotification: vi.fn(() => Promise.resolve()),
}));
const toasts = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("../../../../shared/toast", () => ({ toast: toasts }));
vi.mock("../../../conversations/api/useConversation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../conversations/api/useConversation")>()),
  useConversation: (_workspaceId: string, conversationId: string) => ({
    data: conversationId === "conv-1" ? { id: "conv-1", title: "incidents" } : undefined,
  }),
}));

import { useShellStore } from "../../../../shell/state/useShellStore";
import { fakeAcpAgent as agent, helloAnswer } from "../../../../test/fakeAcpAgent";
import { makeProject } from "../../../projects/__fixtures__/projects";
import { useProjectsStore, type ProjectPlaces } from "../../../projects/state/useProjectsStore";
import type { AgentBridgeStatus } from "../../api/agentBridge";
import type { AskSubject } from "../../runtime/askContext";
import { reportMissingGrant } from "../../runtime/grantRefusals";
import { useAgentProgramsStore, type AgentProgramProfile } from "../../state/useAgentProgramsStore";
import {
  agentSessionOf,
  setAgentSessionDepsForTests,
  startAgentSession,
  stopAllAgentSessions,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../../state/useAgentSessionsStore";
import { askAgent, resetAskAgent } from "../../state/useAskAgentStore";
import { useConnectedAgentsStore } from "../../state/useConnectedAgentsStore";
import { AgentSessionPage } from "./AgentSessionPage";
import { AskAgentHost } from "./AskAgentDialogs";

const PROFILE: AgentProgramProfile = {
  id: "p1",
  name: "Fake Agent",
  program: "fake-agent",
  resolvedProgram: "/usr/bin/fake-agent",
  args: [],
  defaultFolder: "/home/a/project",
  presetId: null,
  agentId: "own",
  token: "rimagent_ask-project-token-0123456789abcdefghijklmnop",
  addedAt: "2026-12-10T10:00:00.000Z",
};

const BRIDGE_ON: AgentBridgeStatus = { enabled: true, listening: true, error: null, port: 47821 };

const CHANNEL: AskSubject = {
  workspaceId: "ws-1",
  conversationId: "conv-1",
  messageId: null,
  channelName: "incidents",
  workspaceName: "Acme",
};

const OWN_GRANTS = { "ws-9": { all: true, channelIds: [] } };

function Shell() {
  const surface = useShellStore((s) => s.mainSurface);
  return (
    <>
      {surface.kind === "agent-session" && (
        <AgentSessionPage key={surface.key} sessionKey={surface.key} />
      )}
      <AskAgentHost />
    </>
  );
}

function setProject(places: ProjectPlaces, agentsRead: boolean) {
  useProjectsStore.setState({
    projects: [makeProject("relay", "Relay", places, { agentsRead })],
    lastOpenedId: null,
  });
}

async function projectSession(): Promise<string> {
  let key = "";
  act(() => {
    key = startAgentSession(PROFILE, "/home/a/project", "relay");
  });
  await waitFor(() =>
    expect(useRunningAgentSessionsStore.getState().sessions[key]?.status).toBe("ready"),
  );
  return key;
}

const relay = () => useProjectsStore.getState().projects[0];
const agentOf = (id: string | null) =>
  useConnectedAgentsStore.getState().agents.find((item) => item.id === id);

describe("the grant offer in a project session", () => {
  beforeEach(() => {
    agent.reset();
    agent
      .on("initialize", () => helloAnswer())
      .on("session/new", () => ({ sessionId: "sess_1" }))
      .on("session/prompt", () => ({ stopReason: "end_turn" }));
    setAgentSessionDepsForTests({ bridgeStatus: () => Promise.resolve(BRIDGE_ON) });
    useAgentProgramsStore.setState({ profiles: [PROFILE] });
    useConnectedAgentsStore.setState({
      agents: [
        {
          id: "own",
          name: "Fake Agent",
          tokenHash: "hash",
          pairedAt: "2026-12-10T10:00:00.000Z",
          grants: OWN_GRANTS,
          pluginApprovals: {},
          commandApprovals: [],
          projectId: null,
        },
      ],
    });
    setProject({ "ws-1": { all: false, channelIds: ["conv-0"] } }, false);
  });

  afterEach(async () => {
    await act(() => stopAllAgentSessions());
    act(() => resetAskAgent());
    useAgentSessionsStore.setState({ recent: [] });
    useAgentProgramsStore.setState({ profiles: [] });
    useConnectedAgentsStore.setState({ agents: [] });
    useProjectsStore.setState({ projects: [], lastOpenedId: null });
    useShellStore.getState().reset();
    setAgentSessionDepsForTests({});
    vi.clearAllMocks();
  });

  it("offers the channel for the project, adds it and turns reads on", async () => {
    const key = await projectSession();
    const identity = agentSessionOf(key)?.getSnapshot().rimAgentId ?? null;
    const user = userEvent.setup();
    render(<Shell />);
    act(() => askAgent(CHANNEL));
    await user.click(screen.getByRole("button", { name: /Fake Agent/u }));
    const offer = await screen.findByRole("dialog", {
      name: "Fake Agent can't read #incidents yet",
    });
    expect(
      within(offer).getByText(
        "Let the agents of Relay read #incidents? It is added to the project, and the project's agents can read its channels from now on.",
      ),
    ).toBeInTheDocument();
    await user.click(within(offer).getByRole("button", { name: "Let them read #incidents" }));
    expect(relay().about.places).toEqual({
      "ws-1": { all: false, channelIds: ["conv-0", "conv-1"] },
    });
    expect(relay().local.agentsRead).toBe(true);
    expect(agentOf(identity)?.grants).toEqual(relay().about.places);
    expect(agentOf("own")?.grants).toEqual(OWN_GRANTS);
    expect(toasts.success).toHaveBeenCalledWith("Added #incidents to Relay");
  });

  it("only turns reads on when a whole workspace already holds the channel", async () => {
    setProject({ "ws-1": { all: true, channelIds: [] } }, false);
    await projectSession();
    const user = userEvent.setup();
    render(<Shell />);
    act(() => askAgent(CHANNEL));
    await user.click(screen.getByRole("button", { name: /Fake Agent/u }));
    const offer = await screen.findByRole("dialog", {
      name: "Fake Agent can't read #incidents yet",
    });
    expect(
      within(offer).getByText(
        "Let the agents of Relay read #incidents? The project's agents can read its channels from now on.",
      ),
    ).toBeInTheDocument();
    await user.click(within(offer).getByRole("button", { name: "Let them read #incidents" }));
    expect(relay().about.places).toEqual({ "ws-1": { all: true, channelIds: [] } });
    expect(relay().local.agentsRead).toBe(true);
  });

  it("says only that the channel is added while reads are on", async () => {
    setProject({ "ws-1": { all: false, channelIds: ["conv-0"] } }, true);
    await projectSession();
    const user = userEvent.setup();
    render(<Shell />);
    act(() => askAgent(CHANNEL));
    await user.click(screen.getByRole("button", { name: /Fake Agent/u }));
    const offer = await screen.findByRole("dialog", {
      name: "Fake Agent can't read #incidents yet",
    });
    expect(
      within(offer).getByText(
        "Let the agents of Relay read #incidents? It is added to the project.",
      ),
    ).toBeInTheDocument();
    await user.click(within(offer).getByRole("button", { name: "Not now" }));
    expect(relay().about.places).toEqual({ "ws-1": { all: false, channelIds: ["conv-0"] } });
  });

  it("shows the refusal of the session's own identity, not the program's", async () => {
    const key = await projectSession();
    const identity = agentSessionOf(key)?.getSnapshot().rimAgentId ?? "";
    act(() => useShellStore.getState().setMainSurface({ kind: "agent-session", key }));
    const user = userEvent.setup();
    render(<Shell />);
    act(() =>
      reportMissingGrant({ agentId: "own", workspaceId: "ws-1", conversationId: "conv-1" }),
    );
    expect(screen.queryByText(/asked to read/u)).toBeNull();
    act(() =>
      reportMissingGrant({ agentId: identity, workspaceId: "ws-1", conversationId: "conv-1" }),
    );
    await user.click(screen.getByRole("button", { name: "Let it read #incidents" }));
    const offer = await screen.findByRole("dialog", {
      name: "Fake Agent can't read #incidents yet",
    });
    await user.click(within(offer).getByRole("button", { name: "Let them read #incidents" }));
    expect(relay().local.agentsRead).toBe(true);
    expect(screen.queryByText(/asked to read #incidents/u)).toBeNull();
  });
});
