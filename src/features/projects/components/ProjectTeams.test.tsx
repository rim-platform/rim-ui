import { act, render, screen, within } from "@testing-library/react";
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

import { useShellStore } from "../../../shell/state/useShellStore";
import type {
  AgentSession,
  AgentSessionSnapshot,
  AgentSessionStatus,
  TranscriptItem,
} from "../../agents/acp/agentSession";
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

const FRONT_LEAD: SessionTeam = { role: "lead", teamId: "t-front" };

function worker(branch: string, teamId = "t-front"): SessionTeam {
  return {
    role: "worker",
    teamId,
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

describe("the project's agent teams", () => {
  beforeEach(() => {
    platform.current = "desktop";
    useAgentProgramsStore.setState({ profiles: [CLAUDE] });
    useTeamFoldStore.setState({ folded: {} });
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
    vi.clearAllMocks();
  });

  it("shows nothing with teams off, or on the web", () => {
    const { unmount } = show(project(false));
    expect(screen.queryByRole("heading", { name: "Agent teams" })).toBeNull();
    unmount();
    platform.current = "web";
    show();
    expect(screen.queryByRole("heading", { name: "Agent teams" })).toBeNull();
  });

  it("asks for a team when there is none, and opens the settings", async () => {
    const user = userEvent.setup();
    show(project(true, []));
    expect(
      screen.getByText(
        "Make a team for each kind of work, such as Frontend, DevOps or Security, and choose what its lead may start.",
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
      within(front).getByText("3 of 3 workers running · reports to #frontend · 53k context"),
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
    expect(within(front).queryByRole("button", { name: "Start lead" })).toBeNull();
    expect(within(team("DevOps")).getByText("0 of 3 workers running")).toBeInTheDocument();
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
    expect(within(front).getByText(/Lead ready · 2 workers/)).toBeInTheDocument();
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
      within(dialog).getByText("Its lead and workers stop. Their folders and branches stay."),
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

  it("offers Reopen for a lead that is not running and can be reopened", () => {
    useAgentSessionsStore.getState().upsert({
      key: "old-lead",
      profileId: CLAUDE.id,
      agentName: "Claude Code",
      cwd: "/home/a/relay",
      acpSessionId: "acp-old",
      title: "Earlier plan",
      customTitle: null,
      startedAt: "2026-12-10T10:00:00.000Z",
      lastActivityAt: "2026-12-10T11:00:00.000Z",
      canReopen: true,
      projectId: "relay",
      team: FRONT_LEAD,
    });
    show();
    const front = team("Frontend");
    expect(within(front).getByText("Earlier plan")).toBeInTheDocument();
    expect(within(front).getByText("Not running")).toBeInTheDocument();
    expect(within(front).getByRole("button", { name: "Reopen" })).toBeInTheDocument();
    expect(within(front).getByRole("button", { name: "Start lead" })).toBeInTheDocument();
    expect(within(front).queryByRole("button", { name: "Stop team…" })).toBeNull();
  });

  it("shows a member's change as it happens", () => {
    const lead = put("lead", new FakeSession("working", "Ship it"), FRONT_LEAD);
    show();
    expect(within(team("Frontend")).getByText("Working")).toBeInTheDocument();
    act(() => lead.set({ status: "waiting" }));
    expect(within(team("Frontend")).getByText("Waits for you")).toBeInTheDocument();
  });
});
