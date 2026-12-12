import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useConnectedAgentsStore } from "../../agents/state/useConnectedAgentsStore";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import { markSaidHello } from "../saidHello";
import { boxKind } from "./registry";
import { GettingStartedBody, GettingStartedGate } from "./GettingStartedBox";

const run = vi.hoisted(() => vi.fn());
vi.mock("../../commands/runtime/runFromClick", () => ({
  runCommandFromClick: (...args: unknown[]) => run(...args),
}));

const facts = vi.hoisted(() => ({
  desktop: false,
  moderator: false,
  projects: false,
  searchKeystroke: null as string | null,
  servers: undefined as { id: string; name: string; owner: { id: string } | null }[] | undefined,
  invites: [] as unknown[],
  link: { enabled: false } as { enabled: boolean } | undefined,
  members: [{ userId: "me" }] as unknown[],
  blocked: null as string | null,
}));
vi.mock("../../commands/hooks/useKeybindLabel", () => ({
  useKeybindLabel: () => facts.searchKeystroke,
}));
vi.mock("../../agent/agentAvailability", () => ({
  agentAvailable: () => facts.desktop,
  commandOfferedHere: (id: string) => id === "workspace.open_projects" && facts.projects,
}));
vi.mock("../../bots/availability", () => ({ useCanManageBots: () => facts.moderator }));
vi.mock("../../workspaces/api/useMyServers", () => ({
  useMyServers: () => ({ data: facts.servers, isPending: facts.servers === undefined }),
}));
vi.mock("../../settings/api/useWorkspaceInvites", () => ({
  useWorkspaceInvites: () => ({ data: { pages: [{ items: facts.invites }] }, isPending: false }),
}));
vi.mock("../../workspaces/api/publicJoinLink", () => ({
  usePublicJoinLink: () => ({ data: facts.link }),
}));
vi.mock("../../workspaces/api/useServerMembers", () => ({
  useServerMembers: () => ({ data: facts.members, isPending: false }),
}));
vi.mock("../../workspaces/hooks/useWorkspaceCreationLimit", () => ({
  useWorkspaceCreationLimit: () => ({ limit: null, blocked: facts.blocked }),
}));

const OWNED = { id: "ws-1", name: "Northstar", owner: { id: "me" } };
const JOINED = { id: "ws-2", name: "Harbor", owner: { id: "other" } };

function stepTitles(): string[] {
  const list = screen.getByRole("list", { name: "Getting started" });
  return within(list)
    .getAllByRole("listitem")
    .map((row) => row.querySelector("div > span")!.textContent!);
}

function stepDone(title: string): string | null {
  return screen.getByText(title).closest("li")!.getAttribute("data-done");
}

describe("the Getting started box", () => {
  beforeEach(() => {
    run.mockReset();
    localStorage.clear();
    facts.desktop = false;
    facts.moderator = false;
    facts.projects = false;
    facts.searchKeystroke = null;
    facts.servers = [];
    facts.invites = [];
    facts.link = { enabled: false };
    facts.members = [{ userId: "me" }];
    facts.blocked = null;
    useAuthStore.setState({ session: { userId: "me" } });
    useWorkspaceStore.setState({ workspaceId: "ws-1" });
    useConnectedAgentsStore.setState({ agents: [] });
  });

  it("is the first kind, one per Home, with no settings", () => {
    const kind = boxKind("start")!;
    expect(kind.name).toBe("Getting started");
    expect(kind.multiple).toBe(false);
    expect(kind.settingsReadable).toBeUndefined();
    expect(kind.unavailableReason()).toBeNull();
  });

  it("offers to create a workspace to someone with none, and counts 0 of 2", async () => {
    const user = userEvent.setup();
    render(<GettingStartedBody />);
    expect(screen.getByText("0 of 2 done")).toBeInTheDocument();
    expect(stepTitles()).toEqual(["Your workspace", "Say hello"]);
    expect(stepDone("Your workspace")).toBe("false");
    await user.click(screen.getByRole("button", { name: "Create a workspace" }));
    expect(run).toHaveBeenCalledWith("workspace.add");
  });

  it("says when probation blocks creating a workspace and offers no button", () => {
    facts.blocked = "New accounts can create workspaces after 4 hours";
    render(<GettingStartedBody />);
    expect(screen.getByText("New accounts can create workspaces after 4 hours")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Create a workspace" })).not.toBeInTheDocument();
  });

  it("ticks Your workspace for someone who joined one, by name, and leaves out the invite step", () => {
    facts.servers = [JOINED];
    render(<GettingStartedBody />);
    expect(stepTitles()).toEqual(["You're in Harbor", "Say hello"]);
    expect(stepDone("You're in Harbor")).toBe("true");
    expect(screen.getByText("1 of 2 done")).toBeInTheDocument();
  });

  it("counts 3 steps for an owner and offers Invite people until someone is invited", async () => {
    facts.servers = [OWNED];
    const user = userEvent.setup();
    render(<GettingStartedBody />);
    expect(screen.getByText("1 of 3 done")).toBeInTheDocument();
    expect(stepTitles()).toEqual(["You created Northstar", "Invite your team", "Say hello"]);
    expect(stepDone("Invite your team")).toBe("false");
    await user.click(screen.getByRole("button", { name: "Invite people" }));
    expect(run).toHaveBeenCalledWith("admin.invite_member", { server_id: "ws-1" });
  });

  it.each([
    ["an invite", () => (facts.invites = [{ id: "i-1" }])],
    ["an enabled public link", () => (facts.link = { enabled: true })],
    ["a second member", () => (facts.members = [{ userId: "me" }, { userId: "you" }])],
  ])("ticks Invite your team on %s", (_name, set) => {
    facts.servers = [OWNED];
    set();
    render(<GettingStartedBody />);
    expect(stepDone("Invite your team")).toBe("true");
    expect(screen.getByText("2 of 3 done")).toBeInTheDocument();
  });

  it("ticks Say hello once the account has sent a message", () => {
    facts.servers = [JOINED];
    markSaidHello("me");
    render(<GettingStartedBody />);
    expect(stepDone("Say hello")).toBe("true");
    expect(screen.getByText("2 of 2 done")).toBeInTheDocument();
  });

  it("keeps Say hello per account", () => {
    markSaidHello("someone-else");
    render(<GettingStartedBody />);
    expect(stepDone("Say hello")).toBe("false");
  });

  it("shows the optional agent panel on desktop only, outside the count", async () => {
    const { unmount } = render(<GettingStartedBody />);
    expect(screen.queryByRole("group", { name: "Optional" })).not.toBeInTheDocument();
    unmount();
    facts.desktop = true;
    const user = userEvent.setup();
    render(<GettingStartedBody />);
    expect(screen.getByRole("group", { name: "Optional" })).toBeInTheDocument();
    expect(screen.getByText("0 of 2 done")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Set up an agent" }));
    expect(run).toHaveBeenCalledWith("agents.connect_agent");
  });

  it("marks the agent panel done once an agent has been seen", () => {
    facts.desktop = true;
    useConnectedAgentsStore.setState({
      agents: [{ id: "a", lastSeenAt: "2026-12-01T10:00:00Z" }] as never,
    });
    render(<GettingStartedBody />);
    expect(screen.getByText("Your agent is connected")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Set up an agent" })).not.toBeInTheDocument();
  });

  it("folds the rest under More to try, with the projects, bot and assistant rows where they apply", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<GettingStartedBody />);
    const details = screen.getByText("More to try").closest("details")!;
    expect(details.open).toBe(false);
    const rows = () =>
      within(screen.getByRole("list", { name: "More to try", hidden: true }))
        .getAllByRole("listitem", { hidden: true })
        .map((row) => row.querySelector("span")!.textContent!);
    expect(rows()).toEqual([
      "Search and run anything",
      "Catch up on Unreads",
      "Add a tool beside the conversation",
      "Make Home yours",
    ]);
    unmount();
    facts.moderator = true;
    facts.desktop = true;
    facts.projects = true;
    render(<GettingStartedBody />);
    expect(rows()).toEqual([
      "Search and run anything",
      "Catch up on Unreads",
      "Keep a piece of work together",
      "Add a tool beside the conversation",
      "Bring alerts into a channel",
      "Ask the assistant",
      "Make Home yours",
    ]);
    screen.getByText("More to try").closest("details")!.open = true;
    run.mockClear();
    await user.click(screen.getByText("Ask the assistant").closest("button")!);
    expect(run).toHaveBeenCalledWith("settings.open.agent");
    await user.click(screen.getByText("Keep a piece of work together").closest("button")!);
    expect(run).toHaveBeenCalledWith("workspace.open_projects");
  });

  it("shows the search keystroke in the hint, the default until one is bound", () => {
    const { unmount } = render(<GettingStartedBody />);
    expect(screen.getByText(/One box for messages, channels and commands/).textContent).toBe(
      "One box for messages, channels and commands (Ctrl+Shift+F)",
    );
    unmount();
    facts.searchKeystroke = "Ctrl+J";
    render(<GettingStartedBody />);
    expect(screen.getByText(/One box for messages, channels and commands/).textContent).toBe(
      "One box for messages, channels and commands (Ctrl+J)",
    );
  });

  it("offers I'm done with this only where the box can be removed, saying where it went", async () => {
    const onDone = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<GettingStartedBody />);
    expect(screen.queryByRole("button", { name: "I'm done with this" })).not.toBeInTheDocument();
    rerender(<GettingStartedBody onDone={onDone} />);
    const button = screen.getByRole("button", { name: "I'm done with this" });
    expect(button).toHaveAttribute("title", "Hidden. Edit Home brings it back.");
    await user.click(button);
    expect(onDone).toHaveBeenCalledOnce();
  });

  describe("the gate", () => {
    it("shows the box while a step is left", () => {
      facts.servers = [JOINED];
      render(<GettingStartedGate>frame</GettingStartedGate>);
      expect(screen.getByText("frame")).toBeInTheDocument();
    });

    it("shows nothing while the workspaces load", () => {
      facts.servers = undefined;
      render(<GettingStartedGate>frame</GettingStartedGate>);
      expect(screen.queryByText("frame")).not.toBeInTheDocument();
    });

    it("shows nothing once every counted step is done", () => {
      facts.servers = [JOINED];
      markSaidHello("me");
      render(<GettingStartedGate>frame</GettingStartedGate>);
      expect(screen.queryByText("frame")).not.toBeInTheDocument();
    });
  });
});
