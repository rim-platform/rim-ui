import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../acp/agentRunner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../acp/agentRunner")>()),
  findAgentPrograms: vi.fn((names: string[]) => Promise.resolve(names.map(() => null))),
}));
vi.mock("../../../../shared/toast", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));
const git = vi.hoisted(() => ({ projectRepos: vi.fn() }));
vi.mock("../../acp/workerFolder", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../acp/workerFolder")>()),
  ...git,
}));
const lead = vi.hoisted(() => ({ start: vi.fn() }));
vi.mock("../../../projects/runtime/agentTeam", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../projects/runtime/agentTeam")>()),
  startLeadSession: lead.start,
}));
const sessions = vi.hoisted(() => ({ start: vi.fn() }));
vi.mock("../../state/useAgentSessionsStore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/useAgentSessionsStore")>()),
  startAgentSession: sessions.start,
}));

import { toast } from "../../../../shared/toast";
import { useShellStore } from "../../../../shell/state/useShellStore";
import { renderWithProviders } from "../../../../test/utils";
import { makeProject } from "../../../projects/__fixtures__/projects";
import type { AgentTeam } from "../../../projects/state/projectTeam";
import { useProjectsStore } from "../../../projects/state/useProjectsStore";
import { AgentSession } from "../../acp/agentSession";
import type { ProjectRepo } from "../../acp/workerFolder";
import { useAgentProgramsStore, type AgentProgramProfile } from "../../state/useAgentProgramsStore";
import { useRunningAgentSessionsStore } from "../../state/useAgentSessionsStore";
import { useStartAgentSessionStore } from "../../state/useStartAgentSessionStore";
import { StartAgentSessionDialogHost } from "./StartAgentSessionDialog";

const PROFILE: AgentProgramProfile = {
  id: "p1",
  name: "Fake Agent",
  program: "/usr/bin/fake-agent",
  resolvedProgram: "/usr/bin/fake-agent",
  args: [],
  defaultFolder: "/home/a/default",
  presetId: null,
  agentId: "a1",
  token: "rimagent_lead-dialog-0123456789abcdefghijklmnopqr",
  addedAt: "2026-11-10T10:00:00.000Z",
};
const REVIEWER: AgentProgramProfile = { ...PROFILE, id: "p2", name: "Reviewer", agentId: "a2" };

function makeTeam(id: string, name: string, fields: Partial<AgentTeam> = {}): AgentTeam {
  return {
    id,
    name,
    programs: {},
    maxWorkers: 3,
    reportChannel: null,
    leadInstructions: "",
    workerInstructions: "",
    ...fields,
  };
}

const BACKEND = makeTeam("t1", "Backend", {
  programs: {
    p1: { models: "any", defaultModel: null },
    p2: { models: "any", defaultModel: null },
  },
  maxWorkers: 2,
});
const DOCS = makeTeam("t2", "Docs");

function setProject(on: boolean, teams: AgentTeam[]) {
  useProjectsStore.setState({
    projects: [makeProject("a", "Relay", {}, { folder: "/home/a/relay", teams: { on, teams } })],
  });
}

/** A live lead session of the team `teamId` in the project. */
function runningLead(key: string, teamId: string) {
  const session = new AgentSession();
  vi.spyOn(session, "status", "get").mockReturnValue("ready");
  useRunningAgentSessionsStore.setState((state) => ({
    sessions: { ...state.sessions, [key]: session },
    teams: { ...state.teams, [key]: { role: "lead", teamId, folder: null } },
    projectIds: { ...state.projectIds, [key]: "a" },
  }));
}

function show(teamId: string | null = null) {
  useStartAgentSessionStore
    .getState()
    .showFor({ projectId: "a", profileId: null, folder: "/home/a/relay", teamId });
  renderWithProviders(<StartAgentSessionDialogHost />);
  return userEvent.setup();
}

/** One repository of a project's folder, on master. */
function repo(name: string, uncommitted = 0, branch = "master"): ProjectRepo {
  return { repo: name, branch, uncommitted };
}

/** `count` repositories, `repo-01` and on. */
function manyRepos(count: number): ProjectRepo[] {
  return Array.from({ length: count }, (_, index) =>
    repo(`repo-${String(index + 1).padStart(2, "0")}`),
  );
}

/** Starts the lead once the project's folder was checked. */
async function startLead(user: ReturnType<typeof userEvent.setup>) {
  const button = screen.getByRole("button", { name: "Start lead" });
  await waitFor(() => expect(button).toBeEnabled());
  await user.click(button);
}

const leadBox = () => screen.queryByRole("checkbox", { name: "Lead a team" });
const LEAD_NAME = "What it leads (optional)";
const teamSelect = () => screen.getByRole("combobox", { name: "Team" });

describe("starting a lead from the start dialog", () => {
  beforeEach(() => {
    useAgentProgramsStore.setState({ profiles: [PROFILE, REVIEWER] });
    useShellStore.getState().reset();
    lead.start.mockReset();
    sessions.start.mockReset();
    git.projectRepos.mockReset().mockResolvedValue([repo("")]);
  });

  afterEach(() => {
    useStartAgentSessionStore.getState().close();
    useRunningAgentSessionsStore.setState({ sessions: {}, teams: {}, projectIds: {} });
    vi.mocked(toast.error).mockClear();
  });

  it("offers Lead a team only in a project with teams on and at least one team", () => {
    setProject(false, [BACKEND]);
    show();
    expect(leadBox()).not.toBeInTheDocument();
    cleanup();
    useStartAgentSessionStore.getState().close();
    setProject(true, []);
    show();
    expect(leadBox()).not.toBeInTheDocument();
  });

  it("starts unticked, and ticked with the team the dialog opened for", async () => {
    setProject(true, [BACKEND, DOCS]);
    const user = show();
    expect(leadBox()).not.toBeChecked();
    expect(screen.queryByRole("combobox", { name: "Team" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();
    await user.click(leadBox()!);
    expect(teamSelect()).toHaveDisplayValue("Backend");
    expect(screen.getByRole("button", { name: "Start lead" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /Folder/ })).not.toBeInTheDocument();
    expect(
      screen.getByText("Can start Fake Agent and Reviewer as workers, up to 2 at once."),
    ).toBeInTheDocument();
    cleanup();
    useStartAgentSessionStore.getState().close();

    show("t2");
    expect(leadBox()).toBeChecked();
    expect(teamSelect()).toHaveDisplayValue("Docs");
    expect(screen.getByText(/^Can't start any program as a worker yet\./)).toBeVisible();
  });

  it("keeps Lead a team ticked for the project picked when opened to lead", async () => {
    useProjectsStore.setState({
      projects: [
        makeProject("a", "Relay", {}, { teams: { on: true, teams: [BACKEND] } }),
        makeProject("b", "Site", {}, { teams: { on: true, teams: [DOCS] } }),
        makeProject("c", "Notes", {}),
      ],
    });
    useStartAgentSessionStore
      .getState()
      .showFor({ projectId: null, profileId: null, folder: null, teamId: null, lead: true });
    renderWithProviders(<StartAgentSessionDialogHost />);
    const user = userEvent.setup();
    expect(screen.getByText("Pick a project to lead one of its agent teams.")).toBeVisible();
    const project = screen.getByRole("combobox", { name: "Project" });
    await user.selectOptions(project, "Site");
    expect(leadBox()).toBeChecked();
    expect(teamSelect()).toHaveDisplayValue("Docs");
    await user.selectOptions(project, "Notes");
    expect(screen.getByText("Notes has no agent teams. Add one in its settings.")).toBeVisible();
  });

  it("offers every team, also one whose lead runs", async () => {
    setProject(true, [BACKEND, DOCS]);
    runningLead("k1", "t1");
    runningLead("k2", "t2");
    const user = show("t1");
    expect(leadBox()).toBeChecked();
    expect(leadBox()).toBeEnabled();
    expect(teamSelect()).toHaveDisplayValue("Backend");
    const options = within(teamSelect()).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["Backend", "Docs"]);
    for (const option of options) expect(option).toBeEnabled();
    lead.start.mockResolvedValue({ ok: true, value: "k3" });
    await startLead(user);
    expect(lead.start).toHaveBeenCalledTimes(1);
  });

  it("starts the lead of the chosen team and opens its session", async () => {
    setProject(true, [BACKEND, DOCS]);
    lead.start.mockResolvedValue({ ok: true, value: "lead-key" });
    const onStarted = vi.fn();
    useStartAgentSessionStore
      .getState()
      .showFor({ projectId: "a", profileId: "p2", folder: null, teamId: null }, onStarted);
    renderWithProviders(<StartAgentSessionDialogHost />);
    const user = userEvent.setup();
    await user.click(leadBox()!);
    await user.selectOptions(teamSelect(), "Docs");
    await user.type(screen.getByRole("textbox", { name: LEAD_NAME }), "Docs lead");
    await startLead(user);
    expect(lead.start).toHaveBeenCalledWith(REVIEWER, {
      projectId: "a",
      teamId: "t2",
      name: "Docs lead",
      slug: expect.stringMatching(/^docs-docs-lead-[a-z0-9]{6}$/),
      repos: undefined,
      signal: expect.any(AbortSignal),
    });
    expect(sessions.start).not.toHaveBeenCalled();
    expect(useStartAgentSessionStore.getState().open).toBe(false);
    expect(useShellStore.getState().mainSurface).toEqual({
      kind: "agent-session",
      key: "lead-key",
    });
    expect(onStarted).toHaveBeenCalledWith("lead-key");
  });

  it("is busy while the lead's worktree is made, and starts one lead for two clicks", async () => {
    setProject(true, [BACKEND]);
    let made: (result: unknown) => void = () => {};
    lead.start.mockReturnValue(new Promise((resolve) => (made = resolve)));
    const user = show("t1");
    const button = screen.getByRole("button", { name: "Start lead" });
    await waitFor(() => expect(button).toBeEnabled());
    await user.dblClick(button);
    expect(lead.start).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /Start lead/ })).toBeDisabled();
    expect(useStartAgentSessionStore.getState().open).toBe(true);
    await act(async () => made({ ok: true, value: "lead-key" }));
    expect(useStartAgentSessionStore.getState().open).toBe(false);
    expect(useShellStore.getState().mainSurface).toEqual({
      kind: "agent-session",
      key: "lead-key",
    });
  });

  it("shows a refusal, keeps the dialog open and names another folder for the next try", async () => {
    setProject(true, [BACKEND]);
    lead.start.mockResolvedValue({ ok: false, message: "The project's folder has no commits." });
    const user = show("t1");
    await user.type(screen.getByRole("textbox", { name: LEAD_NAME }), "Search");
    await startLead(user);
    expect(toast.error).toHaveBeenCalledWith("The project's folder has no commits.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: LEAD_NAME })).toHaveValue("Search");
    await startLead(user);
    const [first, second] = lead.start.mock.calls.map(([, input]) => input.slug as string);
    expect(first).toMatch(/^backend-search-[a-z0-9]{6}$/);
    expect(second).toMatch(/^backend-search-[a-z0-9]{6}$/);
    expect(second).not.toBe(first);
  });

  it("opens nothing for a lead that starts after the dialog was closed", async () => {
    setProject(true, [BACKEND]);
    let made: (result: unknown) => void = () => {};
    lead.start.mockReturnValue(new Promise((resolve) => (made = resolve)));
    const user = show("t1");
    const before = useShellStore.getState().mainSurface;
    await startLead(user);
    act(() => useStartAgentSessionStore.getState().close());
    await act(async () => made({ ok: true, value: "lead-key" }));
    expect(useShellStore.getState().mainSurface).toEqual(before);
  });

  it.each([
    ["Cancel", (user) => user.click(screen.getByRole("button", { name: "Cancel" }))],
    ["Escape", (user) => user.keyboard("{Escape}")],
    ["Close", (user) => user.click(screen.getByRole("button", { name: "Close" }))],
  ] satisfies [string, (user: ReturnType<typeof userEvent.setup>) => Promise<void>][])(
    "cancels a start that waits for git with %s, and says where the folder is listed",
    async (_way, leave) => {
      setProject(true, [BACKEND]);
      let made: (result: unknown) => void = () => {};
      lead.start.mockReturnValue(new Promise((resolve) => (made = resolve)));
      const user = show("t1");
      await startLead(user);
      const { signal } = lead.start.mock.calls[0][1] as { signal: AbortSignal };
      expect(signal.aborted).toBe(false);
      await leave(user);
      expect(signal.aborted).toBe(true);
      expect(screen.queryByRole("dialog")).toBeNull();
      const message = "This start was cancelled. Its folder is listed on the project's page.";
      await act(async () => made({ ok: false, message }));
      expect(toast.error).toHaveBeenCalledWith(message);
    },
  );

  describe("where the lead works", () => {
    const button = () => screen.getByRole("button", { name: "Start lead" });

    it("names the worktree's branch, which follows the name, and where it starts from", async () => {
      setProject(true, [BACKEND]);
      const user = show("t1");
      expect(screen.getByRole("dialog", { name: "Start a lead in Relay" })).toBeInTheDocument();
      expect(git.projectRepos).toHaveBeenCalledWith("/home/a/relay");
      const line = await screen.findByText(/^Works in a new git worktree/);
      expect(line.textContent).toMatch(
        /^Works in a new git worktree next to the project's folder, on rim\/backend-lead-[a-z0-9]{6} from master\. Its workers start from that branch\.$/,
      );
      await user.type(screen.getByRole("textbox", { name: LEAD_NAME }), "Read receipts");
      expect(line.textContent).toMatch(/ on rim\/backend-read-receipts-[a-z0-9]{6} from master\./);
      expect(screen.queryByText(/uncommitted/)).toBeNull();
      expect(
        screen.getByText(
          "RIM doesn't sandbox this agent. It runs as you, with its own tools and permission settings.",
        ),
      ).toBeInTheDocument();
    });

    it("says that a checkout on no branch starts from its commit", async () => {
      git.projectRepos.mockResolvedValue([repo("", 0, "HEAD")]);
      setProject(true, [BACKEND]);
      show("t1");
      expect(await screen.findByText(/^Works in a new git worktree/)).toHaveTextContent(
        /from the commit checked out\./,
      );
    });

    it("counts the repositories of a folder that holds several", async () => {
      git.projectRepos.mockResolvedValue([repo("server"), repo("web")]);
      setProject(true, [BACKEND]);
      show("t1");
      const line = await screen.findByText(/^Works in a new folder/);
      expect(line.textContent).toMatch(
        /^Works in a new folder next to the project's, with a worktree of each of its 2 repositories, all on rim\/backend-lead-[a-z0-9]{6}\. Its workers start from that branch\.$/,
      );
      expect(screen.queryByRole("group", { name: "Repositories" })).toBeNull();
    });

    it("warns of uncommitted changes the lead won't have", async () => {
      git.projectRepos.mockResolvedValue([repo("", 4)]);
      setProject(true, [BACKEND]);
      show("t1");
      const warning = await screen.findByText(/uncommitted changes/);
      expect(warning).toHaveTextContent(
        "4 files in the project's folder have uncommitted changes. The lead won't have them. Commit them first if it needs them.",
      );
      expect(warning).toHaveClass("text-rim-warm");
      expect(button()).toBeEnabled();
      cleanup();
      git.projectRepos.mockResolvedValue([repo("", 1)]);
      renderWithProviders(<StartAgentSessionDialogHost />);
      expect(await screen.findByText(/uncommitted changes/)).toHaveTextContent(
        "1 file in the project's folder has uncommitted changes. The lead won't have it. Commit it first if it needs it.",
      );
    });

    it("names at most 5 repositories with uncommitted changes", async () => {
      git.projectRepos.mockResolvedValue([repo("a", 3), repo("b"), repo("c\u202e", 1)]);
      setProject(true, [BACKEND]);
      show("t1");
      const warning = await screen.findByText(/uncommitted changes/);
      expect(warning.textContent).toMatch(
        /^4 files in the project's folder have uncommitted changes: a \(3\), c.+ \(1\)\. The lead/,
      );
      expect(warning.textContent).not.toContain("\u202e");
      cleanup();
      git.projectRepos.mockResolvedValue(manyRepos(7).map((item) => ({ ...item, uncommitted: 2 })));
      renderWithProviders(<StartAgentSessionDialogHost />);
      expect(await screen.findByText(/uncommitted changes/)).toHaveTextContent(
        "14 files in the project's folder have uncommitted changes: repo-01 (2), repo-02 (2), repo-03 (2), repo-04 (2), repo-05 (2) and 2 more. The lead won't have them.",
      );
    });

    it("waits for the folder's check before it can start, by click or Enter", async () => {
      let answer: (repos: ProjectRepo[]) => void = () => {};
      git.projectRepos.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      setProject(true, [BACKEND]);
      const user = show("t1");
      expect(screen.getByText("Checking the project's folder…")).toHaveAttribute("role", "status");
      expect(button()).toBeDisabled();
      await user.type(screen.getByRole("textbox", { name: LEAD_NAME }), "Search{Enter}");
      expect(lead.start).not.toHaveBeenCalled();
      await act(async () => answer([repo("")]));
      expect(button()).toBeEnabled();
    });

    it("says why the check failed, checks again, and still starts an ordinary session", async () => {
      git.projectRepos.mockRejectedValueOnce(new Error("Git isn't installed."));
      setProject(true, [BACKEND]);
      const user = show("t1");
      expect(await screen.findByRole("alert")).toHaveTextContent("Git isn't installed.");
      expect(button()).toBeDisabled();
      await user.click(leadBox()!);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByRole("button", { name: "Start" })).toBeEnabled();
      git.projectRepos.mockRejectedValueOnce(new Error("Git isn't installed."));
      await user.click(leadBox()!);
      await user.click(await screen.findByRole("button", { name: "Check again" }));
      expect(await screen.findByText(/^Works in a new git worktree/)).toBeInTheDocument();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(button()).toBeEnabled();
    });

    it("reads nothing for an ordinary session, and says when the project has no folder", async () => {
      useProjectsStore.setState({
        projects: [
          makeProject("a", "Relay", {}, { folder: null, teams: { on: true, teams: [BACKEND] } }),
        ],
      });
      const user = show();
      expect(screen.queryByText(/Checking the project's folder/)).toBeNull();
      await user.click(leadBox()!);
      expect(screen.getByRole("alert")).toHaveTextContent(
        "The project has no folder. Choose one in its settings.",
      );
      expect(button()).toBeDisabled();
      expect(git.projectRepos).not.toHaveBeenCalled();
    });

    it("checks the folder of the project picked, and drops a late answer for another", async () => {
      const answers = new Map<string, (repos: ProjectRepo[]) => void>();
      git.projectRepos.mockImplementation(
        (folder: string) => new Promise((resolve) => answers.set(folder, resolve)),
      );
      const teams = { on: true, teams: [BACKEND] };
      useProjectsStore.setState({
        projects: [
          makeProject("a", "Relay", {}, { folder: "/home/a/relay", teams }),
          makeProject("b", "Site", {}, { folder: "/home/a/site", teams }),
        ],
      });
      useStartAgentSessionStore
        .getState()
        .showFor({ projectId: "a", profileId: null, folder: null, teamId: null, lead: true });
      renderWithProviders(<StartAgentSessionDialogHost />);
      const user = userEvent.setup();
      await user.selectOptions(screen.getByRole("combobox", { name: "Project" }), "Site");
      expect(git.projectRepos.mock.calls).toEqual([["/home/a/relay"], ["/home/a/site"]]);
      await act(async () => answers.get("/home/a/relay")!([repo("", 9)]));
      expect(screen.getByText("Checking the project's folder…")).toBeInTheDocument();
      expect(button()).toBeDisabled();
      await act(async () => answers.get("/home/a/site")!([repo("", 0, "main")]));
      expect(screen.getByText(/^Works in a new git worktree/)).toHaveTextContent(/from main\./);
      expect(screen.queryByText(/uncommitted/)).toBeNull();
    });

    it("has the person choose 1 to 20 of more than 20 repositories, none at first", async () => {
      const repos = manyRepos(22);
      repos[1] = { ...repos[1], uncommitted: 2 };
      git.projectRepos.mockResolvedValue(repos);
      setProject(true, [BACKEND]);
      lead.start.mockResolvedValue({ ok: true, value: "lead-key" });
      const user = show("t1");
      const group = await screen.findByRole("group", { name: "Repositories" });
      const boxes = within(group).getAllByRole("checkbox");
      expect(boxes).toHaveLength(22);
      for (const box of boxes) expect(box).not.toBeChecked();
      const count = within(group).getByRole("status");
      expect(count).toHaveTextContent(
        "The project's folder holds 22 repositories. Choose 1 to 20 for the lead: 0 chosen.",
      );
      expect(button()).toBeDisabled();
      expect(screen.queryByText(/uncommitted/)).toBeNull();
      boxes[1].focus();
      await user.keyboard(" ");
      expect(count).toHaveTextContent("1 chosen.");
      expect(screen.getByText(/uncommitted changes/)).toHaveTextContent(/: repo-02 \(2\)\./);
      expect(button()).toBeEnabled();
      for (const box of boxes.slice(2, 21)) await user.click(box);
      expect(count).toHaveTextContent("20 chosen.");
      expect(boxes[0]).toBeDisabled();
      expect(boxes[21]).toBeDisabled();
      await user.click(boxes[1]);
      expect(boxes[0]).toBeEnabled();
      await user.click(button());
      expect(lead.start.mock.calls[0][1].repos).toEqual(
        repos.slice(2, 21).map((item) => item.repo),
      );
    });

    it("says how many agents already run in the project, and keeps count", async () => {
      setProject(true, [BACKEND]);
      const user = show("t1");
      expect(screen.queryByText(/already run/)).toBeNull();
      act(() => runningLead("k1", "t1"));
      expect(screen.getByText("1 agent already runs in this project.")).toBeInTheDocument();
      act(() => runningLead("k2", "t1"));
      expect(screen.getByText("2 agents already run in this project.")).toBeInTheDocument();
      act(() =>
        useRunningAgentSessionsStore.setState((state) => ({
          projectIds: { ...state.projectIds, k2: "another" },
        })),
      );
      expect(screen.getByText("1 agent already runs in this project.")).toBeInTheDocument();
      await user.click(leadBox()!);
      expect(screen.queryByText(/already run/)).toBeNull();
    });
  });
});
