import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ fetchChannels: vi.fn() }));
vi.mock("../../conversations/api/useChannels", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../conversations/api/useChannels")>()),
  fetchChannels: mocks.fetchChannels,
}));
vi.mock("../../workspaces/api/useMyServers", () => ({
  useMyServers: () => ({
    data: [{ id: "w1", name: "Alpha" }],
    isPending: false,
    isError: false,
    isSuccess: true,
  }),
}));
vi.mock("../../plugins/api/usePluginList", () => ({
  useInstalledPlugins: () => ({ data: [] }),
}));

import { makeProject } from "../../projects/__fixtures__/projects";
import { useProjectsStore } from "../../projects/state/useProjectsStore";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";
import { AgentDetail } from "./AgentDetail";

const AGENT: ConnectedAgent = {
  id: "agent-1",
  name: "Claude Code",
  tokenHash: "hash",
  pairedAt: "2026-12-10T10:00:00.000Z",
  grants: { w1: { all: false, channelIds: ["c1", "secret"] } },
  pluginApprovals: {},
  commandApprovals: [],
  projectId: null,
};

const channel = (id: string, title: string, encryptedAt: string | null = null) => ({
  id,
  title,
  isPrivate: false,
  encryptedAt,
});

function Detail() {
  const agent = useConnectedAgentsStore((s) => s.agents[0]);
  return (
    <AgentDetail agent={agent} channelName={(_workspace, id) => (id === "c1" ? "dev" : null)} />
  );
}

function show(agent: ConnectedAgent) {
  useConnectedAgentsStore.setState({ agents: [agent] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Detail />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const CHOOSE = { name: "Choose where it posts…" };

describe("where an agent posts, in its detail", () => {
  beforeEach(() => {
    mocks.fetchChannels.mockReset().mockResolvedValue({
      items: [channel("c1", "dev"), channel("c2", "ops"), channel("secret", "vault", "2026-01-01")],
      pageInfo: { hasNext: false, hasPrev: false },
    });
    useProjectsStore.setState({ projects: [] });
  });

  it("lets it post in a channel it can read, after asking, and says so", async () => {
    const user = show(AGENT);
    expect(screen.getByText("Nowhere: it asks you before every message.")).toBeInTheDocument();
    expect(screen.getByText("Sending a message")).toBeInTheDocument();
    await user.click(screen.getByRole("button", CHOOSE));
    const dialog = screen.getByRole("dialog", {
      name: "Where can Claude Code post without asking?",
    });
    await user.click(within(dialog).getByRole("radio", { name: /in the channels I choose/ }));
    // Neither a channel it can't read nor an encrypted one is offered.
    expect(await within(dialog).findAllByRole("checkbox")).toHaveLength(1);
    await user.click(within(dialog).getByRole("checkbox", { name: "#dev" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await user.click(screen.getByRole("button", { name: "Let it post" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(useConnectedAgentsStore.getState().agents[0].posting).toEqual({
      kind: "chosen",
      channels: { w1: ["c1"] },
    });
    expect(screen.getByText("Posts without asking in #dev.")).toBeInTheDocument();
    expect(screen.getByText("Sending a message anywhere else")).toBeInTheDocument();
  });

  it("needs a channel to read first", () => {
    show({ ...AGENT, grants: {} });
    expect(
      screen.getByText("Let it read a channel first. It can only post where it can read."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", CHOOSE)).not.toBeInTheDocument();
  });

  it("offers nothing for a project's agent, whose project says it", () => {
    useProjectsStore.setState({
      projects: [
        makeProject("relay", "Relay", AGENT.grants, {
          agentsRead: true,
          posting: { kind: "all" },
          identities: { p1: { agentId: "agent-1", token: "rimagent_fake" } },
        }),
      ],
    });
    show({ ...AGENT, projectId: "relay" });
    expect(screen.queryByText("Posts without asking")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", CHOOSE)).not.toBeInTheDocument();
    expect(screen.getByText("Sending a message anywhere else")).toBeInTheDocument();
  });
});
