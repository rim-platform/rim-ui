import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  names: {} as Record<string, string>,
  open: vi.fn(),
}));
vi.mock("../../runtime/channelNames", () => ({
  APP_LOOKUP: {},
  shownChannelName: (_workspaceId: string, channelId: string) =>
    Promise.resolve(mocks.names[channelId] ?? null),
}));
vi.mock("../../../projects/runtime/givenMessages", () => ({ openGivenMessage: mocks.open }));

import { makeProject } from "../../../projects/__fixtures__/projects";
import { useProjectsStore } from "../../../projects/state/useProjectsStore";
import type { AgentSession } from "../../acp/agentSession";
import type { AgentPosting } from "../../runtime/posting";
import { useRunningAgentSessionsStore } from "../../state/useAgentSessionsStore";
import { useConnectedAgentsStore, type ConnectedAgent } from "../../state/useConnectedAgentsStore";
import { AgentTranscript } from "./AgentTranscript";
import { UnaskedPostingLine } from "./UnaskedPosting";

const GRANTS = { w1: { all: false, channelIds: ["c1", "c2", "c3", "c4"] } };
const AGENT: ConnectedAgent = {
  id: "agent-1",
  name: "Claude Code",
  tokenHash: "hash",
  pairedAt: "2026-12-10T10:00:00.000Z",
  grants: GRANTS,
  pluginApprovals: {},
  commandApprovals: [],
  projectId: null,
};
const POST = {
  kind: "rim_post" as const,
  id: "p1",
  workspaceId: "w1",
  channelId: "c1",
  messageId: "m1",
};
const chosen = (...channelIds: string[]): AgentPosting => ({
  kind: "chosen",
  channels: { w1: channelIds },
});

function setUp(posting: AgentPosting, projectId: string | null = null) {
  useConnectedAgentsStore.setState({
    agents: [{ ...AGENT, projectId, ...(projectId === null ? { posting } : {}) }],
  });
  useProjectsStore.setState({
    projects:
      projectId === null
        ? []
        : [
            makeProject(projectId, "Relay", GRANTS, {
              agentsRead: true,
              posting,
              identities: { p1: { agentId: "agent-1", token: "rimagent_fake" } },
            }),
          ],
  });
  const session = {
    getSnapshot: () => ({ rimAgentId: "agent-1" }),
  } as unknown as AgentSession;
  useRunningAgentSessionsStore.setState({
    sessions: { s1: session },
    projectIds: projectId === null ? {} : { s1: projectId },
  });
}

beforeEach(() => {
  mocks.names = { c1: "dev", c2: "ops", c3: "docs", c4: "news" };
  mocks.open.mockReset();
});

afterEach(() => {
  useRunningAgentSessionsStore.setState({ sessions: {}, projectIds: {} });
  useConnectedAgentsStore.setState({ agents: [] });
  useProjectsStore.setState({ projects: [] });
});

describe("a message posted without asking, in the transcript", () => {
  const show = () => {
    render(<AgentTranscript items={[POST]} agentName="Claude Code" sessionKey="s1" />);
    return userEvent.setup();
  };

  it.each([null, "relay"])("opens the message, and has RIM ask again (project %s)", async (id) => {
    setUp(chosen("c1", "c2"), id);
    const user = show();
    expect(await screen.findByText("Posted in #dev without asking")).toBeInTheDocument();
    const open = screen.getByRole("button", { name: "Open message" });
    await user.click(open);
    expect(mocks.open).toHaveBeenCalledWith({
      workspaceId: "w1",
      channelId: "c1",
      messageId: "m1",
    });
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    await user.click(screen.getByRole("button", { name: "Ask me again in #dev" }));
    expect(screen.queryByRole("button", { name: /^Ask me again/ })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("RIM asks you again");
    expect(open).toHaveFocus();
    const kept =
      id === null
        ? useConnectedAgentsStore.getState().agents[0].posting
        : useProjectsStore.getState().projects[0].local.posting;
    expect(kept).toEqual(chosen("c2"));
  });

  it("turns every channel off whole, and names no channel it can't tell", async () => {
    mocks.names = {};
    setUp({ kind: "all" }, "relay");
    const user = show();
    expect(screen.getByText("Posted in a channel without asking")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Ask me again" }));
    expect(useProjectsStore.getState().projects[0].local.posting).toEqual({ kind: "ask" });
  });
});

describe("the header line of a session that posts without asking", () => {
  it("names up to three channels", async () => {
    setUp(chosen("c1", "c2", "c3", "c4"));
    render(<UnaskedPostingLine agentId="agent-1" />);
    expect(
      await screen.findByText("Posts without asking in #dev, #ops, #docs and 1 more"),
    ).toBeInTheDocument();
  });

  it("is empty for one that asks, one without an identity and a worker", () => {
    setUp({ kind: "all" }, "relay");
    useConnectedAgentsStore.setState({
      agents: [{ ...AGENT, id: "worker", projectId: "relay", workerKey: "k" }],
    });
    const { container } = render(
      <>
        <UnaskedPostingLine agentId="worker" />
        <UnaskedPostingLine agentId="gone" />
        <UnaskedPostingLine agentId={null} />
      </>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
