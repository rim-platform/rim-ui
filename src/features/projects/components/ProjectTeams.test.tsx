import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({ current: "desktop" }));
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => platform.current,
}));
vi.mock("../../notifications/runtime/desktopNotification", () => ({
  showDesktopNotification: vi.fn(() => Promise.resolve()),
}));
const git = vi.hoisted(() => ({
  workerChanges: vi.fn(),
  cleanWorker: vi.fn(),
  openWorkerFolder: vi.fn(),
}));
vi.mock("../../agents/acp/workerFolder", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../agents/acp/workerFolder")>()),
  ...git,
}));

import { useToastStore } from "../../../shared/toast/useToastStore";
import { useShellStore } from "../../../shell/state/useShellStore";
import type {
  AgentSession,
  AgentSessionSnapshot,
  AgentSessionStatus,
  TranscriptItem,
} from "../../agents/acp/agentSession";
import type { RepoChanges } from "../../agents/acp/workerFolder";
import {
  useAgentProgramsStore,
  type AgentProgramProfile,
} from "../../agents/state/useAgentProgramsStore";
import {
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
  type SessionTeam,
} from "../../agents/state/useAgentSessionsStore";
import { useStartAgentSessionStore } from "../../agents/state/useStartAgentSessionStore";
import { makeProject } from "../__fixtures__/projects";
import type { AgentTeam } from "../state/projectTeam";
import { useProjectsStore, type Project } from "../state/useProjectsStore";
import { teamFoldKey, useTeamFoldStore } from "../state/useTeamFoldStore";
import { useWorkerHistoryStore, type PastWorker } from "../state/useWorkerHistoryStore";
import { ProjectTeams } from "./ProjectTeams";

const CLAUDE: AgentProgramProfile = {
  id: "p-claude",
  name: "Claude Code",
  program: "/usr/bin/claude",
  resolvedProgram: "/usr/bin/claude",
  args: [],
  defaultFolder: null,
  presetId: null,
  agentId: "own-claude",
  token: "rimagent_own-token-of-claude",
  addedAt: "2026-12-10T10:00:00.000Z",
};

const FRONTEND: AgentTeam = {
  id: "t-front",
  name: "Frontend",
  programs: { "p-claude": { models: "any", defaultModel: null } },
  maxWorkers: 3,
  reportChannel: { workspaceId: "w1", channelId: "c1" },
  leadInstructions: "",
  workerInstructions: "",
};
const DEVOPS: AgentTeam = { ...FRONTEND, id: "t-ops", name: "DevOps", reportChannel: null };

const FRONT_LEAD: SessionTeam = { role: "lead", teamId: "t-front", folder: null };

/** The place of a lead of the Frontend team in a git worktree of its own. */
function leadOn(branch: string): SessionTeam {
  const folder = `/home/a/relay.rim-workers/${branch}`;
  return {
    role: "lead",
    teamId: "t-front",
    folder: { folder, worktree: folder, branch, repos: [], bases: [] },
  };
}

function worker(branch: string, leadKey = "lead"): SessionTeam {
  return {
    role: "worker",
    teamId: "t-front",
    leadKey,
    branch,
    worktree: `/home/a/relay.rim-workers/${branch}`,
    leadName: "Claude Code, Frontend lead in Relay",
  };
}

/** A session that only holds a snapshot, which the test changes. */
class FakeSession {
  snapshot: Pick<
    AgentSessionSnapshot,
    "status" | "transcript" | "profileId" | "name" | "title" | "configOptions" | "models" | "usage"
  > & { cwd: string };
  readonly listeners = new Set<() => void>();
  readonly stop = vi.fn(() => {
    this.set({ status: "ended" });
    return Promise.resolve();
  });

  constructor(status: AgentSessionStatus, title: string | null = null) {
    this.snapshot = {
      status,
      transcript: [],
      profileId: CLAUDE.id,
      name: CLAUDE.name,
      title,
      configOptions: [],
      models: null,
      usage: null,
      cwd: "/home/a/relay",
    };
  }

  get status() {
    return this.snapshot.status;
  }

  get transcript() {
    return this.snapshot.transcript;
  }

  getSnapshot() {
    return this.snapshot;
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  set(patch: Partial<FakeSession["snapshot"]>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of [...this.listeners]) listener();
  }
}

/** Puts `session` in memory under `key` with its team place in the project. */
function put(key: string, session: FakeSession, team: SessionTeam) {
  useRunningAgentSessionsStore.setState((state) => ({
    sessions: { ...state.sessions, [key]: session as unknown as AgentSession },
    projectIds: { ...state.projectIds, [key]: "relay" },
    teams: { ...state.teams, [key]: team },
  }));
  return session;
}

const USER_PROMPT: TranscriptItem = { kind: "user", id: "1", text: "Fix it.", fromLead: "Lead" };

function project(on = true, teams: AgentTeam[] = [FRONTEND, DEVOPS]): Project {
  return makeProject(
    "relay",
    "Relay",
    { w1: { all: false, channelIds: ["c1"] } },
    { folder: "/home/a/relay", teams: { on, teams } },
  );
}

function show(shown: Project = project()) {
  useProjectsStore.setState({ projects: [shown], lastOpenedId: null });
  return render(
    <ProjectTeams
      project={shown}
      channelTitle={(workspaceId, channelId) =>
        workspaceId === "w1" && channelId === "c1" ? "frontend" : null
      }
    />,
  );
}

function team(name: string) {
  return screen.getByRole("listitem", { name: `${name} team` });
}

function pastWorker(id: string, extra: Partial<PastWorker> = {}): PastWorker {
  return {
    id,
    role: "worker",
    leadId: null,
    leadName: null,
    projectId: "relay",
    teamId: "t-front",
    teamName: "Frontend",
    name: `Worker ${id}`,
    program: "Codex",
    model: "gpt-5.5",
    task: "Retry the relay with backoff.",
    result: null,
    startedAt: "2026-12-10T10:41:00.000Z",
    endedAt: "2026-12-10T10:58:00.000Z",
    end: "done",
    branch: `rim/frontend-${id}`,
    worktree: `/home/a/relay.rim-workers/frontend-${id}`,
    repos: [],
    bases: [
      { repo: "", repository: "/home/a/relay", sha: "4f1c2a9".padEnd(40, "0"), branch: "main" },
    ],
    cleaned: null,
    folderKept: false,
    ...extra,
  };
}

function changes(extra: Partial<RepoChanges> = {}): RepoChanges {
  return {
    repo: "",
    branch: "rim/frontend-w1",
    baseSha: "4f1c2a9".padEnd(40, "0"),
    baseBranch: "main",
    branchExists: true,
    folderExists: true,
    commits: [],
    moreCommits: false,
    files: [],
    moreFiles: false,
    added: 0,
    removed: 0,
    merged: true,
    mergedInto: "main",
    uncommitted: 0,
    ignored: 0,
    ignoredPaths: [],
    statusRead: true,
    ...extra,
  };
}

/** Keeps `workers` as the past workers and shows the page with the Frontend team's list open. */
async function showPast(user: ReturnType<typeof userEvent.setup>, ...workers: PastWorker[]) {
  useWorkerHistoryStore.setState({ workers });
  show();
  await user.click(within(team("Frontend")).getByRole("button", { name: /^Past workers/ }));
}

function toastTitles() {
  return useToastStore.getState().toasts.map((toast) => toast.title);
}

describe("the project's agent teams", () => {
  beforeEach(() => {
    platform.current = "desktop";
    useAgentProgramsStore.setState({ profiles: [CLAUDE] });
    useTeamFoldStore.setState({ folded: {}, pastOpen: {} });
    useShellStore.getState().reset();
  });

  afterEach(() => {
    useRunningAgentSessionsStore.setState({
      sessions: {},
      projectIds: {},
      teams: {},
      stopConfirmKey: null,
    });
    useAgentSessionsStore.setState({ recent: [] });
    useAgentProgramsStore.setState({ profiles: [] });
    useProjectsStore.setState({ projects: [], lastOpenedId: null });
    useStartAgentSessionStore.getState().close();
    useWorkerHistoryStore.setState({ workers: [] });
    useToastStore.setState({ toasts: [] });
    vi.clearAllMocks();
  });

  it("shows nothing with teams off and no past workers, or on the web", () => {
    const { container, unmount } = show(project(false));
    expect(container).toBeEmptyDOMElement();
    unmount();
    platform.current = "web";
    useWorkerHistoryStore.setState({ workers: [pastWorker("w1")] });
    const web = show();
    expect(web.container).toBeEmptyDOMElement();
  });

  it("asks for a team when there is none, and opens the settings", async () => {
    const user = userEvent.setup();
    show(project(true, []));
    expect(
      screen.getByText(
        "Make a team for each kind of work, such as Frontend, DevOps or Security, and choose what its leads may start.",
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Make a team…" }));
    expect(useShellStore.getState().mainSurface).toEqual({
      kind: "project",
      id: "relay",
      page: "settings",
    });
  });

  it("starts a lead of a team the person picks, or of one team, and opens the settings", async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole("button", { name: "Start a lead…" }));
    expect(useStartAgentSessionStore.getState().start).toEqual({
      projectId: "relay",
      profileId: null,
      folder: null,
      teamId: null,
    });
    await user.click(within(team("DevOps")).getByRole("button", { name: "Start lead" }));
    expect(useStartAgentSessionStore.getState().start).toEqual({
      projectId: "relay",
      profileId: null,
      folder: null,
      teamId: "t-ops",
    });
    await user.click(screen.getByRole("button", { name: "Manage teams" }));
    expect(useShellStore.getState().mainSurface).toMatchObject({ page: "settings" });
  });

  it("shows an open team's lead and workers, with the footnote", () => {
    const lead = put("lead", new FakeSession("working", "Ship the release"), FRONT_LEAD);
    lead.set({ usage: { used: 41_200, size: 200_000, cost: null } });
    put("w1", new FakeSession("working", "Fix the build"), worker("rim/frontend-fix-build"));
    const done = put("w2", new FakeSession("ready", "Write tests"), worker("rim/frontend-tests"));
    done.set({ usage: { used: 12_000, size: 200_000, cost: null }, transcript: [USER_PROMPT] });
    put("w3", new FakeSession("waiting", "Review"), worker("rim/frontend-review"));
    show();
    const front = team("Frontend");
    expect(
      within(front).getByText(
        "1 lead · 3 workers running · up to 3 workers per lead · reports to #frontend · 53k context",
      ),
    ).toBeInTheDocument();
    expect(within(front).getByRole("button", { name: "Frontend" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(within(front).getByText("Lead · Claude Code · default model")).toBeInTheDocument();
    expect(within(front).getByText("Ship the release")).toBeInTheDocument();
    expect(within(front).getByText("rim/frontend-fix-build")).toBeInTheDocument();
    expect(within(front).getByText("Done")).toBeInTheDocument();
    expect(within(front).getByText("Waits for you")).toHaveClass("text-rim-warm");
    expect(within(front).getByRole("button", { name: "Start lead" })).toBeInTheDocument();
    expect(
      within(team("DevOps")).getByText("0 leads · 0 workers running · up to 3 workers per lead"),
    ).toBeInTheDocument();
    expect(screen.getByText(/Workers run as you, with their own tools/)).toBeInTheDocument();
  });

  it("folds a team to a summary with Answer, and keeps the fold in the store", async () => {
    const user = userEvent.setup();
    put("lead", new FakeSession("ready", "Ship the release"), FRONT_LEAD);
    put("w1", new FakeSession("working"), worker("rim/a"));
    put("w2", new FakeSession("waiting"), worker("rim/b"));
    show();
    await user.click(within(team("Frontend")).getByRole("button", { name: "Frontend" }));
    expect(useTeamFoldStore.getState().folded).toEqual({
      [teamFoldKey("relay", "t-front")]: true,
    });
    const front = team("Frontend");
    expect(within(front).getByRole("button", { name: "Frontend" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(within(front).getByText(/Ship the release: ready · 2 workers/)).toBeInTheDocument();
    expect(within(front).getByText("· 1 waits for you")).toHaveClass("text-rim-warm");
    expect(within(front).queryByText("Ship the release")).toBeNull();
    await user.click(within(front).getByRole("button", { name: "Answer" }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key: "w2" });
  });

  it("says no lead runs in a folded team without one, and offers no Answer", () => {
    useTeamFoldStore.setState({ folded: { [teamFoldKey("relay", "t-ops")]: true } });
    show();
    const ops = team("DevOps");
    expect(within(ops).getByText("No lead running · 0 workers")).toBeInTheDocument();
    expect(within(ops).queryByRole("button", { name: "Answer" })).toBeNull();
  });

  it("stops a whole team after the person confirms", async () => {
    const user = userEvent.setup();
    const lead = put("lead", new FakeSession("ready"), FRONT_LEAD);
    const busy = put("w1", new FakeSession("working"), worker("rim/a"));
    show();
    expect(within(team("DevOps")).queryByRole("button", { name: "Stop team…" })).toBeNull();
    await user.click(within(team("Frontend")).getByRole("button", { name: "Stop team…" }));
    const dialog = screen.getByRole("dialog", { name: "Stop the Frontend team?" });
    expect(
      within(dialog).getByText("Its leads and workers stop. Their folders and branches stay."),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Stop team" }));
    expect(lead.stop).toHaveBeenCalled();
    expect(busy.stop).toHaveBeenCalled();
  });

  it("opens, answers and stops workers from their rows", async () => {
    const user = userEvent.setup();
    put("lead", new FakeSession("ready"), FRONT_LEAD);
    const idle = put("w1", new FakeSession("ready", "Idle one"), worker("rim/a"));
    const busy = put("w2", new FakeSession("working", "Busy one"), worker("rim/b"));
    put("w3", new FakeSession("waiting", "Asking one"), worker("rim/c"));
    show();
    await user.click(screen.getByRole("button", { name: "Answer Asking one" }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key: "w3" });
    await user.click(screen.getByRole("button", { name: "Open Idle one" }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key: "w1" });
    await user.click(screen.getByRole("button", { name: "Stop Idle one" }));
    expect(idle.stop).toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Stop Busy one" }));
    expect(busy.stop).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", { name: "Stop Busy one?" });
    await user.click(within(dialog).getByRole("button", { name: "Stop" }));
    expect(busy.stop).toHaveBeenCalled();
  });

  describe("with two leads", () => {
    function twoLeads() {
      const search = put("l1", new FakeSession("working", "Message search"), leadOn("rim/search"));
      const receipts = put("l2", new FakeSession("ready", "Read receipts"), leadOn("rim/receipts"));
      const index = put("w1", new FakeSession("working", "Build index"), worker("rim/i", "l1"));
      const ticks = put("w2", new FakeSession("waiting", "Draw ticks"), worker("rim/t", "l2"));
      return { search, receipts, index, ticks };
    }

    it("shows each lead with its branch and its own workers under it", () => {
      twoLeads();
      show();
      const front = team("Frontend");
      expect(
        within(front).getByText(/^2 leads · 2 workers running · up to 3 workers per lead/),
      ).toBeInTheDocument();
      const search = within(front).getByRole("listitem", { name: "Message search, lead" });
      expect(within(search).getByText("rim/search")).toBeInTheDocument();
      const workers = within(search).getByRole("list", { name: "Message search's workers" });
      expect(within(workers).getByText("Build index")).toBeInTheDocument();
      expect(within(search).queryByText("Draw ticks")).toBeNull();
      const receipts = within(front).getByRole("listitem", { name: "Read receipts, lead" });
      expect(within(receipts).getByText("rim/receipts")).toBeInTheDocument();
      expect(within(receipts).getByText("Draw ticks")).toBeInTheDocument();
      expect(within(receipts).queryByText("Build index")).toBeNull();
      expect(within(front).getByRole("button", { name: "Start lead" })).toBeEnabled();
    });

    it("names what each lead does while the team is folded", async () => {
      const user = userEvent.setup();
      twoLeads();
      show();
      await user.click(within(team("Frontend")).getByRole("button", { name: "Frontend" }));
      expect(
        within(team("Frontend")).getByText(
          /^Message search: working · Read receipts: ready · 2 workers/,
        ),
      ).toBeInTheDocument();
    });

    it("stops one lead after saying which workers stop with it", async () => {
      const user = userEvent.setup();
      const { search, receipts } = twoLeads();
      show();
      await user.click(screen.getByRole("button", { name: "Stop Read receipts" }));
      expect(receipts.stop).not.toHaveBeenCalled();
      const dialog = screen.getByRole("dialog", { name: "Stop Read receipts?" });
      expect(
        within(dialog).getByText(
          "Its 1 worker stops too. Message search keeps running. Folders and branches stay.",
        ),
      ).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: "Stop" }));
      expect(receipts.stop).toHaveBeenCalledTimes(1);
      expect(search.stop).not.toHaveBeenCalled();
    });

    it("stops every lead of the team with Stop team", async () => {
      const user = userEvent.setup();
      const { search, receipts, index, ticks } = twoLeads();
      show();
      await user.click(within(team("Frontend")).getByRole("button", { name: "Stop team…" }));
      await user.click(
        within(screen.getByRole("dialog")).getByRole("button", { name: "Stop team" }),
      );
      for (const session of [search, receipts, index, ticks]) {
        expect(session.stop).toHaveBeenCalled();
      }
    });
  });

  it("lists no lead that isn't running, and leaves past leads out of the past workers", () => {
    put("old", new FakeSession("ended", "Earlier plan"), FRONT_LEAD);
    useWorkerHistoryStore.setState({
      workers: [pastWorker("l1", { role: "lead", task: "" }), pastWorker("w1")],
    });
    show();
    const front = team("Frontend");
    expect(within(front).queryByText("Earlier plan")).toBeNull();
    expect(within(front).getByText("No lead running.")).toBeInTheDocument();
    expect(within(front).queryByRole("button", { name: "Stop team…" })).toBeNull();
    expect(within(front).getByRole("button", { name: /^Past workers/ })).toHaveTextContent(
      "Past workers· 1",
    );
  });

  it("shows a member's change as it happens", () => {
    const lead = put("lead", new FakeSession("working", "Ship it"), FRONT_LEAD);
    show();
    expect(within(team("Frontend")).getByText("Working")).toBeInTheDocument();
    act(() => lead.set({ status: "waiting" }));
    expect(within(team("Frontend")).getByText("Waits for you")).toBeInTheDocument();
  });

  describe("past workers", () => {
    it("shows no fold before a team's first worker ends, nor for a worker still in memory", () => {
      put("lead", new FakeSession("ready"), FRONT_LEAD);
      put("w1", new FakeSession("ready"), worker("rim/a"));
      useWorkerHistoryStore.setState({
        workers: [
          pastWorker("w1"),
          pastWorker("running", { end: "running", endedAt: null }),
          pastWorker("ops", { teamId: "t-ops" }),
        ],
      });
      show();
      expect(within(team("Frontend")).queryByRole("button", { name: /^Past workers/ })).toBeNull();
      expect(
        within(team("DevOps")).getByRole("button", { name: /^Past workers/ }),
      ).toHaveTextContent("Past workers· 1");
    });

    it("is folded by default, and keeps the person's choice on this device", async () => {
      const user = userEvent.setup();
      useWorkerHistoryStore.setState({ workers: [pastWorker("w1"), pastWorker("w2")] });
      show();
      const fold = within(team("Frontend")).getByRole("button", { name: /^Past workers/ });
      expect(fold).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByText("Worker w1")).toBeNull();
      await user.click(fold);
      expect(fold).toHaveAttribute("aria-expanded", "true");
      expect(useTeamFoldStore.getState().pastOpen).toEqual({
        [teamFoldKey("relay", "t-front")]: true,
      });
      expect(
        screen.getByText(
          "Kept on this device, the last 50 per project. Forget removes an entry, not its folder or branch.",
        ),
      ).toBeInTheDocument();
    });

    it("lists the entries newest first, each with its tag", async () => {
      const user = userEvent.setup();
      await showPast(
        user,
        pastWorker("old", { end: "stopped", startedAt: "2026-12-09T10:00:00.000Z" }),
        pastWorker("new", { end: "ended_with_lead", startedAt: "2026-12-10T12:00:00.000Z" }),
        pastWorker("mid", { end: "failed", startedAt: "2026-12-10T11:00:00.000Z" }),
      );
      const items = screen.getAllByTestId("past-worker");
      expect(items.map((item) => item.getAttribute("aria-label"))).toEqual([
        "Worker new",
        "Worker mid",
        "Worker old",
      ]);
      expect(within(items[0]).getByText("Ended with its lead")).toHaveClass("text-rim-warm");
      expect(within(items[1]).getByText("Failed")).toHaveClass("text-rim-danger");
      expect(within(items[2]).getByText("Stopped")).toBeInTheDocument();
      expect(within(items[2]).getByText("rim/frontend-old")).toHaveClass("font-mono");
    });

    it("opens an entry to its task and result as plain text", async () => {
      const user = userEvent.setup();
      await showPast(
        user,
        pastWorker("w1", { result: "**Bold** <b>not html</b>\nsecond line\u202e" }),
        pastWorker("w2"),
      );
      const item = screen.getByRole("listitem", { name: "Worker w1" });
      await user.click(within(item).getByRole("button", { name: "Open Worker w1" }));
      expect(within(item).getByRole("button", { name: "Fold Worker w1" })).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      expect(within(item).getByText("Task, from Frontend's lead")).toBeInTheDocument();
      expect(within(item).getByText("Retry the relay with backoff.")).toBeInTheDocument();
      const result = within(item).getByText(/\*\*Bold\*\* <b>not html<\/b>/);
      expect(result).toHaveClass("whitespace-pre-wrap");
      expect(result.querySelector("b, strong")).toBeNull();
      expect(result.textContent).not.toContain("\u202e");
      expect(within(item).getByText("/home/a/relay.rim-workers/frontend-w1")).toBeInTheDocument();
      const other = screen.getByRole("listitem", { name: "Worker w2" });
      await user.click(within(other).getByRole("button", { name: "Open Worker w2" }));
      expect(within(other).getByText("No result yet.")).toBeInTheDocument();
    });

    it("copies the branch name, opens the folder and forgets an entry", async () => {
      const user = userEvent.setup();
      const writeText = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
      git.openWorkerFolder.mockRejectedValueOnce(new Error("The folder is gone."));
      await showPast(user, pastWorker("w1"), pastWorker("w2"));
      const item = screen.getByRole("listitem", { name: "Worker w1" });
      await user.click(within(item).getByRole("button", { name: "Open Worker w1" }));
      await user.click(within(item).getByRole("button", { name: "Copy branch name" }));
      expect(writeText).toHaveBeenCalledWith("rim/frontend-w1");
      await waitFor(() => expect(toastTitles()).toContain("Branch name copied"));
      await user.click(within(item).getByRole("button", { name: "Open folder" }));
      expect(git.openWorkerFolder).toHaveBeenCalledWith("/home/a/relay.rim-workers/frontend-w1");
      await waitFor(() => expect(toastTitles()).toContain("The folder is gone."));
      await user.click(within(item).getByRole("button", { name: "Forget Worker w1" }));
      expect(useWorkerHistoryStore.getState().workers.map((entry) => entry.id)).toEqual(["w2"]);
    });

    it("shows a cleaned entry's line with Forget, without Open folder or Clean up once all is gone", async () => {
      const user = userEvent.setup();
      await showPast(
        user,
        pastWorker("all", { cleaned: "all" }),
        pastWorker("folder", { cleaned: "folder", startedAt: "2026-12-10T09:00:00.000Z" }),
      );
      const all = screen.getByRole("listitem", { name: "Worker all" });
      expect(within(all).getByText("Cleaned up")).toBeInTheDocument();
      expect(within(all).getByText(/Folder and branch removed\./)).toBeInTheDocument();
      expect(within(all).queryByText("rim/frontend-all")).toBeNull();
      await user.click(within(all).getByRole("button", { name: "Open Worker all" }));
      expect(within(all).queryByRole("button", { name: "Open folder" })).toBeNull();
      expect(within(all).queryByRole("button", { name: "Clean up…" })).toBeNull();
      const folder = screen.getByRole("listitem", { name: "Worker folder" });
      expect(within(folder).getByText("Folder removed")).toBeInTheDocument();
      expect(within(folder).getByText(/Folder removed; the branch stays\./)).toBeInTheDocument();
      await user.click(within(folder).getByRole("button", { name: "Open Worker folder" }));
      expect(within(folder).queryByRole("button", { name: "Open folder" })).toBeNull();
      expect(within(folder).getByRole("button", { name: "Clean up…" })).toBeInTheDocument();
      await user.click(within(all).getAllByRole("button", { name: "Forget Worker all" })[0]);
      expect(useWorkerHistoryStore.getState().workers.map((entry) => entry.id)).toEqual(["folder"]);
    });

    it("says when a clean-up left the folder, and still offers Open folder", async () => {
      const user = userEvent.setup();
      git.openWorkerFolder.mockResolvedValue(undefined);
      await showPast(
        user,
        pastWorker("all", { cleaned: "all", folderKept: true, repos: ["rim-ui", "rim-server"] }),
        pastWorker("folder", {
          cleaned: "folder",
          folderKept: true,
          repos: ["rim-ui", "rim-server"],
          startedAt: "2026-12-10T09:00:00.000Z",
        }),
      );
      const all = screen.getByRole("listitem", { name: "Worker all" });
      expect(
        within(all).getByText(
          /^Worktrees and branch removed\. The folder still holds files the worker wrote or changed\./,
        ),
      ).toBeInTheDocument();
      await user.click(within(all).getByRole("button", { name: "Open Worker all" }));
      await user.click(within(all).getByRole("button", { name: "Open folder" }));
      expect(git.openWorkerFolder).toHaveBeenCalledWith("/home/a/relay.rim-workers/frontend-all");
      expect(within(all).queryByRole("button", { name: "Clean up…" })).toBeNull();
      const folder = screen.getByRole("listitem", { name: "Worker folder" });
      expect(
        within(folder).getByText(
          /^Worktrees removed; the branch stays\. The folder still holds files the worker wrote or changed\./,
        ),
      ).toBeInTheDocument();
      await user.click(within(folder).getByRole("button", { name: "Open Worker folder" }));
      expect(within(folder).getByRole("button", { name: "Open folder" })).toBeInTheDocument();
    });

    it("shows what a worker changed, read from git", async () => {
      const user = userEvent.setup();
      git.workerChanges.mockResolvedValue([
        changes({
          commits: [
            { sha: "a81e0d2", subject: "Retry the relay connection" },
            { sha: "7c3b5f0", subject: "Keep the session id\u202e" },
          ],
          moreCommits: true,
          files: [
            { path: "src/relay.ts", added: 64, removed: 12 },
            { path: "logo.png", added: null, removed: null },
          ],
          added: 64,
          removed: 12,
          merged: false,
          uncommitted: 2,
        }),
      ]);
      const entry = pastWorker("w1");
      await showPast(user, entry);
      await user.click(screen.getByRole("button", { name: "Open Worker w1" }));
      await user.click(screen.getByRole("button", { name: "Show changes" }));
      const dialog = screen.getByRole("dialog", { name: "Changes on rim/frontend-w1" });
      expect(git.workerChanges).toHaveBeenCalledWith(entry.worktree, entry.bases);
      expect(await within(dialog).findByText("2 commits")).toBeInTheDocument();
      expect(within(dialog).getByText(/Since it started from/).textContent).toBe(
        "Since it started from main at 4f1c2a9. Read from git now.",
      );
      expect(within(dialog).getByText(/Retry the relay connection/)).toBeInTheDocument();
      expect(within(dialog).getByText(/Keep the session id/).textContent).not.toContain("\u202e");
      expect(within(dialog).getAllByText("and more")).toHaveLength(1);
      expect(within(dialog).getByText("2 files, +64 −12")).toBeInTheDocument();
      expect(within(dialog).getByText("binary")).toBeInTheDocument();
      expect(
        within(dialog).getByText("Not merged into main. 2 uncommitted changes."),
      ).toBeInTheDocument();
      expect(within(dialog).queryByRole("heading", { level: 4 })).toBeNull();
      await user.click(within(dialog).getByRole("button", { name: "Done" }));
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("names each repository and says when the folder and branch are gone", async () => {
      const user = userEvent.setup();
      git.workerChanges.mockResolvedValue([
        changes({ repo: "rim-ui", merged: true, ignored: 3 }),
        changes({ repo: "rim-server", merged: false, mergedInto: null }),
        changes({ repo: "rim-cli", folderExists: false, branchExists: false }),
      ]);
      await showPast(user, pastWorker("w1", { repos: ["rim-ui", "rim-server", "rim-cli"] }));
      await user.click(screen.getByRole("button", { name: "Open Worker w1" }));
      await user.click(screen.getByRole("button", { name: "Show changes" }));
      const dialog = screen.getByRole("dialog");
      expect(await within(dialog).findByRole("heading", { name: "rim-ui" })).toBeInTheDocument();
      expect(within(dialog).getByRole("heading", { name: "rim-server" })).toBeInTheDocument();
      expect(
        within(dialog).getByText(
          "Merged into main. No uncommitted changes. 3 files and folders git ignores.",
        ),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByText("Not merged into the commit checked out. No uncommitted changes."),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByText("The branch was deleted. The folder was removed."),
      ).toBeInTheDocument();
    });

    it("says when git couldn't read a folder's status", async () => {
      const user = userEvent.setup();
      git.workerChanges.mockResolvedValue([changes({ statusRead: false })]);
      await showPast(user, pastWorker("w1"));
      await user.click(screen.getByRole("button", { name: "Open Worker w1" }));
      await user.click(screen.getByRole("button", { name: "Show changes" }));
      const dialog = screen.getByRole("dialog");
      expect(
        await within(dialog).findByText(
          "Merged into main. Git couldn't read this folder's status.",
        ),
      ).toBeInTheDocument();
    });

    it("says why git could not be read", async () => {
      const user = userEvent.setup();
      git.workerChanges.mockRejectedValue(new Error("That isn't a worker folder."));
      await showPast(user, pastWorker("w1"));
      await user.click(screen.getByRole("button", { name: "Open Worker w1" }));
      await user.click(screen.getByRole("button", { name: "Show changes" }));
      expect(await screen.findByText("That isn't a worker folder.")).toBeInTheDocument();
    });

    it("cleans up only once each needed box is ticked, and marks the entry", async () => {
      const user = userEvent.setup();
      let read: (repos: RepoChanges[]) => void = () => {};
      git.workerChanges.mockReturnValue(new Promise((resolve) => (read = resolve)));
      git.cleanWorker.mockResolvedValue({ folderKept: false });
      const entry = pastWorker("w1");
      await showPast(user, entry);
      await user.click(screen.getByRole("button", { name: "Open Worker w1" }));
      await user.click(screen.getByRole("button", { name: "Clean up…" }));
      const dialog = screen.getByRole("alertdialog", { name: "Clean up Worker w1?" });
      const go = within(dialog).getByRole("button", { name: "Clean up" });
      expect(go).toBeDisabled();
      await act(async () =>
        read([
          changes({
            uncommitted: 2,
            merged: false,
            commits: [
              { sha: "a81e0d2", subject: "One" },
              { sha: "7c3b5f0", subject: "Two" },
              { sha: "19de44b", subject: "Three" },
            ],
          }),
        ]),
      );
      expect(
        within(dialog).getByText(
          "The folder has uncommitted changes in 2 files. They are lost if you remove it.",
        ),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByText("rim/frontend-w1 has 3 commits that aren't merged into main."),
      ).toBeInTheDocument();
      expect(go).toBeDisabled();
      await user.click(
        within(dialog).getByRole("checkbox", { name: "Remove the uncommitted changes too" }),
      );
      expect(go).toBeDisabled();
      await user.click(within(dialog).getByRole("checkbox", { name: "Lose those commits too" }));
      expect(go).toBeEnabled();
      await user.click(go);
      expect(git.cleanWorker).toHaveBeenCalledWith(entry.worktree, entry.bases, {
        keepBranch: false,
        discardUncommitted: true,
        discardIgnored: false,
        discardUnmerged: true,
      });
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(useWorkerHistoryStore.getState().workers[0].cleaned).toBe("all");
      expect(useWorkerHistoryStore.getState().workers[0].folderKept).toBe(false);
      expect(toastTitles()).toContain("Cleaned up Worker w1.");
    });

    it("keeps the result's folderKept on the entry and says the folder stayed", async () => {
      const user = userEvent.setup();
      git.workerChanges.mockResolvedValue([
        changes({ repo: "rim-ui" }),
        changes({ repo: "rim-server" }),
      ]);
      git.cleanWorker.mockResolvedValue({ folderKept: true });
      await showPast(user, pastWorker("w1", { repos: ["rim-ui", "rim-server"] }));
      await user.click(screen.getByRole("button", { name: "Open Worker w1" }));
      await user.click(screen.getByRole("button", { name: "Clean up…" }));
      const dialog = screen.getByRole("alertdialog");
      const go = within(dialog).getByRole("button", { name: "Clean up" });
      await waitFor(() => expect(go).toBeEnabled());
      await user.click(go);
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(useWorkerHistoryStore.getState().workers[0]).toMatchObject({
        cleaned: "all",
        folderKept: true,
      });
      expect(toastTitles()).toContain(
        "Cleaned up Worker w1. Its folder still holds files the worker wrote or changed.",
      );
    });

    it("asks for both boxes when git couldn't read a folder's status, and checks again", async () => {
      const user = userEvent.setup();
      git.workerChanges.mockResolvedValue([
        changes({ repo: "rim-ui", statusRead: false }),
        changes({ repo: "rim-server" }),
      ]);
      git.cleanWorker.mockResolvedValue({ folderKept: false });
      const entry = pastWorker("w1", { repos: ["rim-ui", "rim-server"] });
      await showPast(user, entry);
      await user.click(screen.getByRole("button", { name: "Open Worker w1" }));
      await user.click(screen.getByRole("button", { name: "Clean up…" }));
      const dialog = screen.getByRole("alertdialog");
      const go = within(dialog).getByRole("button", { name: "Clean up" });
      expect(
        await within(dialog).findByText(
          "Git couldn't read whether the rim-ui folder has uncommitted changes or files it ignores. Cleaning up removes whatever is in it.",
        ),
      ).toBeInTheDocument();
      const uncommitted = within(dialog).getByRole("checkbox", {
        name: "Remove the uncommitted changes too",
      });
      const ignored = within(dialog).getByRole("checkbox", {
        name: "Remove the ignored files too",
      });
      expect(go).toBeDisabled();
      await user.click(uncommitted);
      expect(go).toBeDisabled();
      await user.click(ignored);
      expect(go).toBeEnabled();

      git.workerChanges.mockResolvedValue([
        changes({ repo: "rim-ui", statusRead: false }),
        changes({ repo: "rim-server", statusRead: false }),
      ]);
      await user.click(within(dialog).getByRole("button", { name: "Check again" }));
      expect(git.workerChanges).toHaveBeenCalledTimes(2);
      expect(
        await within(dialog).findByText(
          "Git couldn't read whether the rim-ui and rim-server folders have uncommitted changes or files it ignores. Cleaning up removes whatever is in it.",
        ),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole("checkbox", { name: "Remove the uncommitted changes too" }),
      ).not.toBeChecked();
      expect(
        within(dialog).getByRole("checkbox", { name: "Remove the ignored files too" }),
      ).not.toBeChecked();
      expect(go).toBeDisabled();
      await user.click(
        within(dialog).getByRole("checkbox", { name: "Remove the uncommitted changes too" }),
      );
      await user.click(
        within(dialog).getByRole("checkbox", { name: "Remove the ignored files too" }),
      );
      await user.click(go);
      expect(git.cleanWorker).toHaveBeenCalledWith(entry.worktree, entry.bases, {
        keepBranch: false,
        discardUncommitted: true,
        discardIgnored: true,
        discardUnmerged: false,
      });
    });

    it("names the folder git couldn't read without a repository for one repository", async () => {
      const user = userEvent.setup();
      git.workerChanges.mockResolvedValue([changes({ statusRead: false })]);
      await showPast(user, pastWorker("w1"));
      await user.click(screen.getByRole("button", { name: "Open Worker w1" }));
      await user.click(screen.getByRole("button", { name: "Clean up…" }));
      expect(
        await within(screen.getByRole("alertdialog")).findByText(
          "Git couldn't read whether the folder has uncommitted changes or files it ignores. Cleaning up removes whatever is in it.",
        ),
      ).toBeInTheDocument();
    });

    it("keeps the branch when asked, without the unmerged box", async () => {
      const user = userEvent.setup();
      git.workerChanges.mockResolvedValue([
        changes({ merged: false, mergedInto: null, commits: [{ sha: "a81e0d2", subject: "One" }] }),
      ]);
      git.cleanWorker.mockResolvedValue({ folderKept: false });
      const entry = pastWorker("w1");
      await showPast(user, entry);
      await user.click(screen.getByRole("button", { name: "Open Worker w1" }));
      await user.click(screen.getByRole("button", { name: "Clean up…" }));
      const dialog = screen.getByRole("alertdialog");
      const go = within(dialog).getByRole("button", { name: "Clean up" });
      await within(dialog).findByText(
        "rim/frontend-w1 has 1 commit that aren't merged into the commit checked out.",
      );
      expect(go).toBeDisabled();
      await user.click(
        within(dialog).getByRole("checkbox", { name: "Keep the branch, remove only the folder" }),
      );
      expect(within(dialog).queryByRole("checkbox", { name: "Lose those commits too" })).toBeNull();
      expect(go).toBeEnabled();
      await user.click(go);
      expect(git.cleanWorker).toHaveBeenCalledWith(entry.worktree, entry.bases, {
        keepBranch: true,
        discardUncommitted: false,
        discardIgnored: false,
        discardUnmerged: false,
      });
      await waitFor(() =>
        expect(useWorkerHistoryStore.getState().workers[0].cleaned).toBe("folder"),
      );
    });

    it("asks before removing the files git ignores, naming the first ones as plain text", async () => {
      const user = userEvent.setup();
      git.workerChanges.mockResolvedValue([
        changes({
          repo: "rim-ui",
          ignored: 7,
          ignoredPaths: ["dist/", "node_modules/", "work.secret\u202e"],
        }),
        changes({ repo: "rim-server", ignored: 4, ignoredPaths: ["a", "b", "c", "target/"] }),
      ]);
      git.cleanWorker.mockResolvedValue({ folderKept: false });
      const entry = pastWorker("w1", { repos: ["rim-ui", "rim-server"] });
      await showPast(user, entry);
      await user.click(screen.getByRole("button", { name: "Open Worker w1" }));
      await user.click(screen.getByRole("button", { name: "Clean up…" }));
      const dialog = screen.getByRole("alertdialog");
      const go = within(dialog).getByRole("button", { name: "Clean up" });
      const warning = await within(dialog).findByText(/files and folders git ignores/);
      expect(warning.textContent).toMatch(
        /^The folder has 11 files and folders git ignores, which are removed with it: rim-ui\/dist\/, rim-ui\/node_modules\/, rim-ui\/work\.secret.*, rim-server\/a, rim-server\/b, and more\.$/,
      );
      expect(warning.textContent).not.toContain("\u202e");
      expect(go).toBeDisabled();
      await user.click(
        within(dialog).getByRole("checkbox", { name: "Remove the ignored files too" }),
      );
      expect(go).toBeEnabled();
      await user.click(go);
      expect(git.cleanWorker).toHaveBeenCalledWith(entry.worktree, entry.bases, {
        keepBranch: false,
        discardUncommitted: false,
        discardIgnored: true,
        discardUnmerged: false,
      });
    });

    it("lists a removed team's past workers under a fold of their own, with the team's name", async () => {
      const user = userEvent.setup();
      useWorkerHistoryStore.setState({
        workers: [
          pastWorker("w1"),
          pastWorker("gone", { teamId: "t-security", teamName: "Security" }),
        ],
      });
      show();
      expect(
        within(team("Frontend")).getByRole("button", { name: /^Past workers/ }),
      ).toHaveTextContent("Past workers· 1");
      const fold = screen.getByRole("button", { name: /^Past workers of removed teams/ });
      expect(fold).toHaveTextContent("Past workers of removed teams· 1");
      expect(fold).toHaveAttribute("aria-expanded", "false");
      await user.click(fold);
      expect(useTeamFoldStore.getState().pastOpen).toEqual({
        [teamFoldKey("relay", "removed")]: true,
      });
      const item = screen.getByRole("listitem", { name: "Worker gone" });
      expect(within(item).getByText(/^Security · Codex · gpt-5\.5 · /)).toBeInTheDocument();
    });

    it("shows no removed teams' fold while every entry's team is there", () => {
      useWorkerHistoryStore.setState({ workers: [pastWorker("w1")] });
      show();
      expect(screen.queryByRole("button", { name: /^Past workers of removed teams/ })).toBeNull();
    });

    it("lists every past worker with its team's name while teams are off", () => {
      useWorkerHistoryStore.setState({
        workers: [
          pastWorker("w1", { startedAt: "2026-12-10T09:00:00.000Z" }),
          pastWorker("ops", { teamId: "t-ops", teamName: "DevOps" }),
          pastWorker("gone", { teamId: "t-security", teamName: "Security" }),
        ],
      });
      show(project(false));
      expect(screen.queryByRole("heading", { name: "Agent teams" })).toBeNull();
      expect(screen.getByRole("heading", { level: 2, name: "Past workers" })).toBeInTheDocument();
      const items = screen.getAllByTestId("past-worker");
      expect(items.map((item) => item.getAttribute("aria-label"))).toEqual([
        "Worker ops",
        "Worker gone",
        "Worker w1",
      ]);
      expect(within(items[0]).getByText(/^DevOps · Codex/)).toBeInTheDocument();
      expect(within(items[1]).getByText(/^Security · Codex/)).toBeInTheDocument();
      expect(within(items[2]).getByText(/^Frontend · Codex/)).toBeInTheDocument();
      expect(
        screen.getAllByText(
          "Kept on this device, the last 50 per project. Forget removes an entry, not its folder or branch.",
        ),
      ).toHaveLength(1);
    });

    it("shows a team's entries without its name in the team's own list", async () => {
      const user = userEvent.setup();
      await showPast(user, pastWorker("w1"));
      const item = screen.getByRole("listitem", { name: "Worker w1" });
      expect(within(item).getByText(/^Codex · gpt-5\.5 · /)).toBeInTheDocument();
    });

    it("shows why a clean-up failed, and changes nothing", async () => {
      const user = userEvent.setup();
      git.workerChanges.mockResolvedValue([changes()]);
      git.cleanWorker.mockRejectedValue(new Error("git refused to remove the worktree."));
      await showPast(user, pastWorker("w1"));
      await user.click(screen.getByRole("button", { name: "Open Worker w1" }));
      await user.click(screen.getByRole("button", { name: "Clean up…" }));
      const dialog = screen.getByRole("alertdialog");
      const go = within(dialog).getByRole("button", { name: "Clean up" });
      await waitFor(() => expect(go).toBeEnabled());
      await user.click(go);
      expect(
        await within(dialog).findByText("git refused to remove the worktree."),
      ).toBeInTheDocument();
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();
      expect(useWorkerHistoryStore.getState().workers[0].cleaned).toBeNull();
    });

    it("reads git again after a refusal, so the dialog asks for what changed meanwhile", async () => {
      const user = userEvent.setup();
      git.workerChanges
        .mockResolvedValueOnce([changes()])
        .mockResolvedValue([changes({ ignored: 1, ignoredPaths: ["out.log"] })]);
      git.cleanWorker.mockRejectedValue(
        new Error("The worker's folder has files git ignores, such as build output."),
      );
      await showPast(user, pastWorker("w1"));
      await user.click(screen.getByRole("button", { name: "Open Worker w1" }));
      await user.click(screen.getByRole("button", { name: "Clean up…" }));
      const dialog = screen.getByRole("alertdialog");
      expect(within(dialog).getByRole("button", { name: "Check again" })).toBeInTheDocument();
      const go = within(dialog).getByRole("button", { name: "Clean up" });
      await waitFor(() => expect(go).toBeEnabled());
      await user.click(go);
      expect(await within(dialog).findByText(/has files git ignores/)).toBeInTheDocument();
      const box = await within(dialog).findByRole("checkbox", {
        name: "Remove the ignored files too",
      });
      expect(git.workerChanges).toHaveBeenCalledTimes(2);
      expect(go).toBeDisabled();
      await user.click(box);
      expect(go).toBeEnabled();
    });
  });
});
