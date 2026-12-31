import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../acp/agentRunner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../acp/agentRunner")>()),
  findAgentPrograms: vi.fn((names: string[]) => Promise.resolve(names.map(() => null))),
}));
const git = vi.hoisted(() => ({ projectRepos: vi.fn() }));
vi.mock("../acp/workerFolder", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../acp/workerFolder")>()),
  ...git,
}));
const starts = vi.hoisted(() => ({ startFromBox: vi.fn(), cancelBoxStart: vi.fn() }));
vi.mock("./startFromBox", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./startFromBox")>();
  starts.cancelBoxStart.mockImplementation(actual.cancelBoxStart);
  return { ...actual, ...starts };
});
vi.mock("../../../shared/toast", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));
vi.mock("../../conversations/api/useConversation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../conversations/api/useConversation")>()),
  useConversation: () => ({ data: { id: "conv-1", title: "incidents" } }),
}));
vi.mock("../../workspaces/api/useMyServers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../workspaces/api/useMyServers")>()),
  useMyServers: () => ({ data: [{ id: "ws-1", name: "Acme" }] }),
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { renderWithProviders } from "../../../test/utils";
import { useDraftStore } from "../../messages/state/useDraftStore";
import { makeProject } from "../../projects/__fixtures__/projects";
import type { AgentTeam } from "../../projects/state/projectTeam";
import { useProjectsStore, type Project } from "../../projects/state/useProjectsStore";
import { AgentSession } from "../acp/agentSession";
import type { ProjectRepo } from "../acp/workerFolder";
import { AskAgentHost } from "../components/sessions/AskAgentDialogs";
import { useAgentProgramsStore } from "../state/useAgentProgramsStore";
import { useRunningAgentSessionsStore } from "../state/useAgentSessionsStore";
import { resetAskAgent } from "../state/useAskAgentStore";
import { useConnectedAgentsStore } from "../state/useConnectedAgentsStore";
import { useStartAgentSessionStore } from "../state/useStartAgentSessionStore";
import { makeProfile, makeTeam } from "./__fixtures__/leadBox";
import { LeadBox } from "./LeadBox";
import { useLeadBoxStore, useLeadStartStore } from "./useLeadBoxStore";

const CLAUDE = makeProfile("p1", "Claude Code");
const CODEX = makeProfile("p2", "Codex");
const HERE = { "ws-1": { all: false, channelIds: ["conv-1"] } };

function repo(name: string, uncommitted = 0, branch = "master"): ProjectRepo {
  return { repo: name, branch, uncommitted };
}

function setProject(team: Partial<AgentTeam> = {}, local: Partial<Project["local"]> = {}) {
  const teams = { on: true, teams: [makeTeam("t1", "Backend", team)] };
  useProjectsStore.setState({
    projects: [
      makeProject("relay", "Relay", HERE, {
        folder: "/home/a/relay",
        agentsRead: true,
        teams,
        ...local,
      }),
    ],
  });
}

const box = () => useLeadBoxStore.getState().boxes["conv-1"];
const task = () => screen.getByRole("textbox", { name: "Task for a new lead in Backend" });
const startButton = () => screen.getByRole("button", { name: "Start lead" });

/** Shows the box, addressed to Backend with `text`, in the channel or in a thread of it. */
function show(text = "fix the build", rootMessageId: string | null = null) {
  useLeadBoxStore.getState().open("conv-1", { projectId: "relay", teamId: "t1" }, text);
  const onHandBack = vi.fn();
  const pageKeys = vi.fn();
  const view = renderWithProviders(
    <div onKeyDown={pageKeys}>
      <LeadBox
        workspaceId="ws-1"
        conversationId="conv-1"
        textKey="conv-1"
        rootMessageId={rootMessageId}
        onHandBack={onHandBack}
      />
      <AskAgentHost />
    </div>,
  );
  return { user: userEvent.setup(), onHandBack, pageKeys, ...view };
}

/** Makes the folder's check wait until the returned function answers it. */
function holdCheck() {
  let answer: (repos: ProjectRepo[]) => void = () => {};
  let fail: (error: Error) => void = () => {};
  git.projectRepos.mockReturnValue(
    new Promise((resolve, reject) => {
      answer = resolve;
      fail = reject;
    }),
  );
  return {
    answer: (repos: ProjectRepo[]) => act(async () => answer(repos)),
    fail: (message: string) => act(async () => fail(new Error(message))),
  };
}

beforeEach(() => {
  git.projectRepos.mockReset().mockResolvedValue([repo("")]);
  useAgentProgramsStore.setState({ profiles: [CLAUDE, CODEX] });
  useConnectedAgentsStore.setState({ agents: [] });
  setProject();
});

afterEach(() => {
  act(() => {
    useLeadBoxStore.setState({ boxes: {} });
    useLeadStartStore.setState({ starts: {} });
    useDraftStore.setState({ drafts: {} });
    useStartAgentSessionStore.getState().close();
    useRunningAgentSessionsStore.setState({
      sessions: {},
      projectIds: {},
      fillComposer: {},
      leadInstructions: {},
    });
    useProjectsStore.setState({ projects: [] });
    useShellStore.getState().reset();
    resetAskAgent();
  });
  vi.clearAllMocks();
});

describe("the lead box", () => {
  it("names the team, says nothing is posted, and takes the focus", async () => {
    show();
    expect(screen.getByRole("form", { name: "New lead in Backend" })).toHaveTextContent("Relay");
    expect(task()).toHaveFocus();
    expect(task()).toHaveValue("fix the build");
    expect(task()).toHaveAttribute("placeholder", "What should it do?");
    expect(task()).toHaveAccessibleDescription(
      "Goes only to the lead. Nothing is posted in #incidents.",
    );
    expect(task()).toHaveAttribute("data-composer-input");
    expect(screen.getByText("New lead in Backend. Nothing is posted.")).toHaveAttribute(
      "role",
      "status",
    );
    expect(await screen.findByText(/^new branch from/)).toHaveTextContent("new branch from master");
    expect(screen.getByText("Gets a link to #incidents.")).toBeInTheDocument();
    expect(screen.getByText(/^RIM doesn't sandbox this agent\./)).toBeInTheDocument();
    expect(screen.queryByText(/instructions/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says in a thread that the replies can't be read", async () => {
    show("fix it", "root-1");
    expect(
      screen.getByText(
        "Gets a link to this thread's first message. It can't read the replies yet.",
      ),
    ).toBeInTheDocument();
    expect(task()).toHaveAttribute("data-thread-composer-input");
    expect(task()).not.toHaveAttribute("data-composer-input");
    await screen.findByText(/^new branch from/);
    await userEvent.setup().keyboard("{Enter}");
    expect(starts.startFromBox).toHaveBeenCalledWith(
      "conv-1",
      expect.objectContaining({ subject: expect.objectContaining({ messageId: "root-1" }) }),
    );
  });

  it("shows invisible characters in the names", () => {
    setProject({ name: "Back\u202Eend" });
    show();
    expect(
      screen.getByRole("textbox", { name: "Task for a new lead in Back⟦U+202E⟧end" }),
    ).toBeInTheDocument();
  });

  it("starts on Enter, once, and adds a line on Shift+Enter", async () => {
    const { user } = show("fix");
    await screen.findByText(/^new branch from/);
    await user.keyboard("{Shift>}{Enter}{/Shift}it");
    expect(box()?.text).toBe("fix\nit");
    fireEvent.keyDown(task(), { key: "Enter", isComposing: true });
    fireEvent.keyDown(task(), { key: "Enter", repeat: true });
    expect(starts.startFromBox).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(starts.startFromBox).toHaveBeenCalledExactlyOnceWith("conv-1", {
      profile: CLAUDE,
      repos: undefined,
      subject: {
        workspaceId: "ws-1",
        conversationId: "conv-1",
        messageId: null,
        channelName: "incidents",
        workspaceName: "Acme",
      },
    });
    expect(useDraftStore.getState().drafts).toEqual({});
  });

  it("starts nothing without a task", async () => {
    const { user } = show("  ");
    await screen.findByText(/^new branch from/);
    expect(startButton()).toBeDisabled();
    await user.keyboard("{Enter}");
    expect(starts.startFromBox).not.toHaveBeenCalled();
  });

  describe("the agent", () => {
    it("is the box's, else the project's, else the first that can start", async () => {
      useConnectedAgentsStore.setState({
        agents: [
          {
            id: CLAUDE.agentId,
            name: "Claude Code",
            tokenHash: "h",
            pairedAt: "",
            grants: {},
            pluginApprovals: {},
            commandApprovals: [],
            paused: true,
          },
        ],
      });
      const { user, unmount } = show();
      const select = () => screen.getByRole("combobox", { name: "Agent" });
      expect(select()).toHaveValue("p2");
      expect(
        screen.getByRole("option", {
          name: "Claude Code (Paused. Resume it in Settings › Agents.)",
        }),
      ).toBeDisabled();
      unmount();

      act(() => {
        useConnectedAgentsStore.setState({ agents: [] });
        setProject({}, { profileId: "p2" });
      });
      show();
      expect(select()).toHaveValue("p2");
      await user.selectOptions(select(), "p1");
      expect(box()?.profileId).toBe("p1");
      expect(select()).toHaveValue("p1");
    });

    it("leads to Settings > Agents when there is none", async () => {
      useAgentProgramsStore.setState({ profiles: [] });
      const { user } = show();
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Add an agent program in Settings > Agents first",
      );
      expect(startButton()).toBeDisabled();
      await user.click(screen.getByRole("button", { name: "Open Settings > Agents" }));
      expect(useShellStore.getState().mainSurface).toEqual({ kind: "settings", tab: "agents" });
    });
  });

  describe("the project's folder", () => {
    it.each([
      [[repo("", 0, "HEAD")], "new branch from the commit checked out"],
      [[repo("api"), repo("web")], "new branch in each of its 2 repositories"],
    ])("says what the lead starts from", async (repos, sentence) => {
      git.projectRepos.mockResolvedValue(repos);
      show();
      expect(await screen.findByText(/^new branch/)).toHaveTextContent(sentence);
    });

    it("warns of uncommitted files and starts on Enter all the same", async () => {
      git.projectRepos.mockResolvedValue([repo("", 2)]);
      const { user } = show();
      expect(await screen.findByText(/have uncommitted changes/)).toBeInTheDocument();
      await user.keyboard("{Enter}");
      expect(starts.startFromBox).toHaveBeenCalledTimes(1);
    });

    it("starts once it was read, for an Enter pressed before, with the text as it is then", async () => {
      const check = holdCheck();
      const { user } = show();
      expect(screen.getByText("Checking the project's folder…")).toHaveAttribute("role", "status");
      await user.keyboard("{Enter}");
      expect(starts.startFromBox).not.toHaveBeenCalled();
      await user.type(task(), " now");
      await user.selectOptions(screen.getByRole("combobox", { name: "Agent" }), "p2");
      await check.answer([repo("")]);
      expect(starts.startFromBox).toHaveBeenCalledExactlyOnceWith(
        "conv-1",
        expect.objectContaining({ profile: CODEX }),
      );
      expect(box()?.text).toBe("fix the build now");
    });

    it("forgets that Enter when files turn out uncommitted, and starts on the next", async () => {
      const check = holdCheck();
      const { user } = show();
      await user.keyboard("{Enter}");
      await check.answer([repo("", 1)]);
      expect(screen.getByText(/has uncommitted changes/)).toBeInTheDocument();
      expect(screen.getByText(/^The lead hasn't started\./)).toBeInTheDocument();
      expect(starts.startFromBox).not.toHaveBeenCalled();
      await user.keyboard("{Enter}");
      expect(starts.startFromBox).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(/^The lead hasn't started\./)).toBeNull();
    });

    it("forgets that Enter with Cancel", async () => {
      const check = holdCheck();
      const { user } = show();
      await user.keyboard("{Enter}");
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      await check.answer([repo("")]);
      expect(starts.startFromBox).not.toHaveBeenCalled();
      expect(box()?.text).toBe("fix the build");
    });

    it("says why it could not be read, and reads it again", async () => {
      const check = holdCheck();
      const { user } = show();
      await user.keyboard("{Enter}");
      await check.fail("Git is not installed.");
      expect(screen.getByRole("alert")).toHaveTextContent("Git is not installed.");
      expect(startButton()).toBeDisabled();
      git.projectRepos.mockResolvedValue([repo("")]);
      await user.click(screen.getByRole("button", { name: "Check again" }));
      expect(await screen.findByText(/^new branch from/)).toBeInTheDocument();
      expect(starts.startFromBox).not.toHaveBeenCalled();
      expect(startButton()).toBeEnabled();
    });

    it("says when the project has none", () => {
      setProject({}, { folder: null });
      show();
      expect(screen.getByRole("alert")).toHaveTextContent(
        "The project has no folder. Choose one in its settings.",
      );
      expect(startButton()).toBeDisabled();
      expect(git.projectRepos).not.toHaveBeenCalled();
    });

    it("lets the start dialog choose among more than 20 repositories, and sends nothing", async () => {
      git.projectRepos.mockResolvedValue(Array.from({ length: 21 }, (_, i) => repo(`r${i}`)));
      setProject({ leadInstructions: "Small steps." });
      const { user } = show();
      expect(await screen.findByText(/holds 21 repositories/)).toBeInTheDocument();
      await user.keyboard("{Enter}");
      expect(starts.startFromBox).not.toHaveBeenCalled();
      const { open, start, onStarted } = useStartAgentSessionStore.getState();
      expect(open).toBe(true);
      expect(start).toEqual({
        projectId: "relay",
        teamId: "t1",
        profileId: "p1",
        folder: null,
        lead: true,
      });
      expect(box()?.text).toBe("fix the build");
      act(() => {
        useRunningAgentSessionsStore.setState({ leadInstructions: { "lead-1": null } });
        onStarted?.("lead-1");
      });
      expect(useRunningAgentSessionsStore.getState().fillComposer).toEqual({
        "lead-1": "fix the build",
      });
      expect(useRunningAgentSessionsStore.getState().leadInstructions).toEqual({ "lead-1": null });
      expect(box()).toBeUndefined();
      expect(useDraftStore.getState().drafts).toEqual({});
    });
  });

  it("offers to let the project's agents read the channel", async () => {
    setProject({}, { agentsRead: false });
    const { user } = show();
    expect(
      screen.getByText("Relay's agents can't read #incidents. The lead gets only your text."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Let them read #incidents…" }));
    expect(
      screen.getByRole("dialog", { name: /^The lead can't read #incidents yet/ }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Let them read #incidents" }));
    expect(useProjectsStore.getState().projects[0].local.agentsRead).toBe(true);
    expect(useConnectedAgentsStore.getState().agents).toEqual([]);
    expect(screen.getByText("Gets a link to #incidents.")).toBeInTheDocument();
  });

  it("counts the agents that already run in the project", () => {
    const session = new AgentSession();
    vi.spyOn(session, "status", "get").mockReturnValue("ready");
    useRunningAgentSessionsStore.setState({
      sessions: { k1: session },
      projectIds: { k1: "relay" },
    });
    show();
    expect(screen.getByText("1 agent already runs in this project.")).toBeInTheDocument();
  });

  it("shows the team's instructions folded, to change for this lead only", async () => {
    setProject({ leadInstructions: "Small steps." });
    const { user } = show();
    const unchanged = "Backend's instructions go with the task.";
    expect(screen.getByText(unchanged)).toBeInTheDocument();
    const fold = screen.getByRole("button", { name: "Read or change" });
    expect(fold).toHaveAttribute("aria-expanded", "false");
    await user.click(fold);
    expect(fold).toHaveAttribute("aria-expanded", "true");
    const field = screen.getByRole("textbox", { name: "Instructions for this lead" });
    expect(field).toHaveValue("Small steps.");
    expect(field).toHaveAttribute("maxlength", "4000");
    await user.type(field, " Ask first.");
    expect(box()?.instructions).toBe("Small steps. Ask first.");
    expect(useProjectsStore.getState().projects[0].local.teams.teams[0].leadInstructions).toBe(
      "Small steps.",
    );
    expect(screen.queryByText(unchanged)).toBeNull();
    expect(
      screen.getByText("Your changed instructions go with the task, for this lead only."),
    ).toBeInTheDocument();
    await user.clear(field);
    expect(screen.getByText("This lead gets no instructions.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Use the team's" }));
    expect(box()?.instructions).toBeNull();
    expect(field).toHaveValue("Small steps.");
  });

  it("says the instructions go after a command of the agent", async () => {
    setProject({ leadInstructions: "Small steps." });
    const { user } = show("/compact");
    expect(
      screen.getByText("Backend's instructions go with the message after this command."),
    ).toBeInTheDocument();
    await user.type(task(), "{Backspace>8/}fix it");
    expect(screen.getByText("Backend's instructions go with the task.")).toBeInTheDocument();
  });

  it("starts nothing for a team that is gone, and gives the text back", async () => {
    setProject({}, { teams: { on: true, teams: [] } });
    const { user } = show();
    expect(screen.getByRole("alert")).toHaveTextContent("This team is no longer there.");
    expect(startButton()).toBeDisabled();
    await user.keyboard("{Enter}{Escape}");
    expect(starts.startFromBox).not.toHaveBeenCalled();
    expect(useDraftStore.getState().drafts).toEqual({ "conv-1": "fix the build" });
  });

  describe("leaving it", () => {
    it.each([
      ["Escape", (user) => user.keyboard("{Escape}")],
      [
        "the X button",
        (user) => user.click(screen.getByRole("button", { name: "Back to writing in #incidents" })),
      ],
    ] satisfies [string, (user: ReturnType<typeof userEvent.setup>) => Promise<void>][])(
      "with %s puts the text in the message box, unsent",
      async (_way, leave) => {
        const { user, onHandBack, pageKeys } = show("/deploy @ops");
        await user.type(task(), " now");
        expect(useDraftStore.getState().drafts).toEqual({});
        pageKeys.mockClear();
        await leave(user);
        expect(useDraftStore.getState().drafts).toEqual({ "conv-1": "/deploy @ops now" });
        expect(box()).toBeUndefined();
        expect(onHandBack).toHaveBeenCalled();
        expect(pageKeys).not.toHaveBeenCalledWith(expect.objectContaining({ key: "Escape" }));
      },
    );

    it("forgets an Enter that waits for the folder", async () => {
      const check = holdCheck();
      const { user } = show();
      await user.keyboard("{Enter}{Escape}");
      await check.answer([repo("")]);
      expect(starts.startFromBox).not.toHaveBeenCalled();
      expect(box()).toBeUndefined();
    });

    it("saves no draft when it only goes from the screen", () => {
      const { unmount } = show();
      unmount();
      expect(useDraftStore.getState().drafts).toEqual({});
      expect(box()?.text).toBe("fix the build");
    });
  });

  describe("while the lead starts", () => {
    it("is busy, and Escape or Cancel cancels the start and stays", async () => {
      const { user, onHandBack } = show();
      act(() => useLeadStartStore.setState({ starts: { "conv-1": { state: "starting" } } }));
      expect(startButton()).toBeDisabled();
      await user.keyboard("{Enter}");
      expect(starts.startFromBox).not.toHaveBeenCalled();
      await user.keyboard("{Escape}");
      expect(starts.cancelBoxStart).toHaveBeenCalledExactlyOnceWith("conv-1");
      expect(box()?.text).toBe("fix the build");
      expect(onHandBack).not.toHaveBeenCalled();
      act(() => useLeadStartStore.setState({ starts: { "conv-1": { state: "starting" } } }));
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      expect(starts.cancelBoxStart).toHaveBeenCalledTimes(2);
      expect(task()).toHaveFocus();
      expect(useDraftStore.getState().drafts).toEqual({});
    });

    it("cancels the start when the box is left", async () => {
      const { user } = show();
      act(() => useLeadStartStore.setState({ starts: { "conv-1": { state: "starting" } } }));
      await user.click(screen.getByRole("button", { name: "Back to writing in #incidents" }));
      expect(starts.cancelBoxStart).toHaveBeenCalledWith("conv-1");
      expect(box()).toBeUndefined();
    });
  });

  it("says why the last start failed, and opens its session", async () => {
    const { user } = show();
    act(() =>
      useLeadStartStore.setState({
        starts: { "conv-1": { state: "failed", message: "No commits.", sessionKey: null } },
      }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent("No commits.");
    expect(screen.queryByRole("button", { name: "Open its session" })).toBeNull();
    act(() =>
      useLeadStartStore.setState({
        starts: { "conv-1": { state: "failed", message: "It ended.", sessionKey: "k1" } },
      }),
    );
    await user.click(screen.getByRole("button", { name: "Open its session" }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key: "k1" });
    await waitFor(() => expect(startButton()).toBeEnabled());
  });
});
