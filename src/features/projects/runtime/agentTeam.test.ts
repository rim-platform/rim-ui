import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../agents/acp/agentRunner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../agents/acp/agentRunner")>()),
  ...(await import("../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
  allowedAgentPrograms: vi.fn(() => Promise.resolve([])),
  findAgentPrograms: vi.fn((names: string[]) => Promise.resolve(names.map(() => null))),
}));
vi.mock("../../notifications/runtime/desktopNotification", () => ({
  showDesktopNotification: vi.fn(() => Promise.resolve()),
}));
const git = vi.hoisted(() => ({ cleanWorker: vi.fn() }));
vi.mock("../../agents/acp/workerFolder", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../agents/acp/workerFolder")>()),
  ...git,
}));

import { fakeAcpAgent as agent, helloAnswer } from "../../../test/fakeAcpAgent";
import type {
  AgentSession,
  AgentSessionSnapshot,
  AgentSessionStatus,
  TranscriptItem,
} from "../../agents/acp/agentSession";
import type { WorkerFolder } from "../../agents/acp/workerFolder";
import {
  useAgentProgramsStore,
  type AgentProgramProfile,
} from "../../agents/state/useAgentProgramsStore";
import {
  agentSessionOf,
  endLeadWorkers,
  renameAgentSession,
  reopenAgentSession,
  retryAgentSession,
  setAgentSessionDepsForTests,
  startAgentSession,
  stopAllAgentSessions,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
  type SessionStartOptions,
  type SessionTeam,
} from "../../agents/state/useAgentSessionsStore";
import {
  useConnectedAgentsStore,
  type ConnectedAgent,
} from "../../agents/state/useConnectedAgentsStore";
import { makeProject } from "../__fixtures__/projects";
import type { AgentTeam, ProjectTeams } from "../state/projectTeam";
import { useProjectsStore } from "../state/useProjectsStore";
import { useWorkerHistoryStore } from "../state/useWorkerHistoryStore";
import {
  WORKER_READ_BUDGET,
  WORKER_REPORT_LINE,
  WORKER_RESULT_LENGTH,
  WORKER_START_BUDGET_MS,
  applyTeamSettings,
  leadSlug,
  leadStartsVersion,
  listWorkers,
  messageWorker,
  onLeadStartsChange,
  projectTeamViews,
  readWorker,
  runningTeamIds,
  startLeadSession,
  startWorker,
  stopLeadText,
  stopTeam,
  stopWorker,
  waitForWorkers,
  workerPrograms,
  workerPrompt,
  type LeadStartInput,
  type LeadView,
  type TeamDeps,
  type WorkerStartConfirmation,
  type WorkerStartDecision,
} from "./agentTeam";
import { cleanPastEntry, cleanUpRefusal } from "./pastWorkerActions";

function profile(id: string, name: string, extra: Partial<AgentProgramProfile> = {}) {
  return {
    id,
    name,
    program: `/usr/bin/${id}`,
    resolvedProgram: `/usr/bin/${id}`,
    args: [],
    defaultFolder: null,
    presetId: null,
    agentId: `own-${id}`,
    token: `rimagent_own-token-of-${id}`,
    addedAt: "2026-12-10T10:00:00.000Z",
    ...extra,
  } satisfies AgentProgramProfile;
}

const CLAUDE = profile("p-claude", "Claude Code", {
  knownModels: {
    configId: "model",
    options: [
      { value: "opus", name: "Opus", description: null },
      { value: "sonnet", name: "Sonnet", description: "Fast" },
    ],
    current: "opus",
    seenAt: "2026-12-10T10:00:00.000Z",
  },
});
const CODEX = profile("p-codex", "Codex", {
  knownModels: {
    configId: null,
    options: [
      { value: "gpt-5", name: "GPT-5", description: null },
      { value: "o3", name: "o3", description: null },
      { value: "o4", name: "o4", description: null },
    ],
    current: null,
    seenAt: "2026-12-10T10:00:00.000Z",
  },
});
const GEMINI = profile("p-gemini", "Gemini");

const FRONTEND: AgentTeam = {
  id: "t-front",
  name: "Frontend",
  programs: {
    "p-claude": { models: "any", defaultModel: null },
    "p-codex": { models: ["gpt-5", "o3"], defaultModel: null },
    "p-gone": { models: "any", defaultModel: null },
  },
  maxWorkers: 2,
  reportChannel: null,
  leadInstructions: "",
  workerInstructions: "",
};
const DEVOPS: AgentTeam = {
  id: "t-ops",
  name: "DevOps",
  programs: { "p-claude": { models: "any", defaultModel: null } },
  maxWorkers: 1,
  reportChannel: null,
  leadInstructions: "",
  workerInstructions: "",
};
const TEAMS: ProjectTeams = { on: true, teams: [FRONTEND, DEVOPS] };

const LEAD: ConnectedAgent = {
  id: "lead-agent",
  name: "Claude Code lead in Relay",
  tokenHash: "hash-lead",
  pairedAt: "2026-12-10T10:00:00.000Z",
  grants: {},
  pluginApprovals: {},
  commandApprovals: [],
  projectId: "relay",
  leadOf: "t-front",
  leadKey: "lead-front",
};
/** A lead of the project's other team. */
const OTHER_LEAD: ConnectedAgent = {
  ...LEAD,
  id: "other-lead",
  name: "Codex, DevOps lead in Relay",
  leadOf: "t-ops",
  leadKey: "lead-ops",
};
/** A lead of the same team as {@link LEAD}, of another program. */
const SAME_TEAM_LEAD: ConnectedAgent = {
  ...LEAD,
  id: "same-team-lead",
  name: "Codex, Frontend lead in Relay",
  leadKey: "lead-front-2",
};
const FRONT_LEAD: SessionTeam = { role: "lead", teamId: "t-front", folder: null };
const OPS_LEAD: SessionTeam = { role: "lead", teamId: "t-ops", folder: null };

/** The folder made for a lead. */
const LEAD_FOLDER: WorkerFolder = {
  folder: "/home/a/relay.rim-workers/frontend-search-aaaaaa/web",
  worktree: "/home/a/relay.rim-workers/frontend-search-aaaaaa",
  branch: "rim/frontend-search-aaaaaa",
  repos: [],
  bases: [{ repo: "", repository: "/home/a/relay", sha: "b".repeat(40), branch: "master" }],
};
const FOLDER_LEAD: SessionTeam = { role: "lead", teamId: "t-front", folder: LEAD_FOLDER };

const FOLDER: WorkerFolder = {
  folder: "/home/a/relay-workers/fix-build-abc123",
  worktree: "/home/a/relay-workers/fix-build-abc123",
  branch: "rim/fix-build-abc123",
  repos: [],
  bases: [{ repo: "", repository: "/home/a/relay", sha: "a".repeat(40), branch: "main" }],
};

function workerTeam(lead: ConnectedAgent = LEAD, branch = FOLDER.branch): SessionTeam {
  return {
    role: "worker",
    teamId: lead.leadOf!,
    leadKey: lead.leadKey!,
    branch,
    worktree: FOLDER.worktree,
    leadName: lead.name,
  };
}

/** A command running in a worker's background. */
const COMMAND: AgentSessionSnapshot["background"][number] = {
  id: "task",
  name: "npm test",
  isCommand: true,
  toolCallId: null,
  startedAt: 0,
  canStop: true,
  stopping: false,
};

interface FakeSnapshot {
  status: AgentSessionStatus;
  transcript: TranscriptItem[];
  error: string | null;
  profileId: string | null;
  name: string;
  cwd: string | null;
  title: string | null;
  configOptions: AgentSessionSnapshot["configOptions"];
  models: AgentSessionSnapshot["models"];
  usage: AgentSessionSnapshot["usage"];
  background: AgentSessionSnapshot["background"];
}

/** A session that only holds a snapshot, which the test changes. */
class FakeSession {
  snapshot: FakeSnapshot;
  readonly listeners = new Set<() => void>();
  readonly prompt = vi.fn((_text: string, _context?: unknown, _fromLead?: string) => {
    this.set({ status: "working" });
    return Promise.resolve("end_turn");
  });
  readonly stop = vi.fn(() => {
    this.set({ status: "ended" });
    return Promise.resolve();
  });

  constructor(status: AgentSessionStatus = "ready", transcript: TranscriptItem[] = []) {
    this.snapshot = {
      status,
      transcript,
      error: null,
      profileId: CLAUDE.id,
      name: CLAUDE.name,
      cwd: FOLDER.folder,
      title: null,
      configOptions: [],
      models: null,
      usage: null,
      background: [],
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

  set(patch: Partial<FakeSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of [...this.listeners]) listener();
  }
}

/** Puts `session` in memory under `key` with its team place and project. */
function put(key: string, session: FakeSession, team: SessionTeam | null, projectId = "relay") {
  useRunningAgentSessionsStore.setState((state) => ({
    sessions: { ...state.sessions, [key]: session as unknown as AgentSession },
    projectIds: { ...state.projectIds, [key]: projectId },
    teams: team === null ? state.teams : { ...state.teams, [key]: team },
  }));
  return session;
}

/** Puts a live lead session of each team in memory, as while both leads run. */
function leadsLive() {
  put("lead-front", new FakeSession("working"), FRONT_LEAD);
  put("lead-ops", new FakeSession("working"), OPS_LEAD);
}

/** Keeps the project with both teams, `patch` applied to the Frontend team and `on` to teams. */
function setTeam(patch: Partial<AgentTeam> & { on?: boolean } = {}, local = {}) {
  const { on = true, ...team } = patch;
  useProjectsStore.setState({
    projects: [
      makeProject(
        "relay",
        "Relay",
        { w1: { all: false, channelIds: ["c1"] } },
        {
          folder: "/home/a/relay",
          teams: { on, teams: [{ ...FRONTEND, ...team }, DEVOPS] },
          ...local,
        },
      ),
    ],
    lastOpenedId: null,
  });
}

/**
 * Test dependencies: a folder maker, a start that holds a fake session under `key`, and a
 * confirmation.
 */
function fakes(decision: WorkerStartDecision = "refused", key = "w-new") {
  const session = new FakeSession("starting");
  const made = vi.fn((_folder: string, _slug: string, _repos?: readonly string[], _from?: string) =>
    Promise.resolve(FOLDER),
  );
  const start = vi.fn(
    (
      started: AgentProgramProfile,
      _cwd: string,
      projectId: string | null = null,
      _name = "",
      options: SessionStartOptions = { team: null },
    ) => {
      session.snapshot = { ...session.snapshot, profileId: started.id, name: started.name };
      put(key, session, options.team, projectId ?? "");
      return key;
    },
  );
  const confirm = vi.fn((_request: WorkerStartConfirmation, _signal: AbortSignal) =>
    Promise.resolve(decision),
  );
  const stop = vi.fn((_key: string) => Promise.resolve());
  const deps: Partial<TeamDeps> = {
    makeWorkerFolder: made,
    startAgentSession: start,
    stopAgentSession: stop,
    confirm,
  };
  return { session, made, start, confirm, stop, deps };
}

const TASK = { program: CLAUDE.id, name: "Fix build", task: "Make the build pass." };

/** {@link TASK}'s task as a worker of the Frontend team without worker instructions gets it. */
const TASK_PROMPT = `Make the build pass.\n\nFrom RIM, for the Frontend team:\n${WORKER_REPORT_LINE}`;

/** Starts a worker with `deps` and makes its fake session ready once it was started. */
async function startedWorker(
  input: Parameters<typeof startWorker>[1],
  use: ReturnType<typeof fakes>,
  lead: ConnectedAgent = LEAD,
) {
  const pending = startWorker(lead, input, use.deps);
  await vi.waitFor(() => expect(use.start).toHaveBeenCalled());
  use.session.set({ status: "ready" });
  return pending;
}

const refused = (message: string) => ({ ok: false, message });

describe("agent teams", () => {
  beforeEach(() => {
    useAgentProgramsStore.setState({ profiles: [CLAUDE, CODEX, GEMINI] });
    useConnectedAgentsStore.setState({ agents: [] });
    setTeam();
  });

  afterEach(async () => {
    vi.useRealTimers();
    await stopAllAgentSessions();
    useAgentSessionsStore.setState({ recent: [] });
    useAgentProgramsStore.setState({ profiles: [] });
    useConnectedAgentsStore.setState({ agents: [] });
    useProjectsStore.setState({ projects: [], lastOpenedId: null });
    useWorkerHistoryStore.setState({ workers: [] });
  });

  describe("starting a lead", () => {
    const START = { projectId: "relay", teamId: "t-front", slug: "frontend-search-aaaaaa" };

    /** {@link fakes} whose folder maker makes a lead's folder, holding the lead under `key`. */
    function leadFakes(key = "lead-new") {
      const use = fakes("refused", key);
      use.made.mockImplementation(() => Promise.resolve(LEAD_FOLDER));
      return use;
    }

    it("refuses a project that is gone, with teams off, a team that is gone, or without a folder", async () => {
      const { deps, start, made } = leadFakes();
      expect(await startLeadSession(CLAUDE, { ...START, projectId: "gone" }, deps)).toEqual(
        refused("The project is gone."),
      );
      setTeam({ on: false });
      expect(await startLeadSession(CLAUDE, START, deps)).toEqual(
        refused("Agent teams are off in this project."),
      );
      setTeam();
      expect(await startLeadSession(CLAUDE, { ...START, teamId: "t-gone" }, deps)).toEqual(
        refused("This team is gone."),
      );
      setTeam({}, { folder: null });
      expect(await startLeadSession(CLAUDE, START, deps)).toEqual(
        refused("The project has no folder."),
      );
      expect(made).not.toHaveBeenCalled();
      expect(start).not.toHaveBeenCalled();
    });

    it("starts it in a worktree of its own, with the repositories named", async () => {
      const { deps, start, made } = leadFakes();
      expect(
        await startLeadSession(
          CLAUDE,
          { ...START, name: "Search", repos: ["rim-ui", "rim-server"] },
          deps,
        ),
      ).toEqual({ ok: true, value: "lead-new" });
      expect(made).toHaveBeenCalledWith("/home/a/relay", "frontend-search-aaaaaa", [
        "rim-ui",
        "rim-server",
      ]);
      expect(start).toHaveBeenCalledWith(CLAUDE, LEAD_FOLDER.folder, "relay", "Search", {
        team: FOLDER_LEAD,
      });
    });

    it("runs two leads of one team at once, also when both start at the same time", async () => {
      const first = leadFakes("lead-a");
      const second = leadFakes("lead-b");
      const results = await Promise.all([
        startLeadSession(CLAUDE, START, first.deps),
        startLeadSession(CODEX, { ...START, slug: "frontend-lead-bbbbbb" }, second.deps),
      ]);
      expect(results).toEqual([
        { ok: true, value: "lead-a" },
        { ok: true, value: "lead-b" },
      ]);
      expect(projectTeamViews("relay")[0].leads.map((lead) => lead.key)).toEqual([
        "lead-a",
        "lead-b",
      ]);
    });

    it("says why the folder could not be made", async () => {
      const { deps, start, made } = leadFakes();
      made.mockRejectedValueOnce(new Error("Git took too long to answer. Try again."));
      expect(await startLeadSession(CLAUDE, START, deps)).toEqual(
        refused("Git took too long to answer. Try again."),
      );
      expect(start).not.toHaveBeenCalled();
    });

    it("refuses and lists the folder left when the team, its teams or the program goes during git", async () => {
      const listed = "Its folder is listed on the project's page.";
      const left = `Its folder was left at ${LEAD_FOLDER.folder}, on branch ${LEAD_FOLDER.branch}.`;
      const cases: [() => void, string, string?][] = [
        [
          () => useProjectsStore.getState().setTeams("relay", { on: true, teams: [DEVOPS] }),
          "This team is gone.",
        ],
        [() => setTeam({ on: false }), "Agent teams are off in this project."],
        [() => useProjectsStore.setState({ projects: [] }), "The project is gone.", left],
        [
          () => useAgentProgramsStore.setState({ profiles: [CODEX] }),
          "That agent program was removed from Settings > Agents.",
        ],
      ];
      for (const [change, sentence, where = listed] of cases) {
        setTeam();
        useWorkerHistoryStore.setState({ workers: [] });
        useAgentProgramsStore.setState({ profiles: [CLAUDE, CODEX, GEMINI] });
        const { deps, start, made } = leadFakes();
        made.mockImplementationOnce(() => {
          change();
          return Promise.resolve(LEAD_FOLDER);
        });
        expect(await startLeadSession(CLAUDE, START, deps)).toEqual(
          refused(`${sentence} ${where}`),
        );
        expect(start).not.toHaveBeenCalled();
        const { workers } = useWorkerHistoryStore.getState();
        expect(workers).toHaveLength(where === listed ? 1 : 0);
      }
    });

    describe("while its folder is being made", () => {
      const LEFT = "This start was cancelled. Its folder is listed on the project's page.";

      /** Starts a lead whose folder the test makes or refuses later. */
      function pendingLead(input: Partial<LeadStartInput> = {}) {
        const use = leadFakes(`lead-${input.slug ?? "new"}`);
        let made: (folder: WorkerFolder) => void = () => {};
        let failed: (error: Error) => void = () => {};
        use.made.mockImplementation(
          () =>
            new Promise((resolve, reject) => {
              made = resolve;
              failed = reject;
            }),
        );
        const result = startLeadSession(CLAUDE, { ...START, ...input }, use.deps);
        return {
          ...use,
          result,
          make: () => made(LEAD_FOLDER),
          fail: (error: Error) => failed(error),
        };
      }
      const starting = () => projectTeamViews("relay").map((view) => view.startingLeads);

      it("counts it as starting in its team until the folder is there, and tells of each change", async () => {
        const told = vi.fn();
        const off = onLeadStartsChange(told);
        expect(starting()).toEqual([0, 0]);
        const before = leadStartsVersion();
        const one = pendingLead();
        const two = pendingLead({ slug: "two" });
        expect(starting()).toEqual([2, 0]);
        expect(told).toHaveBeenCalledTimes(2);
        expect(leadStartsVersion()).not.toBe(before);
        one.make();
        expect(await one.result).toMatchObject({ ok: true });
        expect(starting()).toEqual([1, 0]);
        two.fail(new Error("Git took too long to answer. Try again."));
        expect(await two.result).toEqual(refused("Git took too long to answer. Try again."));
        expect(starting()).toEqual([0, 0]);
        off();
      });

      it("opens no session once the person cancels, and lists the folder left to be cleaned up", async () => {
        const cancel = new AbortController();
        const { result, start, make } = pendingLead({ signal: cancel.signal });
        cancel.abort();
        expect(starting()).toEqual([0, 0]);
        make();
        expect(await result).toEqual(refused(LEFT));
        expect(start).not.toHaveBeenCalled();
        const { workers } = useWorkerHistoryStore.getState();
        expect(workers).toHaveLength(1);
        expect(workers[0]).toMatchObject({
          role: "lead",
          projectId: "relay",
          teamId: "t-front",
          end: "stopped",
          branch: LEAD_FOLDER.branch,
          worktree: LEAD_FOLDER.worktree,
          bases: LEAD_FOLDER.bases,
          cleaned: null,
        });
        expect(workers[0].endedAt).not.toBeNull();
      });

      it("names no folder when git made none, nor asks git once cancelled", async () => {
        const cancel = new AbortController();
        const { result, fail } = pendingLead({ signal: cancel.signal });
        cancel.abort();
        fail(new Error("Git took too long to answer. Try again."));
        expect(await result).toEqual(refused("This start was cancelled."));
        const late = pendingLead({ signal: cancel.signal });
        expect(await late.result).toEqual(refused("This start was cancelled."));
        expect(late.made).not.toHaveBeenCalled();
      });

      it("is cancelled with its team, and not with another team or a change of settings", async () => {
        const front = pendingLead();
        const ops = pendingLead({ teamId: "t-ops", slug: "ops" });
        await applyTeamSettings(
          "relay",
          { on: true, teams: [{ ...FRONTEND, maxWorkers: 4 }, DEVOPS] },
          front.deps,
        );
        expect(starting()).toEqual([1, 1]);
        expect([...runningTeamIds("relay")].sort()).toEqual(["t-front", "t-ops"]);
        await stopTeam("relay", "t-front", front.deps);
        expect(starting()).toEqual([0, 1]);
        expect([...runningTeamIds("relay")]).toEqual(["t-ops"]);
        front.make();
        ops.make();
        expect(await front.result).toEqual(refused(LEFT));
        expect(await ops.result).toMatchObject({ ok: true });
      });

      it("is cancelled when teams are turned off or the project's teams stop", async () => {
        const off = pendingLead();
        await applyTeamSettings("relay", { ...TEAMS, on: false }, off.deps);
        off.make();
        expect(await off.result).toEqual(refused(LEFT));
        setTeam();
        const all = pendingLead();
        await stopTeam("relay", undefined, all.deps);
        all.make();
        expect(await all.result).toEqual(refused(LEFT));
        expect(all.start).not.toHaveBeenCalled();
      });

      it("ignores a cancel after its session started", async () => {
        const cancel = new AbortController();
        const { result, make, stop } = pendingLead({ signal: cancel.signal });
        make();
        expect(await result).toMatchObject({ ok: true });
        cancel.abort();
        expect(stop).not.toHaveBeenCalled();
        expect(starting()).toEqual([0, 0]);
      });
    });

    it("names the folder after the team and what it leads, or lead", () => {
      const suffix = () => "abc123";
      expect(leadSlug("Frontend", "Read receipts", suffix)).toBe("frontend-read-receipts-abc123");
      expect(leadSlug("Frontend", "  ", suffix)).toBe("frontend-lead-abc123");
      expect(leadSlug("Frontend", "")).toMatch(/^frontend-lead-[a-z0-9]{6}$/u);
    });

    it("keeps the lead's instructions for the person's first prompt, and fills no composer", async () => {
      const { deps } = leadFakes();
      await startLeadSession(CLAUDE, START, deps);
      expect(useRunningAgentSessionsStore.getState().leadInstructions).toEqual({});
      setTeam({ leadInstructions: "Plan the work, then start workers." });
      await startLeadSession(CLAUDE, START, deps);
      expect(useRunningAgentSessionsStore.getState().leadInstructions).toEqual({
        "lead-new": null,
      });
      expect(useRunningAgentSessionsStore.getState().fillComposer).toEqual({});
    });

    it("keeps nothing when the lead is refused", async () => {
      setTeam({ leadInstructions: "Plan first." });
      const { deps, made } = leadFakes();
      made.mockRejectedValueOnce(new Error("No."));
      expect(await startLeadSession(CODEX, START, deps)).toMatchObject({ ok: false });
      expect(useRunningAgentSessionsStore.getState().leadInstructions).toEqual({});
    });
  });

  describe("a worker's prompt", () => {
    it("adds the team's name and the report line to the lead's text", () => {
      expect(workerPrompt("Fix the build.", FRONTEND)).toBe(
        `Fix the build.\n\nFrom RIM, for the Frontend team:\n${WORKER_REPORT_LINE}`,
      );
    });

    it("adds the team's worker instructions before the report line", () => {
      expect(
        workerPrompt("Fix the build.", { ...DEVOPS, workerInstructions: "Never push.\nRun lint." }),
      ).toBe(
        `Fix the build.\n\nFrom RIM, for the DevOps team:\nNever push.\nRun lint.\n${WORKER_REPORT_LINE}`,
      );
    });
  });

  describe("the programs a lead may start", () => {
    beforeEach(leadsLive);

    it("lists the allowance's programs that are still added, with their models", () => {
      put("w1", new FakeSession("working"), workerTeam());
      put("w2", new FakeSession("ended"), workerTeam());
      put("w3", new FakeSession("ready"), workerTeam(OTHER_LEAD));
      expect(workerPrograms(LEAD)).toEqual({
        ok: true,
        value: {
          programs: [
            {
              id: "p-claude",
              name: "Claude Code",
              models: "any",
              knownModels: [
                { value: "opus", name: "Opus" },
                { value: "sonnet", name: "Sonnet" },
              ],
            },
            {
              id: "p-codex",
              name: "Codex",
              models: ["gpt-5", "o3"],
              knownModels: [
                { value: "gpt-5", name: "GPT-5" },
                { value: "o3", name: "o3" },
                { value: "o4", name: "o4" },
              ],
            },
          ],
          running: 1,
          maxWorkers: 2,
        },
      });
    });

    it("answers only a team's lead of a project with teams on", () => {
      const { leadOf: _leadOf, ...notLead } = LEAD;
      expect(workerPrograms(notLead)).toEqual(refused("Only a team's lead can start workers."));
      setTeam({ on: false });
      expect(workerPrograms(LEAD)).toEqual(refused("Agent teams are off in this project."));
    });
  });

  describe("starting a worker", () => {
    beforeEach(leadsLive);

    it("refuses an agent that is not a team's lead", async () => {
      const use = fakes();
      const { leadOf: _leadOf, ...notLead } = LEAD;
      const { leadKey: _leadKey, ...noSession } = LEAD;
      const ended = { ...LEAD, leadKey: "lead-gone" };
      for (const caller of [notLead, noSession, ended, { ...LEAD, projectId: null }]) {
        expect(await startWorker(caller, TASK, use.deps)).toEqual(
          refused("Only a team's lead can start workers."),
        );
      }
      expect(use.start).not.toHaveBeenCalled();
    });

    it("refuses when the project is gone or teams are off", async () => {
      const use = fakes();
      setTeam({ on: false });
      expect(await startWorker(LEAD, TASK, use.deps)).toEqual(
        refused("Agent teams are off in this project."),
      );
      useProjectsStore.setState({ projects: [] });
      expect(await startWorker(LEAD, TASK, use.deps)).toEqual(refused("The project is gone."));
    });

    it("refuses a program that is not added", async () => {
      const use = fakes();
      expect(await startWorker(LEAD, { ...TASK, program: "p-gone" }, use.deps)).toEqual(
        refused("There is no agent program with that id. List them with rim_list_worker_programs."),
      );
    });

    it("refuses a worker without a name or a task, or with too long a one", async () => {
      const use = fakes();
      const sentence = refused("Give the worker a name and a task.");
      for (const input of [
        { ...TASK, name: "   " },
        { ...TASK, task: "" },
        { ...TASK, name: "n".repeat(81) },
        { ...TASK, task: "t".repeat(20_001) },
      ]) {
        expect(await startWorker(LEAD, input, use.deps)).toEqual(sentence);
      }
      expect(use.made).not.toHaveBeenCalled();
    });

    it("refuses a model the program does not offer", async () => {
      const use = fakes();
      expect(await startWorker(LEAD, { ...TASK, model: "gpt-5" }, use.deps)).toEqual(
        refused("That program doesn't offer that model."),
      );
      expect(
        await startWorker(LEAD, { ...TASK, program: GEMINI.id, model: "x" }, use.deps),
      ).toEqual(refused("That program doesn't offer that model."));
    });

    it("starts within the allowance without asking, in a new worktree, and sends the task as the lead's", async () => {
      const use = fakes();
      const result = await startedWorker({ ...TASK, name: "  Fix build ", model: "sonnet" }, use);
      expect(use.confirm).not.toHaveBeenCalled();
      expect(use.made).toHaveBeenCalledWith(
        "/home/a/relay",
        expect.stringMatching(/^frontend-fix-build-[a-z0-9]{6}$/u),
        undefined,
        undefined,
      );
      expect(use.start).toHaveBeenCalledWith(CLAUDE, FOLDER.folder, "relay", "Fix build", {
        team: workerTeam(),
        model: { configId: "model", value: "sonnet" },
      });
      expect(use.session.prompt).toHaveBeenCalledWith(
        TASK_PROMPT,
        undefined,
        "Claude Code lead in Relay",
      );
      expect(result).toEqual({
        ok: true,
        value: {
          id: "w-new",
          name: "Fix build",
          program: "Claude Code",
          programId: "p-claude",
          model: "sonnet",
          status: "working",
          backgroundCommands: 0,
          folder: FOLDER.folder,
          branch: FOLDER.branch,
          repos: [],
          lastActivityAt: expect.any(String),
        },
      });
    });

    it("passes the lead's repos on, and keeps the folder's repos in the worker's info", async () => {
      const use = fakes();
      use.made.mockResolvedValue({ ...FOLDER, repos: ["rim-ui", "rim-server"] });
      const result = await startedWorker({ ...TASK, repos: ["rim-ui", "rim-server"] }, use);
      expect(use.made).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(String),
        ["rim-ui", "rim-server"],
        undefined,
      );
      expect(result).toMatchObject({ ok: true, value: { repos: ["rim-ui", "rim-server"] } });
      expect(use.start.mock.calls[0][4]).toMatchObject({
        team: { role: "worker", repos: ["rim-ui", "rim-server"] },
      });
    });

    it("passes no repos when the lead named none", async () => {
      const use = fakes();
      await startedWorker(TASK, use);
      expect(use.made.mock.calls[0][2]).toBeUndefined();
    });

    it("takes the allowance's first model when none is given, else the program's default", async () => {
      const codex = fakes();
      await startedWorker({ ...TASK, program: CODEX.id }, codex);
      expect(codex.start.mock.calls[0][4]).toMatchObject({
        model: { configId: null, value: "gpt-5" },
      });
      await stopAllAgentSessions();
      leadsLive();
      const claude = fakes();
      const result = await startedWorker(TASK, claude);
      expect(claude.start.mock.calls[0][4]).toMatchObject({ model: null });
      expect(result.ok && result.value.model).toBeNull();
    });

    it("takes the team's default model of the program first when none is given", async () => {
      setTeam({
        programs: {
          "p-claude": { models: "any", defaultModel: "sonnet" },
          "p-codex": { models: ["gpt-5", "o3"], defaultModel: "o3" },
        },
      });
      const codex = fakes();
      const result = await startedWorker({ ...TASK, program: CODEX.id }, codex);
      expect(codex.confirm).not.toHaveBeenCalled();
      expect(codex.start.mock.calls[0][4]).toMatchObject({
        model: { configId: null, value: "o3" },
      });
      expect(result.ok && result.value.model).toBe("o3");
      await stopAllAgentSessions();
      leadsLive();
      const claude = fakes();
      await startedWorker(TASK, claude);
      expect(claude.start.mock.calls[0][4]).toMatchObject({
        model: { configId: "model", value: "sonnet" },
      });
      await stopAllAgentSessions();
      leadsLive();
      const named = fakes();
      await startedWorker({ ...TASK, model: "opus" }, named);
      expect(named.start.mock.calls[0][4]).toMatchObject({
        model: { configId: "model", value: "opus" },
      });
    });

    it("sends the task with the team's worker instructions, limiting only the lead's text", async () => {
      const workerInstructions = "w".repeat(4000);
      setTeam({ workerInstructions });
      const use = fakes();
      const task = "t".repeat(20_000);
      const result = await startedWorker({ ...TASK, task }, use);
      expect(result).toMatchObject({ ok: true });
      expect(use.session.prompt).toHaveBeenCalledWith(
        `${task}\n\nFrom RIM, for the Frontend team:\n${workerInstructions}\n${WORKER_REPORT_LINE}`,
        undefined,
        "Claude Code lead in Relay",
      );
    });

    describe("outside the allowance", () => {
      it("asks the person for another program, and refuses when nobody can answer", async () => {
        const use = fakes();
        const result = await startWorker(LEAD, { ...TASK, program: GEMINI.id }, use.deps);
        expect(use.confirm).toHaveBeenCalledWith(
          {
            projectId: "relay",
            teamName: "Frontend",
            leadName: "Claude Code lead in Relay",
            leadTitle: "Claude Code lead in Relay",
            running: 0,
            maxWorkers: 2,
            programName: "Gemini",
            model: null,
            task: "Make the build pass.",
            name: "Fix build",
            branch: expect.stringMatching(/^rim\/frontend-fix-build-[a-z0-9]+$/),
            repos: null,
            from: null,
          },
          expect.any(AbortSignal),
        );
        expect(result).toEqual(
          refused(
            "That start is outside your team's allowance. Ask the person to allow it in the team's settings.",
          ),
        );
        expect(use.made).not.toHaveBeenCalled();
      });

      it("tells the person the repositories the lead named", async () => {
        const use = fakes();
        await startWorker(LEAD, { ...TASK, program: GEMINI.id, repos: ["rim-ui"] }, use.deps);
        expect(use.confirm).toHaveBeenCalledWith(
          expect.objectContaining({ repos: ["rim-ui"] }),
          expect.any(AbortSignal),
        );
      });

      it("asks for a model the allowance does not list", async () => {
        const use = fakes();
        await startWorker(LEAD, { ...TASK, program: CODEX.id, model: "o4" }, use.deps);
        expect(use.confirm).toHaveBeenCalledWith(
          expect.objectContaining({ model: "o4" }),
          expect.any(AbortSignal),
        );
      });

      it("asks once the lead's live workers reach the limit, and counts only those", async () => {
        put("w1", new FakeSession("working"), workerTeam());
        put("w-other", new FakeSession("working"), workerTeam(OTHER_LEAD));
        put("w-ended", new FakeSession("failed"), workerTeam());
        const within = fakes();
        await startedWorker(TASK, within);
        expect(within.confirm).not.toHaveBeenCalled();
        const over = fakes();
        expect(await startWorker(LEAD, TASK, over.deps)).toMatchObject({ ok: false });
        expect(over.confirm).toHaveBeenCalledTimes(1);
      });

      it("says when the person is answering another request", async () => {
        const use = fakes("busy");
        expect(await startWorker(LEAD, { ...TASK, program: GEMINI.id }, use.deps)).toEqual(
          refused("The person is answering another request. Try again in a moment."),
        );
        expect(use.made).not.toHaveBeenCalled();
      });

      it("says when the person did not answer, or said no", async () => {
        expect(
          await startWorker(LEAD, { ...TASK, program: GEMINI.id }, fakes("expired").deps),
        ).toEqual(refused("The person didn't answer in time."));
        expect(
          await startWorker(LEAD, { ...TASK, program: GEMINI.id }, fakes("discarded").deps),
        ).toEqual(refused("The person said no."));
      });

      it("starts once the person approves", async () => {
        const use = fakes("approved");
        const result = await startedWorker({ ...TASK, program: GEMINI.id }, use);
        expect(result).toMatchObject({ ok: true, value: { program: "Gemini" } });
        const asked = use.confirm.mock.calls[0][0].branch;
        expect(asked).toBe(`rim/${use.made.mock.calls[0][1]}`);
      });

      it("asks nothing by default, and refuses", async () => {
        const { confirm: _confirm, ...deps } = fakes().deps;
        expect(await startWorker(LEAD, { ...TASK, program: GEMINI.id }, deps)).toEqual(
          refused(
            "That start is outside your team's allowance. Ask the person to allow it in the team's settings.",
          ),
        );
      });
    });

    it("says why the folder could not be made", async () => {
      const use = fakes();
      use.made.mockRejectedValueOnce(new Error("The project's folder isn't a git repository."));
      expect(await startWorker(LEAD, TASK, use.deps)).toEqual(
        refused("The project's folder isn't a git repository."),
      );
      expect(use.start).not.toHaveBeenCalled();
    });

    it("refuses with the session's error when its program fails, and a sentence when it ends", async () => {
      const failing = fakes();
      const pending = startWorker(LEAD, TASK, failing.deps);
      await vi.waitFor(() => expect(failing.start).toHaveBeenCalled());
      failing.session.set({ status: "failed", error: "The agent could not be started." });
      expect(await pending).toEqual(refused("The agent could not be started."));
      expect(failing.session.prompt).not.toHaveBeenCalled();
      expect(failing.session.listeners.size).toBe(0);

      await stopAllAgentSessions();
      leadsLive();
      const ending = fakes();
      const ended = startWorker(LEAD, TASK, ending.deps);
      await vi.waitFor(() => expect(ending.start).toHaveBeenCalled());
      ending.session.set({ status: "ended" });
      expect(await ended).toEqual(refused("The worker's program didn't start."));
    });

    it("answers a worker still starting when the time is up, and sends its task once it is ready", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const use = fakes();
      const pending = startWorker(LEAD, TASK, { ...use.deps, now: () => 0 });
      await vi.advanceTimersByTimeAsync(0);
      expect(use.start).toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(WORKER_START_BUDGET_MS - 1);
      // The wait for the program to be ready, and the worker's activity time.
      expect(use.session.listeners.size).toBe(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(await pending).toMatchObject({ ok: true, value: { id: "w-new", status: "starting" } });
      expect(use.session.prompt).not.toHaveBeenCalled();
      expect(use.stop).not.toHaveBeenCalled();
      use.session.set({ status: "ready" });
      expect(use.session.prompt).toHaveBeenCalledWith(
        TASK_PROMPT,
        undefined,
        "Claude Code lead in Relay",
      );
      // Only the worker's activity time is still followed, until it ends.
      expect(use.session.listeners.size).toBe(1);
      use.session.set({ status: "ended" });
      expect(use.session.listeners.size).toBe(0);
    });

    it("waits for the program only as long as the call has left", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const use = fakes("approved");
      let clock = 0;
      use.confirm.mockImplementation(() => {
        clock = WORKER_START_BUDGET_MS - 5_000;
        return Promise.resolve("approved");
      });
      const pending = startWorker(
        LEAD,
        { ...TASK, program: GEMINI.id },
        { ...use.deps, now: () => clock },
      );
      await vi.advanceTimersByTimeAsync(4_999);
      expect(use.start).toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(await pending).toMatchObject({ ok: true, value: { status: "starting" } });
    });

    it("sends no task to a worker that fails after the time is up", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const use = fakes();
      const pending = startWorker(LEAD, TASK, { ...use.deps, now: () => 0 });
      await vi.advanceTimersByTimeAsync(WORKER_START_BUDGET_MS);
      expect(await pending).toMatchObject({ ok: true });
      use.session.set({ status: "failed", error: "No." });
      expect(use.session.prompt).not.toHaveBeenCalled();
      expect(use.session.listeners.size).toBe(0);
    });

    it("runs a real worker session that reads with an identity of its own and shows the lead's prompt", async () => {
      agent.reset();
      agent
        .on("initialize", () => helloAnswer())
        .on("session/new", () => ({ sessionId: "sess_1" }))
        .on("session/prompt", () => ({ stopReason: "end_turn" }))
        .on("session/cancel", () => undefined);
      setAgentSessionDepsForTests({
        bridgeStatus: () =>
          Promise.resolve({ enabled: true, listening: true, error: null, port: 47821 }),
      });
      try {
        const made = vi.fn(() => Promise.resolve(FOLDER));
        const result = await startWorker(LEAD, TASK, { makeWorkerFolder: made });
        expect(result.ok).toBe(true);
        const key = result.ok ? result.value.id : "";
        await vi.waitFor(() =>
          expect(agentSessionOf(key)?.transcript[0]).toMatchObject({
            kind: "user",
            text: TASK_PROMPT,
            fromLead: "Claude Code lead in Relay",
          }),
        );
        expect(agent.requests("session/new")[0].params).toMatchObject({ cwd: FOLDER.folder });
        const identity = useConnectedAgentsStore
          .getState()
          .agents.find((item) => item.workerKey === key);
        expect(identity).toBeDefined();
        expect(agentSessionOf(key)?.getSnapshot().rimAgentId).toBe(identity?.id);
        expect(useProjectsStore.getState().projects[0].local.identities).toEqual({});
        expect(listWorkers(LEAD)).toMatchObject({
          ok: true,
          value: [{ id: key, name: "Fix build", folder: FOLDER.folder }],
        });
        expect(useAgentSessionsStore.getState().recent).toEqual([]);
      } finally {
        setAgentSessionDepsForTests({});
      }
    });
  });

  describe("pending starts", () => {
    beforeEach(leadsLive);

    const CANCELLED =
      "The start was cancelled: the team stopped, its lead ended or its settings changed. No worker started.";
    const LEFT = `${CANCELLED} Its folder was left at ${FOLDER.folder}, on branch ${FOLDER.branch}.`;
    const OUTSIDE =
      "That start is outside your team's allowance. Ask the person to allow it in the team's settings.";

    /** A promise and the function that resolves it. */
    function deferred<T>() {
      let resolve: (value: T) => void = () => {};
      const promise = new Promise<T>((settle) => {
        resolve = settle;
      });
      return { promise, resolve };
    }

    /** Starts a worker whose folder is made only when the returned `folder` resolves. */
    function startWaitingForGit(use: ReturnType<typeof fakes>, input = TASK) {
      const folder = deferred<WorkerFolder>();
      use.made.mockReturnValueOnce(folder.promise);
      return { folder, pending: startWorker(LEAD, input, use.deps) };
    }

    it("counts a start waiting for git against the limit, so a second one at once asks", async () => {
      setTeam({ maxWorkers: 1 });
      const first = fakes("refused", "w-first");
      const second = fakes("refused", "w-second");
      const { folder, pending } = startWaitingForGit(first);
      const other = startWorker(LEAD, TASK, second.deps);
      expect(await other).toEqual(refused(OUTSIDE));
      expect(second.confirm).toHaveBeenCalledTimes(1);
      expect(second.made).not.toHaveBeenCalled();
      expect(first.made).toHaveBeenCalledTimes(1);
      expect(first.confirm).not.toHaveBeenCalled();
      folder.resolve(FOLDER);
      await vi.waitFor(() => expect(first.start).toHaveBeenCalled());
      first.session.set({ status: "ready" });
      expect(await pending).toMatchObject({ ok: true, value: { id: "w-first" } });
    });

    it("releases the place of a start that failed", async () => {
      setTeam({ maxWorkers: 1 });
      const failing = fakes();
      failing.made.mockRejectedValueOnce(new Error("The project's folder isn't a git repository."));
      expect(await startWorker(LEAD, TASK, failing.deps)).toEqual(
        refused("The project's folder isn't a git repository."),
      );
      const next = fakes();
      expect(await startedWorker(TASK, next)).toMatchObject({ ok: true });
      expect(next.confirm).not.toHaveBeenCalled();
    });

    it("cancels a start waiting for the person when the team stops, even once approved", async () => {
      const use = fakes();
      const answer = deferred<WorkerStartDecision>();
      use.confirm.mockReturnValueOnce(answer.promise);
      const pending = startWorker(LEAD, { ...TASK, program: GEMINI.id }, use.deps);
      await vi.waitFor(() => expect(use.confirm).toHaveBeenCalled());
      const signal = use.confirm.mock.calls[0][1];
      expect(signal.aborted).toBe(false);
      await stopTeam("relay", "t-ops", use.deps);
      expect(signal.aborted).toBe(false);
      await stopTeam("relay", "t-front", use.deps);
      expect(signal.aborted).toBe(true);
      answer.resolve("approved");
      expect(await pending).toEqual(refused(CANCELLED));
      expect(use.made).not.toHaveBeenCalled();
      expect(use.start).not.toHaveBeenCalled();
    });

    it("answers a confirmation closed by the cancel as cancelled, not as the person's no", async () => {
      const use = fakes();
      const answer = deferred<WorkerStartDecision>();
      use.confirm.mockReturnValueOnce(answer.promise);
      const pending = startWorker(LEAD, { ...TASK, program: GEMINI.id }, use.deps);
      await vi.waitFor(() => expect(use.confirm).toHaveBeenCalled());
      await stopTeam("relay", undefined, use.deps);
      answer.resolve("discarded");
      expect(await pending).toEqual(refused(CANCELLED));
    });

    it("cancels a start waiting for git when the team stops, and names and lists the folder left", async () => {
      const use = fakes();
      const { folder, pending } = startWaitingForGit(use);
      await vi.waitFor(() => expect(use.made).toHaveBeenCalled());
      await stopTeam("relay", "t-front", use.deps);
      folder.resolve(FOLDER);
      expect(await pending).toEqual(refused(LEFT));
      const [entry] = useWorkerHistoryStore.getState().workers;
      expect(entry).toMatchObject({ role: "worker", branch: FOLDER.branch, cleaned: null });
      expect(entry.end).not.toBe("running");
      expect(use.start).not.toHaveBeenCalled();
    });

    it("cancels a start waiting for git when the lead's session ends", async () => {
      const lead = put("lead-front", new FakeSession("working"), FRONT_LEAD);
      const use = fakes();
      const { folder, pending } = startWaitingForGit(use);
      await vi.waitFor(() => expect(use.made).toHaveBeenCalled());
      lead.set({ status: "ended" });
      folder.resolve(FOLDER);
      expect(await pending).toEqual(refused(LEFT));
      expect(use.start).not.toHaveBeenCalled();
      expect(useWorkerHistoryStore.getState().workers).toEqual([
        expect.objectContaining({
          role: "worker",
          leadId: "lead-front",
          end: "ended_with_lead",
          result: null,
          branch: FOLDER.branch,
          worktree: FOLDER.worktree,
          cleaned: null,
        }),
      ]);
    });

    it("refuses at once when the lead isn't live, though another lead of its team is", async () => {
      put("lead-front-2", new FakeSession("working"), FRONT_LEAD);
      agentSessionOf("lead-front")?.stop();
      const use = fakes();
      expect(await startWorker(LEAD, TASK, use.deps)).toEqual(
        refused("Only a team's lead can start workers."),
      );
      expect(use.made).not.toHaveBeenCalled();
    });

    it("cancels a start when its team's settings change, and not when only another's do", async () => {
      await applyTeamSettings("relay", TEAMS);
      const kept = fakes("refused", "w-kept");
      const first = startWaitingForGit(kept);
      await vi.waitFor(() => expect(kept.made).toHaveBeenCalled());
      await applyTeamSettings("relay", {
        on: true,
        teams: [FRONTEND, { ...DEVOPS, maxWorkers: 2 }],
      });
      await applyTeamSettings("relay", {
        on: true,
        teams: [FRONTEND, { ...DEVOPS, maxWorkers: 2 }],
      });
      first.folder.resolve(FOLDER);
      await vi.waitFor(() => expect(kept.start).toHaveBeenCalled());
      kept.session.set({ status: "ready" });
      expect(await first.pending).toMatchObject({ ok: true });

      const changed = fakes("refused", "w-changed");
      const second = startWaitingForGit(changed);
      await vi.waitFor(() => expect(changed.made).toHaveBeenCalled());
      await applyTeamSettings("relay", {
        on: true,
        teams: [
          { ...FRONTEND, maxWorkers: 3 },
          { ...DEVOPS, maxWorkers: 2 },
        ],
      });
      second.folder.resolve(FOLDER);
      expect(await second.pending).toEqual(refused(LEFT));
      expect(changed.start).not.toHaveBeenCalled();
    });

    it("answers that the workers ended with their lead when they are forgotten during a wait", async () => {
      const worker = put("w1", new FakeSession("working"), workerTeam());
      worker.stop.mockImplementation(() => Promise.resolve());
      let timeUp = () => {};
      const waiting = waitForWorkers(LEAD, ["w1"], 10, {
        setTimer: (run) => {
          timeUp = run;
          return 1;
        },
        clearTimer: () => {},
      });
      await endLeadWorkers("lead-front");
      expect(agentSessionOf("w1")).toBeUndefined();
      timeUp();
      expect(await waiting).toEqual(
        refused(
          "Those workers ended with their lead and are gone. Their folders and branches stay.",
        ),
      );
    });
  });

  describe("listing workers", () => {
    beforeEach(leadsLive);

    it("lists the lead's workers from memory, running or not, the newest activity first", async () => {
      let clock = Date.UTC(2026, 11, 10, 8);
      const now = () => clock;
      const old = fakes("refused", "old");
      await startedWorker({ ...TASK, model: "sonnet" }, { ...old, deps: { ...old.deps, now } });
      clock = Date.UTC(2026, 11, 10, 9);
      const newer = fakes("refused", "newer");
      await startedWorker({ ...TASK, name: "Docs" }, { ...newer, deps: { ...newer.deps, now } });
      put("theirs", new FakeSession("working"), workerTeam(OTHER_LEAD));
      put("lead", new FakeSession("ready"), FRONT_LEAD);
      put("fresh", new FakeSession("starting"), workerTeam());
      put("person", new FakeSession("ready"), null);
      const ids = () => {
        const result = listWorkers(LEAD);
        return result.ok ? result.value.map((worker) => worker.id) : [];
      };
      expect(ids()).toEqual(["fresh", "newer", "old"]);
      expect(useAgentSessionsStore.getState().recent).toEqual([]);
      const result = listWorkers(LEAD);
      expect(result.ok && result.value[2]).toEqual({
        id: "old",
        name: "Fix build",
        program: "Claude Code",
        programId: "p-claude",
        model: "sonnet",
        status: "working",
        backgroundCommands: 0,
        folder: FOLDER.folder,
        branch: FOLDER.branch,
        repos: [],
        lastActivityAt: "2026-12-10T08:00:00.000Z",
      });
      expect(result.ok && result.value[0]).toMatchObject({
        status: "starting",
        branch: FOLDER.branch,
        folder: FOLDER.folder,
        lastActivityAt: null,
      });

      clock = Date.UTC(2026, 11, 10, 10);
      old.session.set({ status: "ready", title: "Agent's title", cwd: null });
      expect(ids()).toEqual(["fresh", "old", "newer"]);
      expect(listWorkers(LEAD)).toMatchObject({
        ok: true,
        value: [
          {},
          {
            id: "old",
            name: "Agent's title",
            status: "ready",
            folder: FOLDER.worktree,
            lastActivityAt: "2026-12-10T10:00:00.000Z",
          },
          { id: "newer", name: "Docs", model: null },
        ],
      });
    });

    it("lists no forgotten worker, and keeps nothing of it", async () => {
      const use = fakes("refused", "w1");
      await startedWorker(TASK, use);
      expect(listWorkers(LEAD)).toMatchObject({
        ok: true,
        value: [{ id: "w1", name: "Fix build" }],
      });
      await endLeadWorkers("lead-front");
      expect(use.stop).not.toHaveBeenCalled();
      expect(use.session.stop).toHaveBeenCalledTimes(1);
      expect(listWorkers(LEAD)).toEqual({ ok: true, value: [] });
      expect(readWorker(LEAD, "w1")).toEqual(refused("That worker isn't one of yours."));
      put("w1", new FakeSession("ready"), workerTeam());
      expect(listWorkers(LEAD)).toMatchObject({
        ok: true,
        value: [{ id: "w1", name: "", model: null, lastActivityAt: null }],
      });
    });

    it("tells a waiting worker as waiting for the person", () => {
      put("w1", new FakeSession("waiting"), workerTeam());
      expect(listWorkers(LEAD)).toMatchObject({
        ok: true,
        value: [{ id: "w1", status: "waiting_for_person" }],
      });
    });
  });

  describe("reading a worker", () => {
    beforeEach(leadsLive);

    const TRANSCRIPT: TranscriptItem[] = [
      { kind: "user", id: "i0", text: "Fix the build.", fromLead: "Claude Code lead in Relay" },
      { kind: "thought", id: "i1", messageId: null, content: [{ type: "text", text: "hmm" }] },
      {
        kind: "agent_message",
        id: "i2",
        messageId: null,
        content: [
          { type: "text", text: "Looking." },
          { type: "image", mimeType: "image/png", uri: null },
          { type: "text", text: "Found it." },
        ],
      },
      {
        kind: "tool_call",
        id: "i3",
        call: {
          toolCallId: "c1",
          title: "Run npm test",
          kind: "execute",
          status: "completed",
          content: [],
          locations: [],
        },
      },
      {
        kind: "plan",
        id: "i4",
        entries: [
          { content: "Fix the import", priority: "high", status: "completed" },
          { content: "Run the tests", priority: "medium", status: "in_progress" },
        ],
      },
      { kind: "notice", id: "i5", tone: "info", text: "The agent stopped: it hit its limit." },
      { kind: "user", id: "i6", text: "Also update the docs." },
    ];

    it("refuses a worker that is not the lead's", () => {
      put("w1", new FakeSession("ready", TRANSCRIPT), workerTeam(OTHER_LEAD));
      put("mine-person", new FakeSession("ready", TRANSCRIPT), null);
      for (const id of ["w1", "mine-person", "missing"]) {
        expect(readWorker(LEAD, id)).toEqual(refused("That worker isn't one of yours."));
      }
    });

    it("takes a worker that is not in memory for none of the lead's", () => {
      expect(readWorker(LEAD, "gone")).toEqual(refused("That worker isn't one of yours."));
    });

    it("finds the latest result past a message sent while the turn ran", () => {
      put(
        "w1",
        new FakeSession("working", [
          ...TRANSCRIPT,
          {
            kind: "agent_message",
            id: "i7",
            messageId: null,
            content: [{ type: "text", text: "Done." }],
          },
          { kind: "user", id: "i8", text: "And the tests.", midTurn: true },
        ]),
        workerTeam(),
      );
      expect(readWorker(LEAD, "w1")).toMatchObject({
        ok: true,
        value: { items: [{ at: 7, kind: "message", text: "Done." }] },
      });
    });

    it("reads all its prompts, messages, tool calls, plan and notices, without its thoughts", () => {
      put("w1", new FakeSession("ready", TRANSCRIPT), workerTeam());
      expect(readWorker(LEAD, "w1", 0, "all")).toEqual({
        ok: true,
        value: {
          items: [
            { at: 0, kind: "prompt", text: "From the lead: Fix the build." },
            { at: 2, kind: "message", text: "Looking.\nFound it." },
            { at: 3, kind: "tool", text: "Run npm test (completed)" },
            {
              at: 4,
              kind: "plan",
              text: "- [completed] Fix the import\n- [in_progress] Run the tests",
            },
            { at: 5, kind: "notice", text: "The agent stopped: it hit its limit." },
            { at: 6, kind: "prompt", text: "From the person: Also update the docs." },
          ],
          next: 7,
          more: false,
          status: "ready",
          backgroundCommands: 0,
        },
      });
    });

    it("reads from a cursor", () => {
      put("w1", new FakeSession("working", TRANSCRIPT), workerTeam());
      expect(readWorker(LEAD, "w1", 5, "all")).toEqual({
        ok: true,
        value: {
          items: [
            { at: 5, kind: "notice", text: "The agent stopped: it hit its limit." },
            { at: 6, kind: "prompt", text: "From the person: Also update the docs." },
          ],
          next: 7,
          more: false,
          status: "working",
          backgroundCommands: 0,
        },
      });
      expect(readWorker(LEAD, "w1", 7, "all")).toMatchObject({ value: { items: [], next: 7 } });
      expect(readWorker(LEAD, "w1", 99, "all")).toMatchObject({ value: { items: [], next: 7 } });
      expect(readWorker(LEAD, "w1", -3, "all")).toMatchObject({ value: { next: 7 } });
    });

    it("stops before the text passes the budget, giving at least one entry", () => {
      const notice = (index: number, length: number): TranscriptItem => ({
        kind: "notice",
        id: `n${index}`,
        tone: "info",
        text: "x".repeat(length),
      });
      const half = WORKER_READ_BUDGET / 2;
      put(
        "w1",
        new FakeSession("ready", [
          notice(0, half),
          notice(1, half),
          notice(2, 1),
          notice(3, WORKER_READ_BUDGET + 10),
          notice(4, 1),
        ]),
        workerTeam(),
      );
      const first = readWorker(LEAD, "w1", 0, "all");
      expect(first).toMatchObject({ ok: true, value: { next: 2, more: true } });
      expect(first.ok && first.value.items.map((item) => item.at)).toEqual([0, 1]);
      const second = readWorker(LEAD, "w1", 2, "all");
      expect(second.ok && second.value.items.map((item) => item.at)).toEqual([2]);
      expect(second).toMatchObject({ value: { next: 3, more: true } });
      const third = readWorker(LEAD, "w1", 3, "all");
      expect(third.ok && third.value.items.map((item) => item.at)).toEqual([3]);
      expect(third).toMatchObject({ value: { next: 4, more: true } });
      expect(readWorker(LEAD, "w1", 4, "all")).toMatchObject({ value: { next: 5, more: false } });
    });

    it("reads by default its latest result: the last message after the last prompt", () => {
      const message = (id: string, text: string): TranscriptItem => ({
        kind: "agent_message",
        id,
        messageId: null,
        content: [{ type: "text", text }],
      });
      put(
        "w1",
        new FakeSession("ready", [
          ...TRANSCRIPT,
          message("i7", "Updating them."),
          TRANSCRIPT[3],
          message("i9", "Done.\nReport: docs updated."),
          { kind: "notice", id: "i10", tone: "info", text: "Turn ended." },
        ]),
        workerTeam(),
      );
      expect(readWorker(LEAD, "w1", 3)).toEqual({
        ok: true,
        value: {
          items: [{ at: 9, kind: "message", text: "Done.\nReport: docs updated." }],
          next: 11,
          more: false,
          status: "ready",
          backgroundCommands: 0,
        },
      });
      expect(readWorker(LEAD, "w1", 0, "result")).toEqual(readWorker(LEAD, "w1"));
    });

    it("reads no result when no message follows the last prompt, and the last one without a prompt", () => {
      put("w1", new FakeSession("working", TRANSCRIPT), workerTeam());
      expect(readWorker(LEAD, "w1")).toEqual({
        ok: true,
        value: {
          items: [],
          next: 7,
          more: false,
          status: "working",
          backgroundCommands: 0,
        },
      });
      put("w2", new FakeSession("ready", TRANSCRIPT.slice(1, 6)), workerTeam());
      expect(readWorker(LEAD, "w2")).toMatchObject({
        value: { items: [{ at: 1, kind: "message", text: "Looking.\nFound it." }], next: 5 },
      });
      put("w3", new FakeSession("ready", []), workerTeam());
      expect(readWorker(LEAD, "w3")).toMatchObject({ value: { items: [], next: 0 } });
    });

    it("reads the last message of work the agent went on with by itself", () => {
      const message = (id: string, text: string): TranscriptItem => ({
        kind: "agent_message",
        id,
        messageId: null,
        content: [{ type: "text", text }],
      });
      put(
        "w1",
        new FakeSession("ready", [
          { kind: "user", id: "p", text: "Run the tests.", fromLead: LEAD.name },
          message("m1", "The tests run in the background."),
          { kind: "notice", id: "n", tone: "info", text: "`npm test` finished (exit code 0)." },
          message("m2", "They passed."),
        ]),
        workerTeam(),
      );
      expect(readWorker(LEAD, "w1")).toMatchObject({
        value: { items: [{ at: 3, kind: "message", text: "They passed." }], next: 4 },
      });
    });

    it("says what runs in the worker's background", () => {
      const call = (id: string, background: "running" | "stopped"): TranscriptItem => ({
        kind: "tool_call",
        id,
        call: {
          toolCallId: id,
          title: "Run npm test",
          kind: "execute",
          status: "completed",
          background,
          content: [],
          locations: [],
        },
      });
      const session = new FakeSession("ready", [call("a", "running"), call("b", "stopped")]);
      session.set({ background: [COMMAND] });
      put("w1", session, workerTeam());
      expect(readWorker(LEAD, "w1", 0, "all")).toMatchObject({
        value: {
          items: [{ text: "Run npm test (in the background)" }, { text: "Run npm test (stopped)" }],
          status: "ready",
          backgroundCommands: 1,
        },
      });
      expect(readWorker(LEAD, "w1")).toMatchObject({ value: { backgroundCommands: 1 } });
      expect(listWorkers(LEAD)).toMatchObject({
        value: [{ id: "w1", status: "ready", backgroundCommands: 1 }],
      });
    });

    it("cuts a long result from the start, keeping its end", () => {
      const text = `${"a".repeat(100)}${"b".repeat(WORKER_RESULT_LENGTH)}`;
      put(
        "w1",
        new FakeSession("ready", [
          { kind: "agent_message", id: "m", messageId: null, content: [{ type: "text", text }] },
        ]),
        workerTeam(),
      );
      const read = readWorker(LEAD, "w1");
      const result = read.ok ? read.value.items[0].text : "";
      expect(result).toHaveLength(WORKER_RESULT_LENGTH);
      expect(result).toBe(`…${"b".repeat(WORKER_RESULT_LENGTH - 1)}`);
      const exact = "c".repeat(WORKER_RESULT_LENGTH);
      put(
        "w2",
        new FakeSession("ready", [
          {
            kind: "agent_message",
            id: "m",
            messageId: null,
            content: [{ type: "text", text: exact }],
          },
        ]),
        workerTeam(),
      );
      expect(readWorker(LEAD, "w2")).toMatchObject({ value: { items: [{ text: exact }] } });
    });
  });

  describe("messaging a worker", () => {
    beforeEach(leadsLive);

    it("refuses a worker that is not the lead's, or not running", () => {
      put("theirs", new FakeSession("ready"), workerTeam(OTHER_LEAD));
      expect(messageWorker(LEAD, "theirs", "Hi")).toEqual(
        refused("That worker isn't one of yours."),
      );
      put("ended", new FakeSession("ended"), workerTeam());
      expect(messageWorker(LEAD, "ended", "Hi")).toEqual(refused("That worker isn't running."));
    });

    it("refuses while the worker is busy", () => {
      for (const status of ["starting", "working", "waiting"] as const) {
        put("w1", new FakeSession(status), workerTeam());
        expect(messageWorker(LEAD, "w1", "Hi")).toEqual(
          refused("The worker is busy. Wait for it with rim_wait_for_workers, then send."),
        );
      }
    });

    it("refuses an empty or too long message", () => {
      put("w1", new FakeSession("ready"), workerTeam());
      for (const text of ["  ", "m".repeat(20_001)]) {
        expect(messageWorker(LEAD, "w1", text)).toEqual(refused("Give the worker a message."));
      }
    });

    it("sends the message as the lead's, without waiting for the turn", () => {
      const session = put("w1", new FakeSession("ready"), workerTeam());
      session.prompt.mockReturnValueOnce(new Promise(() => {}));
      expect(messageWorker(LEAD, "w1", "  Now the docs.  ")).toEqual({ ok: true, value: "sent" });
      expect(session.prompt).toHaveBeenCalledWith(
        `Now the docs.\n\nFrom RIM, for the Frontend team:\n${WORKER_REPORT_LINE}`,
        undefined,
        "Claude Code lead in Relay",
      );
    });

    it("sends the team's worker instructions with the message, limiting only the lead's text", () => {
      setTeam({ workerInstructions: "Keep commits small." });
      const session = put("w1", new FakeSession("ready"), workerTeam());
      const text = "m".repeat(20_000);
      expect(messageWorker(LEAD, "w1", text)).toEqual({ ok: true, value: "sent" });
      expect(session.prompt).toHaveBeenCalledWith(
        `${text}\n\nFrom RIM, for the Frontend team:\nKeep commits small.\n${WORKER_REPORT_LINE}`,
        undefined,
        "Claude Code lead in Relay",
      );
    });
  });

  describe("waiting for workers", () => {
    beforeEach(leadsLive);

    it("refuses a worker that is not the lead's", async () => {
      put("mine", new FakeSession("working"), workerTeam());
      put("theirs", new FakeSession("working"), workerTeam(OTHER_LEAD));
      expect(await waitForWorkers(LEAD, ["mine", "theirs"])).toEqual(
        refused("That worker isn't one of yours."),
      );
    });

    it("answers at once when none of them is busy", async () => {
      put("ready", new FakeSession("ready"), workerTeam());
      put("waiting", new FakeSession("waiting"), workerTeam());
      expect(await waitForWorkers(LEAD, undefined)).toEqual({ ok: true, value: [] });
      const result = await waitForWorkers(LEAD, ["ready", "waiting"]);
      expect(result.ok && result.value.map((worker) => worker.status)).toEqual([
        "ready",
        "waiting_for_person",
      ]);
    });

    it("answers when one of the lead's busy workers stops working", async () => {
      const first = put("w1", new FakeSession("working"), workerTeam());
      const second = put("w2", new FakeSession("starting"), workerTeam());
      put("idle", new FakeSession("ready"), workerTeam());
      let done = false;
      const pending = waitForWorkers(LEAD, undefined).then((result) => {
        done = true;
        return result;
      });
      await Promise.resolve();
      first.set({ transcript: [{ kind: "notice", id: "n", tone: "info", text: "Still going." }] });
      await Promise.resolve();
      expect(done).toBe(false);
      second.set({ status: "ready" });
      const result = await pending;
      expect(result.ok && result.value.map((worker) => [worker.id, worker.status])).toEqual([
        ["w1", "working"],
        ["w2", "ready"],
      ]);
      expect(first.listeners.size).toBe(0);
      expect(second.listeners.size).toBe(0);
    });

    it("adds the latest result only to the workers that are done", async () => {
      const said = (text: string): TranscriptItem[] => [
        { kind: "user", id: "p", text: "Go.", fromLead: LEAD.name },
        { kind: "agent_message", id: "m", messageId: null, content: [{ type: "text", text }] },
      ];
      put("ended", new FakeSession("ended", said("Ended report.")), workerTeam());
      put(
        "failed",
        new FakeSession("failed", said("x".repeat(WORKER_RESULT_LENGTH + 1))),
        workerTeam(),
      );
      put("silent", new FakeSession("ready", said("").slice(0, 1)), workerTeam());
      put("waiting", new FakeSession("waiting", said("Asking.")), workerTeam());
      put("working", new FakeSession("working", said("Halfway.")), workerTeam());
      const turning = put(
        "turning",
        new FakeSession("working", said("").slice(0, 1)),
        workerTeam(),
      );
      const pending = waitForWorkers(LEAD, [
        "turning",
        "ended",
        "failed",
        "silent",
        "waiting",
        "working",
      ]);
      await Promise.resolve();
      turning.set({ status: "ready", transcript: said("Done. Report: fixed.") });
      const result = await pending;
      expect(result.ok && result.value.map((worker) => [worker.id, worker.result])).toEqual([
        ["turning", "Done. Report: fixed."],
        ["ended", "Ended report."],
        ["failed", `…${"x".repeat(WORKER_RESULT_LENGTH - 1)}`],
        ["silent", null],
        ["waiting", undefined],
        ["working", undefined],
      ]);
      expect(result.ok && result.value.slice(4).some((worker) => "result" in worker)).toBe(false);
      const listed = listWorkers(LEAD);
      expect(listed.ok && listed.value.some((worker) => "result" in worker)).toBe(false);
    });

    /** A transcript of one finished turn that says `text`. */
    const said = (text: string): TranscriptItem[] => [
      { kind: "user", id: "p", text: "Go.", fromLead: LEAD.name },
      { kind: "agent_message", id: "m", messageId: null, content: [{ type: "text", text }] },
    ];

    /** Starts a worker of `lead` that works on its task, under `key`. */
    async function working(key: string, lead: ConnectedAgent = LEAD) {
      setTeam({ maxWorkers: 5 });
      const use = fakes("refused", key);
      expect(await startedWorker(TASK, use, lead)).toMatchObject({ ok: true });
      expect(use.session.status).toBe("working");
      return use;
    }

    /** What a wait of `lead` gives, as pairs of worker id and result. */
    async function told(lead: ConnectedAgent = LEAD, ids?: string[]) {
      const result = await waitForWorkers(lead, ids);
      return result.ok ? result.value.map((worker) => [worker.id, worker.result]) : result;
    }

    /** Whether `pending` has settled after the microtasks that are due. */
    async function settled(pending: Promise<unknown>) {
      let done = false;
      void pending.then(() => (done = true));
      for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
      return done;
    }

    it("gives a worker that finished between two waits, once", async () => {
      const first = await working("run-1");
      const second = await working("run-2");
      const wait = told();
      first.session.set({ status: "ready", transcript: said("First.") });
      expect(await wait).toEqual([
        ["run-1", "First."],
        ["run-2", undefined],
      ]);
      second.session.set({ status: "ready", transcript: said("Second.") });
      expect(await told()).toEqual([["run-2", "Second."]]);
      expect(await told()).toEqual([]);
    });

    it("answers at once with a finished worker while another still works", async () => {
      const first = await working("run-1");
      await working("run-2");
      first.session.set({ status: "ready", transcript: said("First.") });
      expect(await told()).toEqual([
        ["run-1", "First."],
        ["run-2", undefined],
      ]);
    });

    it("gives workers that failed, ended or wait for the person between two waits", async () => {
      const failed = await working("run-1");
      const ended = await working("run-2");
      const asking = await working("run-3");
      failed.session.set({ status: "failed" });
      ended.session.set({ status: "ended" });
      asking.session.set({ status: "waiting" });
      const result = await waitForWorkers(LEAD, undefined);
      expect(result.ok && result.value.map((worker) => [worker.id, worker.status])).toEqual([
        ["run-1", "failed"],
        ["run-2", "ended"],
        ["run-3", "waiting_for_person"],
      ]);
      expect(await told()).toEqual([]);
    });

    it("keeps waiting while a worker the lead knows is done stays so", async () => {
      const first = await working("run-1");
      const second = await working("run-2");
      first.session.set({ status: "ready", transcript: said("First.") });
      await told();
      const wait = told(LEAD, ["run-1", "run-2"]);
      second.session.set({ transcript: said("Halfway.") });
      expect(await settled(wait)).toBe(false);
      second.session.set({ status: "ready", transcript: said("Second.") });
      expect(await wait).toEqual([
        ["run-1", "First."],
        ["run-2", "Second."],
      ]);
    });

    it("does not give again what the lead read, but gives the worker's next turn", async () => {
      const { session } = await working("run-1");
      session.set({ status: "ready", transcript: said("First.") });
      expect(readWorker(LEAD, "run-1")).toMatchObject({ ok: true });
      expect(await told()).toEqual([]);
      expect(messageWorker(LEAD, "run-1", "Go on.")).toMatchObject({ ok: true });
      session.set({ status: "ready", transcript: said("Next.") });
      expect(await told()).toEqual([["run-1", "Next."]]);
    });

    it("gives a worker again that went on by itself when its background command ended", async () => {
      const { session } = await working("run-1");
      session.set({ status: "ready", transcript: said("Running."), background: [COMMAND] });
      const first = await waitForWorkers(LEAD, undefined);
      expect(first).toMatchObject({
        value: [{ id: "run-1", status: "ready", backgroundCommands: 1, result: "Running." }],
      });
      expect(await told()).toEqual([]);
      session.set({ status: "working", background: [] });
      const wait = told();
      expect(await settled(wait)).toBe(false);
      session.set({ status: "ready", transcript: [...said("Running."), said("Passed.")[1]] });
      expect(await wait).toEqual([["run-1", "Passed."]]);
      session.set({ status: "working" });
      session.set({ status: "ready" });
      expect(await told()).toEqual([["run-1", "Passed."]]);
    });

    it("still gives a worker the lead read only a part of", async () => {
      const { session } = await working("run-1");
      const long = said("x".repeat(WORKER_READ_BUDGET));
      session.set({ status: "ready", transcript: [...long, ...said("Done.")] });
      expect(readWorker(LEAD, "run-1", 0, "all")).toMatchObject({ value: { more: true } });
      expect(await told()).toEqual([["run-1", "Done."]]);
    });

    it("does not give a worker the lead stopped", async () => {
      const { session } = await working("run-1");
      await stopWorker(LEAD, "run-1", { stopAgentSession: () => session.stop() });
      expect(session.status).toBe("ended");
      expect(await told()).toEqual([]);
    });

    it("does not give a worker whose start the lead was told failed", async () => {
      const use = fakes("refused", "run-1");
      const pending = startWorker(LEAD, TASK, use.deps);
      await vi.waitFor(() => expect(use.start).toHaveBeenCalled());
      use.session.set({ status: "failed", error: "No sign-in." });
      expect(await pending).toEqual(refused("No sign-in."));
      expect(await told()).toEqual([]);
    });

    it("keeps waiting when a queued message starts the next turn at once", async () => {
      const { session } = await working("run-1");
      const wait = told();
      session.set({ status: "ready", transcript: said("First.") });
      session.set({ status: "working" });
      expect(await settled(wait)).toBe(false);
      session.set({ status: "ready", transcript: said("Second.") });
      expect(await wait).toEqual([["run-1", "Second."]]);
    });

    it("gives a finished worker only to the lead that started it", async () => {
      put("lead-front-2", new FakeSession("working"), FRONT_LEAD);
      const { session } = await working("run-1");
      session.set({ status: "ready", transcript: said("First.") });
      expect(await told(SAME_TEAM_LEAD)).toEqual([]);
      expect(await told()).toEqual([["run-1", "First."]]);
    });

    it("answers at the timeout, which is at most 50 seconds", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const session = put("w1", new FakeSession("working"), workerTeam());
      let done = false;
      const pending = waitForWorkers(LEAD, ["w1"], 600).then((result) => {
        done = true;
        return result;
      });
      await vi.advanceTimersByTimeAsync(49_999);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await pending).toMatchObject({ ok: true, value: [{ id: "w1", status: "working" }] });
      expect(session.listeners.size).toBe(0);
    });

    it("waits 45 seconds by default and at least one", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      put("w1", new FakeSession("working"), workerTeam());
      let done = false;
      void waitForWorkers(LEAD, ["w1"]).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(44_999);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(done).toBe(true);
      done = false;
      void waitForWorkers(LEAD, ["w1"], 0).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(1000);
      expect(done).toBe(true);
    });
  });

  describe("two leads of one team", () => {
    beforeEach(() => {
      put("lead-front", new FakeSession("working"), FOLDER_LEAD);
      put("lead-front-2", new FakeSession("working"), FRONT_LEAD);
    });

    /** Starts a worker whose folder is made only when `folder` is called. */
    function startWaitingForGit(lead: ConnectedAgent, use: ReturnType<typeof fakes>) {
      let folder = () => {};
      use.made.mockReturnValueOnce(
        new Promise((resolve) => {
          folder = () => resolve(FOLDER);
        }),
      );
      return { pending: startWorker(lead, TASK, use.deps), folder: () => folder() };
    }

    it("keeps a lead from another lead's worker, however it is asked for", async () => {
      const { deps, stop } = fakes();
      const theirs = put("theirs", new FakeSession("working"), workerTeam(SAME_TEAM_LEAD));
      put("mine", new FakeSession("ready"), workerTeam());
      const notYours = refused("That worker isn't one of yours.");
      expect(listWorkers(LEAD)).toMatchObject({ ok: true, value: [{ id: "mine" }] });
      expect(listWorkers(SAME_TEAM_LEAD)).toMatchObject({ ok: true, value: [{ id: "theirs" }] });
      expect(readWorker(LEAD, "theirs")).toEqual(notYours);
      expect(readWorker(LEAD, "theirs", 0, "all")).toEqual(notYours);
      theirs.set({ status: "ready" });
      expect(messageWorker(LEAD, "theirs", "Hi")).toEqual(notYours);
      expect(await waitForWorkers(LEAD, ["theirs"])).toEqual(notYours);
      expect(await waitForWorkers(LEAD, ["mine", "theirs"])).toEqual(notYours);
      expect(await stopWorker(LEAD, "theirs", deps)).toEqual(notYours);
      expect(await stopWorker(LEAD, "lead-front-2", deps)).toEqual(notYours);
      expect(theirs.prompt).not.toHaveBeenCalled();
      expect(stop).not.toHaveBeenCalled();
    });

    it("waits by default only for its own busy workers", async () => {
      put("theirs", new FakeSession("working"), workerTeam(SAME_TEAM_LEAD));
      expect(await waitForWorkers(LEAD, undefined)).toEqual({ ok: true, value: [] });
    });

    it("counts the limit for each lead", async () => {
      setTeam({ maxWorkers: 3 });
      for (const key of ["a1", "a2", "a3"]) put(key, new FakeSession("working"), workerTeam());
      expect(workerPrograms(LEAD)).toMatchObject({ value: { running: 3, maxWorkers: 3 } });
      expect(workerPrograms(SAME_TEAM_LEAD)).toMatchObject({
        value: { running: 0, maxWorkers: 3 },
      });
      const other = fakes("refused", "b1");
      expect(await startedWorker(TASK, other, SAME_TEAM_LEAD)).toMatchObject({ ok: true });
      expect(other.confirm).not.toHaveBeenCalled();
      const over = fakes();
      expect(await startWorker(LEAD, TASK, over.deps)).toMatchObject({ ok: false });
      expect(over.confirm).toHaveBeenCalledWith(
        expect.objectContaining({ running: 3, maxWorkers: 3 }),
        expect.any(AbortSignal),
      );
    });

    it("counts a lead's pending starts against its own limit alone", async () => {
      setTeam({ maxWorkers: 1 });
      const first = fakes("refused", "a1");
      const { pending, folder } = startWaitingForGit(LEAD, first);
      const other = fakes("refused", "b1");
      expect(await startedWorker(TASK, other, SAME_TEAM_LEAD)).toMatchObject({ ok: true });
      expect(other.confirm).not.toHaveBeenCalled();
      const second = fakes("refused", "a2");
      expect(await startWorker(LEAD, TASK, second.deps)).toMatchObject({ ok: false });
      expect(second.confirm).toHaveBeenCalledWith(
        expect.objectContaining({ running: 1, maxWorkers: 1 }),
        expect.any(AbortSignal),
      );
      folder();
      await vi.waitFor(() => expect(first.start).toHaveBeenCalled());
      first.session.set({ status: "ready" });
      expect(await pending).toMatchObject({ ok: true });
    });

    it("cancels only its own pending starts when one of them ends", async () => {
      const mine = fakes("refused", "a1");
      const theirs = fakes("refused", "b1");
      const first = startWaitingForGit(LEAD, mine);
      const second = startWaitingForGit(SAME_TEAM_LEAD, theirs);
      await vi.waitFor(() => expect(theirs.made).toHaveBeenCalled());
      await agentSessionOf("lead-front")?.stop();
      first.folder();
      second.folder();
      expect(await first.pending).toMatchObject({ ok: false });
      expect(mine.start).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(theirs.start).toHaveBeenCalled());
      theirs.session.set({ status: "ready" });
      expect(await second.pending).toMatchObject({ ok: true, value: { id: "b1" } });
    });

    it("stops only its own workers when it ends", async () => {
      const mine = put("a1", new FakeSession("working"), workerTeam());
      const theirs = put("b1", new FakeSession("working"), workerTeam(SAME_TEAM_LEAD));
      await endLeadWorkers("lead-front");
      expect(mine.stop).toHaveBeenCalledTimes(1);
      expect(agentSessionOf("a1")).toBeUndefined();
      expect(theirs.stop).not.toHaveBeenCalled();
      expect(listWorkers(SAME_TEAM_LEAD)).toMatchObject({ ok: true, value: [{ id: "b1" }] });
    });

    it("answers a wait that the workers ended when the lead ends during it", async () => {
      const mine = put("a1", new FakeSession("working"), workerTeam());
      const waiting = waitForWorkers(LEAD, ["a1"], 10);
      await agentSessionOf("lead-front")?.stop();
      mine.set({ status: "ended" });
      expect(await waiting).toEqual(
        refused(
          "Those workers ended with their lead and are gone. Their folders and branches stay.",
        ),
      );
    });

    it("keeps a reopened lead from the workers still stopping since its earlier run", async () => {
      const use = fakes("refused", "a1");
      await startedWorker(TASK, use);
      let stopped = () => {};
      use.session.stop.mockImplementationOnce(
        () => new Promise<void>((resolve) => (stopped = resolve)),
      );
      const ending = endLeadWorkers("lead-front");
      expect(listWorkers(LEAD)).toEqual({ ok: true, value: [] });
      expect(workerPrograms(LEAD)).toMatchObject({ value: { running: 0 } });
      expect(readWorker(LEAD, "a1")).toEqual(refused("That worker isn't one of yours."));
      stopped();
      await ending;
    });

    it("starts a worker from the lead's worktree, and names the branch in the question", async () => {
      const use = fakes("approved");
      await startedWorker({ ...TASK, program: GEMINI.id, repos: ["web"] }, use);
      expect(use.made).toHaveBeenCalledWith(
        "/home/a/relay",
        expect.any(String),
        ["web"],
        LEAD_FOLDER.worktree,
      );
      expect(use.confirm.mock.calls[0][0]).toMatchObject({ from: LEAD_FOLDER.branch });
      expect(use.start.mock.calls[0][4]).toMatchObject({
        team: { role: "worker", teamId: "t-front", leadKey: "lead-front" },
      });
    });

    it("starts a worker of a lead without a folder from the project's folder", async () => {
      const use = fakes("approved");
      await startedWorker({ ...TASK, program: GEMINI.id }, use, SAME_TEAM_LEAD);
      expect(use.made.mock.calls[0][3]).toBeUndefined();
      expect(use.confirm.mock.calls[0][0]).toMatchObject({ from: null });
    });

    it("names the lead to its workers by its title, else by its identity", async () => {
      const titled = agentSessionOf("lead-front") as unknown as FakeSession;
      titled.set({ title: "Message search" });
      const use = fakes("approved", "a1");
      await startedWorker({ ...TASK, program: GEMINI.id }, use);
      expect(use.confirm.mock.calls[0][0]).toMatchObject({
        leadName: LEAD.name,
        leadTitle: "Message search",
      });
      expect(use.session.prompt).toHaveBeenCalledWith(TASK_PROMPT, undefined, "Message search");
      expect(use.start.mock.calls[0][4]).toMatchObject({ team: { leadName: "Message search" } });
      expect(useWorkerHistoryStore.getState().workers[0]).toMatchObject({
        role: "worker",
        leadId: "lead-front",
        leadName: "Message search",
      });
      use.session.set({ status: "ready" });
      messageWorker(LEAD, "a1", "Go on");
      expect(use.session.prompt).toHaveBeenLastCalledWith(
        workerPrompt("Go on", FRONTEND),
        undefined,
        "Message search",
      );
    });

    it("says what stopping one of them ends and leaves running", () => {
      const one = agentSessionOf("lead-front") as unknown as FakeSession;
      one.set({ title: "Search" });
      expect(stopLeadText("lead-front")).toBe(
        "It has no workers running. Frontend lead keeps running. Folders and branches stay.",
      );
      put("a1", new FakeSession("working"), workerTeam());
      put("a-ended", new FakeSession("ended"), workerTeam());
      put("b1", new FakeSession("working"), workerTeam(SAME_TEAM_LEAD));
      put("ops", new FakeSession("working"), OPS_LEAD);
      expect(stopLeadText("lead-front")).toBe(
        "Its 1 worker stops too. Frontend lead keeps running. Folders and branches stay.",
      );
      put("a2", new FakeSession("ready"), workerTeam());
      const third = put("lead-front-3", new FakeSession("ready"), FRONT_LEAD);
      third.set({ title: "Docs" });
      expect(stopLeadText("lead-front")).toBe(
        "Its 2 workers stop too. Frontend lead and Docs keep running. Folders and branches stay.",
      );
      expect(stopLeadText("ops")).toBe("It has no workers running. Folders and branches stay.");
      expect(stopLeadText("a1")).toBeNull();
      expect(stopLeadText("missing")).toBeNull();
    });
  });

  describe("two teams in one project", () => {
    beforeEach(leadsLive);

    it("keeps a lead of one team from the other team's workers", async () => {
      const { deps, stop } = fakes();
      const theirs = put("theirs", new FakeSession("ready"), workerTeam(OTHER_LEAD));
      put("mine", new FakeSession("ready"), workerTeam());
      const notYours = refused("That worker isn't one of yours.");
      expect(listWorkers(LEAD)).toMatchObject({ ok: true, value: [{ id: "mine" }] });
      expect(listWorkers(OTHER_LEAD)).toMatchObject({ ok: true, value: [{ id: "theirs" }] });
      expect(readWorker(LEAD, "theirs")).toEqual(notYours);
      expect(messageWorker(LEAD, "theirs", "Hi")).toEqual(notYours);
      expect(await waitForWorkers(LEAD, ["theirs"])).toEqual(notYours);
      expect(await stopWorker(LEAD, "theirs", deps)).toEqual(notYours);
      expect(theirs.prompt).not.toHaveBeenCalled();
      expect(stop).not.toHaveBeenCalled();
    });

    it("reaches no worker of the same team id in another project", () => {
      put("elsewhere", new FakeSession("ready"), workerTeam(), "site");
      expect(listWorkers(LEAD)).toEqual({ ok: true, value: [] });
      expect(readWorker(LEAD, "elsewhere")).toEqual(refused("That worker isn't one of yours."));
    });

    it("refuses a lead whose team is gone", async () => {
      const use = fakes();
      const gone = { ...LEAD, leadOf: "t-gone" };
      expect(workerPrograms(gone)).toEqual(refused("This team is gone."));
      expect(await startWorker(gone, TASK, use.deps)).toEqual(refused("This team is gone."));
      expect(use.start).not.toHaveBeenCalled();
    });

    it("refuses every worker tool to a lead whose team is gone or whose project has teams off", async () => {
      put("w1", new FakeSession("ready"), workerTeam(), "relay");
      const gone = { ...LEAD, leadOf: "t-gone" };
      expect(listWorkers(gone)).toEqual(refused("This team is gone."));
      expect(readWorker(gone, "w1")).toEqual(refused("This team is gone."));
      expect(messageWorker(gone, "w1", "Go on.")).toEqual(refused("This team is gone."));
      expect(await waitForWorkers(gone, ["w1"], 1)).toEqual(refused("This team is gone."));
      expect(await stopWorker(gone, "w1")).toEqual(refused("This team is gone."));
      setTeam({ on: false });
      expect(listWorkers(LEAD)).toEqual(refused("Agent teams are off in this project."));
      expect(readWorker(LEAD, "w1")).toEqual(refused("Agent teams are off in this project."));
    });

    it("gives each team its own allowance and limit", async () => {
      put("front-1", new FakeSession("working"), workerTeam());
      expect(workerPrograms(OTHER_LEAD)).toMatchObject({
        ok: true,
        value: { programs: [{ id: "p-claude" }], running: 0, maxWorkers: 1 },
      });
      const within = fakes();
      await startedWorker(TASK, within, OTHER_LEAD);
      expect(within.confirm).not.toHaveBeenCalled();
      expect(within.start.mock.calls[0][4]).toMatchObject({
        team: { role: "worker", teamId: "t-ops", leadName: OTHER_LEAD.name },
      });
      const over = fakes();
      await startWorker(OTHER_LEAD, TASK, over.deps);
      expect(over.confirm).toHaveBeenCalledWith(
        expect.objectContaining({ teamName: "DevOps", leadName: OTHER_LEAD.name }),
        expect.any(AbortSignal),
      );
      const codex = fakes();
      await startWorker(OTHER_LEAD, { ...TASK, program: CODEX.id }, codex.deps);
      expect(codex.confirm).toHaveBeenCalledTimes(1);
    });

    it("names the worker's branch after its team", async () => {
      const use = fakes();
      await startedWorker({ ...TASK, name: "Rotate keys" }, use, OTHER_LEAD);
      expect(use.made).toHaveBeenCalledWith(
        "/home/a/relay",
        expect.stringMatching(/^devops-rotate-keys-[a-z0-9]{6}$/u),
        undefined,
        undefined,
      );
    });
  });

  describe("stopping", () => {
    it("stops one of the lead's workers, and refuses another's", async () => {
      const { deps, stop } = fakes();
      leadsLive();
      put("mine", new FakeSession("working"), workerTeam());
      put("theirs", new FakeSession("working"), workerTeam(OTHER_LEAD));
      expect(await stopWorker(LEAD, "theirs", deps)).toEqual(
        refused("That worker isn't one of yours."),
      );
      expect(await stopWorker(LEAD, "mine", deps)).toEqual({ ok: true, value: "stopped" });
      expect(stop.mock.calls).toEqual([["mine"]]);
    });

    it("stops the project's live leads and workers of every team, and nothing else", async () => {
      const { deps, stop } = fakes();
      put("lead", new FakeSession("ready"), FRONT_LEAD);
      put("w1", new FakeSession("working"), workerTeam());
      put("w2", new FakeSession("waiting"), workerTeam(OTHER_LEAD));
      put("ended", new FakeSession("ended"), workerTeam());
      put("person", new FakeSession("ready"), null);
      put("other-project", new FakeSession("ready"), FRONT_LEAD, "site");
      await stopTeam("relay", undefined, deps);
      expect(stop.mock.calls.map(([key]) => key).sort()).toEqual(["lead", "w1", "w2"]);
    });

    it("stops one team's live leads and workers, and leaves the other team running", async () => {
      const { deps, stop } = fakes();
      put("lead", new FakeSession("ready"), FRONT_LEAD);
      put("w1", new FakeSession("working"), workerTeam());
      put("ops-lead", new FakeSession("ready"), OPS_LEAD);
      put("ops-1", new FakeSession("working"), workerTeam(OTHER_LEAD));
      put("other-project", new FakeSession("ready"), FRONT_LEAD, "site");
      await stopTeam("relay", "t-front", deps);
      expect(stop.mock.calls.map(([key]) => key).sort()).toEqual(["lead", "w1"]);
    });

    it("stops a team taken away and disconnects its lead identities, and keeps an edited one running", async () => {
      const { deps, stop } = fakes();
      const identity = (id: string, leadOf: string): ConnectedAgent => ({
        ...LEAD,
        id,
        leadOf,
      });
      useConnectedAgentsStore.setState({
        agents: [identity("front-identity", "t-front"), identity("ops-identity", "t-ops")],
      });
      put("lead", new FakeSession("ready"), FRONT_LEAD);
      put("w1", new FakeSession("working"), workerTeam());
      put("ops-lead", new FakeSession("ready"), OPS_LEAD);
      await applyTeamSettings(
        "relay",
        { on: true, teams: [{ ...FRONTEND, name: "Web", maxWorkers: 4 }] },
        deps,
      );
      expect(stop.mock.calls).toEqual([["ops-lead"]]);
      expect(useConnectedAgentsStore.getState().agents.map((agent) => agent.id)).toEqual([
        "front-identity",
      ]);
      const { local } = useProjectsStore.getState().projects[0];
      expect(local.teams.teams.map((team) => team.name)).toEqual(["Web"]);
    });

    it("stops every team when the settings turn teams off, and only then", async () => {
      const { deps, stop } = fakes();
      put("lead", new FakeSession("ready"), FRONT_LEAD);
      put("ops-lead", new FakeSession("ready"), OPS_LEAD);
      await applyTeamSettings(
        "relay",
        { ...TEAMS, teams: [{ ...FRONTEND, maxWorkers: 9 }, DEVOPS] },
        deps,
      );
      expect(stop).not.toHaveBeenCalled();
      expect(useProjectsStore.getState().projects[0].local.teams.teams[0].maxWorkers).toBe(5);
      await applyTeamSettings("relay", { ...TEAMS, on: false }, deps);
      expect(stop.mock.calls.map(([key]) => key).sort()).toEqual(["lead", "ops-lead"]);
      await applyTeamSettings("relay", { ...TEAMS, on: false }, deps);
      expect(stop).toHaveBeenCalledTimes(2);
    });
  });
  describe("the project page's view of the teams", () => {
    it("gives one view per team in the person's order, and none for a project that is gone", () => {
      expect(projectTeamViews("relay").map((view) => view.team.name)).toEqual([
        "Frontend",
        "DevOps",
      ]);
      expect(projectTeamViews("gone")).toEqual([]);
    });

    it("shows the running leads, the oldest first, each with its branch and where it started", () => {
      const lead = new FakeSession("working");
      lead.set({ title: "Ship the release" });
      put("lead", lead, FOLDER_LEAD);
      put("ended", new FakeSession("ended"), FRONT_LEAD);
      put("failed", new FakeSession("failed"), FRONT_LEAD);
      put("elsewhere", new FakeSession("ready"), FRONT_LEAD, "site");
      put("legacy", new FakeSession("ready"), FRONT_LEAD);
      put("several", new FakeSession("starting"), {
        role: "lead",
        teamId: "t-front",
        folder: {
          ...LEAD_FOLDER,
          repos: ["rim-ui"],
          bases: [{ ...LEAD_FOLDER.bases[0], repo: "rim-ui" }],
        },
      });
      const [front, ops] = projectTeamViews("relay");
      expect(front.leads.map((item) => item.key)).toEqual(["lead", "legacy", "several"]);
      expect(front.leads[0]).toEqual({
        key: "lead",
        name: "Ship the release",
        program: "Claude Code",
        model: null,
        status: "working",
        branch: LEAD_FOLDER.branch,
        contextUsed: null,
        live: true,
        baseBranch: "master",
        repos: [],
        workers: [],
        runningWorkers: 0,
      });
      expect(front.leads[1]).toMatchObject({
        name: "Frontend lead",
        branch: null,
        baseBranch: null,
      });
      expect(front.leads[2]).toMatchObject({ baseBranch: null, repos: ["rim-ui"] });
      expect(ops.leads).toEqual([]);
    });

    it("lists each lead's own workers in memory, the newest activity first", async () => {
      leadsLive();
      put("lead-front-2", new FakeSession("working"), FRONT_LEAD);
      const use = fakes("refused", "started");
      await startedWorker(TASK, use);
      put("no-time", new FakeSession("working"), workerTeam(LEAD, "rim/no-time"));
      put("second", new FakeSession("working"), workerTeam(SAME_TEAM_LEAD));
      put("ops-worker", new FakeSession("working"), workerTeam(OTHER_LEAD));
      const [front, ops] = projectTeamViews("relay");
      const keys = (lead: LeadView) => lead.workers.map((worker) => worker.key);
      expect(front.leads.map(keys)).toEqual([["no-time", "started"], ["second"]]);
      expect(front.leads[0].workers[1]).toMatchObject({
        name: "Fix build",
        program: "Claude Code",
        branch: FOLDER.branch,
      });
      expect(ops.leads.map(keys)).toEqual([["ops-worker"]]);
    });

    it("counts the running workers and lists the members waiting, each lead before its workers", () => {
      put("lead-front", new FakeSession("waiting"), FRONT_LEAD);
      put("lead-front-2", new FakeSession("waiting"), FRONT_LEAD);
      put("w-second", new FakeSession("waiting"), workerTeam(SAME_TEAM_LEAD));
      put("w-wait", new FakeSession("waiting"), workerTeam());
      put("w-ready", new FakeSession("ready"), workerTeam());
      put("w-ended", new FakeSession("ended"), workerTeam());
      const [front] = projectTeamViews("relay");
      expect(front.runningWorkers).toBe(3);
      expect(front.leads.map((lead) => lead.runningWorkers)).toEqual([2, 1]);
      expect(front.waiting.map((member) => member.key)).toEqual([
        "lead-front",
        "w-wait",
        "lead-front-2",
        "w-second",
      ]);
    });

    it("gives each member's context use and the model its session is set to", () => {
      const lead = new FakeSession("ready");
      lead.set({
        usage: { used: 41_200, size: 200_000, cost: null },
        configOptions: [
          {
            id: "model",
            name: "Model",
            description: null,
            category: "model",
            currentValue: "sonnet",
            groups: [
              { name: null, choices: [{ value: "sonnet", name: "Sonnet", description: null }] },
            ],
          },
        ],
      });
      put("lead-front", lead, FRONT_LEAD);
      put("w1", new FakeSession("working"), workerTeam());
      const [front] = projectTeamViews("relay");
      expect(front.leads[0]).toMatchObject({ contextUsed: 41_200, model: "Sonnet" });
      expect(front.leads[0].workers[0]).toMatchObject({ contextUsed: null, model: null });
    });
  });

  describe("past workers", () => {
    beforeEach(leadsLive);

    const reply = (text: string): TranscriptItem => ({
      kind: "agent_message",
      id: "i1",
      messageId: null,
      content: [{ type: "text", text }],
    });

    /** The one past worker kept. */
    function past() {
      const { workers } = useWorkerHistoryStore.getState();
      expect(workers).toHaveLength(1);
      return workers[0];
    }

    /** Starts a worker with the clock at 09:00, the time its start and end are kept at. */
    async function started() {
      const use = fakes("refused", "w1");
      const now = () => Date.UTC(2026, 11, 10, 9);
      await startedWorker(TASK, { ...use, deps: { ...use.deps, now } });
      return use.session;
    }

    it("adds a started worker as running, with the lead's task and where each repository started", async () => {
      await started();
      expect(past()).toEqual({
        id: "w1",
        role: "worker",
        leadId: "lead-front",
        leadName: "Claude Code lead in Relay",
        projectId: "relay",
        teamId: "t-front",
        teamName: "Frontend",
        name: "Fix build",
        program: "Claude Code",
        model: null,
        task: "Make the build pass.",
        result: null,
        startedAt: "2026-12-10T09:00:00.000Z",
        endedAt: null,
        end: "running",
        branch: FOLDER.branch,
        worktree: FOLDER.worktree,
        repos: [],
        bases: FOLDER.bases,
        cleaned: null,
        folderKept: false,
      });
    });

    it("keeps the result of a finished turn, and the agent's title as the name", async () => {
      const session = await started();
      session.set({ title: "Fixing the build" });
      expect(past().name).toBe("Fixing the build");
      session.set({ status: "ready", transcript: [reply("Fixed it.")] });
      expect(past()).toMatchObject({ result: "Fixed it.", end: "running" });
    });

    it("records done for a worker ended after its turn, and stopped for one ended while working", async () => {
      const session = await started();
      session.set({ status: "ready", transcript: [reply("All green.")] });
      session.set({ status: "ended" });
      expect(past()).toMatchObject({
        end: "done",
        endedAt: "2026-12-10T09:00:00.000Z",
        result: "All green.",
      });
      useWorkerHistoryStore.setState({ workers: [] });
      await stopAllAgentSessions();
      leadsLive();
      const busy = await started();
      busy.set({ transcript: [reply("Half way.")] });
      busy.set({ status: "ended" });
      expect(past()).toMatchObject({ end: "stopped", result: "Half way." });
    });

    it("records a worker stopped with its lead while working as ended with its lead", async () => {
      await started();
      await endLeadWorkers("lead-front");
      expect(past().end).toBe("ended_with_lead");
    });

    it("records a worker stopped with its lead after its turn as done", async () => {
      const session = await started();
      session.set({ status: "ready" });
      await endLeadWorkers("lead-front");
      expect(past().end).toBe("done");
    });

    it("records a failed worker as failed", async () => {
      const session = await started();
      session.set({ status: "failed", error: "It crashed." });
      expect(past()).toMatchObject({ end: "failed", endedAt: "2026-12-10T09:00:00.000Z" });
    });
  });

  describe("past leads", () => {
    beforeEach(() => {
      agent.reset();
      agent
        .on("initialize", () => helloAnswer())
        .on("session/new", () => ({ sessionId: "sess_1" }))
        .on("session/load", () => ({}))
        .on("session/prompt", () => ({ stopReason: "end_turn" }))
        .on("session/cancel", () => undefined);
      setAgentSessionDepsForTests({
        bridgeStatus: () =>
          Promise.resolve({ enabled: true, listening: true, error: null, port: 47821 }),
      });
    });

    afterEach(() => setAgentSessionDepsForTests({}));

    const past = () => useWorkerHistoryStore.getState().workers;
    const ready = (key: string) =>
      vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));

    /** Starts a real lead session of the Frontend team in {@link LEAD_FOLDER}. */
    async function startedLead(name = ""): Promise<string> {
      const result = await startLeadSession(
        CLAUDE,
        { projectId: "relay", teamId: "t-front", name, slug: "frontend-search-aaaaaa" },
        {
          makeWorkerFolder: () => Promise.resolve(LEAD_FOLDER),
          now: () => Date.UTC(2026, 11, 10, 9),
        },
      );
      const key = result.ok ? result.value : "";
      await ready(key);
      return key;
    }

    it("keeps a started lead as running, then its title and that it was stopped", async () => {
      const key = await startedLead();
      expect(past()).toEqual([
        {
          id: key,
          role: "lead",
          leadId: null,
          leadName: null,
          projectId: "relay",
          teamId: "t-front",
          teamName: "Frontend",
          name: "Frontend lead",
          program: "Claude Code",
          model: null,
          task: "",
          result: null,
          startedAt: "2026-12-10T09:00:00.000Z",
          endedAt: null,
          end: "running",
          branch: LEAD_FOLDER.branch,
          worktree: LEAD_FOLDER.worktree,
          repos: [],
          bases: LEAD_FOLDER.bases,
          cleaned: null,
          folderKept: false,
        },
      ]);
      agent.update("sess_1", { sessionUpdate: "session_info_update", title: "Message search" });
      await vi.waitFor(() => expect(past()[0].name).toBe("Message search"));
      renameAgentSession(key, "Search");
      expect(past()[0].name).toBe("Search");
      await agentSessionOf(key)?.stop();
      expect(past()[0]).toMatchObject({
        end: "stopped",
        endedAt: expect.any(String),
        result: null,
      });
    });

    it("records a lead whose program fails as failed", async () => {
      agent.on("session/new", () => {
        throw new Error("No.");
      });
      const result = await startLeadSession(
        CLAUDE,
        { projectId: "relay", teamId: "t-front", name: "Search", slug: "s-aaaaaa" },
        { makeWorkerFolder: () => Promise.resolve(LEAD_FOLDER) },
      );
      expect(result.ok).toBe(true);
      expect(past()[0]).toMatchObject({ name: "Search", end: "running" });
      await vi.waitFor(() => expect(past()[0].end).toBe("failed"));
    });

    it("runs again when the lead is reopened or tried again, while another lead runs", async () => {
      const key = await startedLead("Search");
      await agentSessionOf(key)?.prompt("Hello");
      await agentSessionOf(key)?.stop();
      expect(past()[0].end).toBe("stopped");
      put("lead-front-2", new FakeSession("working"), FRONT_LEAD);
      expect(reopenAgentSession(key)).toBeNull();
      expect(past()[0]).toMatchObject({ id: key, end: "running", endedAt: null });
      await ready(key);
      expect(agent.requests("session/load")[0].params).toMatchObject({ cwd: LEAD_FOLDER.folder });
      expect(
        projectTeamViews("relay")[0]
          .leads.map((lead) => lead.key)
          .sort(),
      ).toEqual([key, "lead-front-2"].sort());
      expect(await retryAgentSession(key)).toBeNull();
      expect(past()[0]).toMatchObject({ end: "running", endedAt: null });
      await ready(key);
      await agentSessionOf(key)?.stop();
      expect(past()).toHaveLength(1);
      expect(past()[0].end).toBe("stopped");
    });

    it("adds the entry of a reopened lead again when it was dropped, as the newest", async () => {
      const key = await startedLead("Search");
      await agentSessionOf(key)?.prompt("Hello");
      await agentSessionOf(key)?.stop();
      const [dropped] = past();
      const newer = Array.from({ length: 50 }, (_, index) => ({
        ...dropped,
        id: `newer-${index}`,
        startedAt: "2026-12-11T09:00:00.000Z",
      }));
      useWorkerHistoryStore.setState({ workers: newer });
      expect(reopenAgentSession(key)).toBeNull();
      expect(past()).toHaveLength(50);
      const entry = () => past().find((item) => item.id === key);
      expect(entry()).toEqual({
        ...dropped,
        startedAt: expect.any(String),
        end: "running",
        endedAt: null,
      });
      expect(Date.parse(entry()!.startedAt)).toBeGreaterThan(
        Date.parse("2026-12-11T09:00:00.000Z"),
      );
      await ready(key);
      await agentSessionOf(key)?.stop();
      expect(entry()).toMatchObject({ end: "stopped", endedAt: expect.any(String) });
    });

    it("adds a dropped entry again for a lead whose team was removed", async () => {
      const key = await startedLead("Search");
      await agentSessionOf(key)?.prompt("Hello");
      await agentSessionOf(key)?.stop();
      useWorkerHistoryStore.setState({ workers: [] });
      useProjectsStore.getState().setTeams("relay", { on: true, teams: [DEVOPS] });
      expect(reopenAgentSession(key)).toBeNull();
      expect(past()).toMatchObject([
        { id: key, teamId: "t-front", teamName: "Removed team", branch: LEAD_FOLDER.branch },
      ]);
    });

    describe("cleaning up", () => {
      const OPTIONS = {
        keepBranch: false,
        discardUncommitted: false,
        discardIgnored: false,
        discardUnmerged: false,
      };

      /** A lead that ended after a turn, so that it can be reopened. */
      async function endedLead(): Promise<string> {
        const key = await startedLead("Search");
        await agentSessionOf(key)?.prompt("Hello");
        await agentSessionOf(key)?.stop();
        expect(useAgentSessionsStore.getState().recent[0].canReopen).toBe(true);
        return key;
      }

      it("marks the entry and no longer offers to reopen the lead, also when the branch stays", async () => {
        for (const keepBranch of [false, true]) {
          const key = await endedLead();
          const entry = past().find((item) => item.id === key)!;
          git.cleanWorker.mockResolvedValueOnce({ folderKept: keepBranch });
          expect(await cleanPastEntry(entry, { ...OPTIONS, keepBranch })).toEqual({
            folderKept: keepBranch,
          });
          expect(git.cleanWorker).toHaveBeenLastCalledWith(entry.worktree, entry.bases, {
            ...OPTIONS,
            keepBranch,
          });
          expect(past().find((item) => item.id === key)).toMatchObject({
            cleaned: keepBranch ? "folder" : "all",
            folderKept: keepBranch,
          });
          expect(reopenAgentSession(key)).toBe("cannot_reopen");
        }
      });

      it("refuses a lead that was reopened meanwhile, and changes nothing", async () => {
        const key = await endedLead();
        const [entry] = past();
        expect(cleanUpRefusal(entry)).toBeNull();
        git.cleanWorker.mockClear();
        expect(reopenAgentSession(key)).toBeNull();
        const sentence = "This lead is running. Stop it before you clean it up.";
        expect(cleanUpRefusal(entry)).toBe(sentence);
        await expect(cleanPastEntry(entry, OPTIONS)).rejects.toThrow(sentence);
        expect(git.cleanWorker).not.toHaveBeenCalled();
        expect(past()[0]).toMatchObject({ cleaned: null, end: "running" });
      });

      it("changes nothing when the desktop app refuses", async () => {
        const key = await endedLead();
        git.cleanWorker.mockRejectedValueOnce(new Error("The branch isn't merged."));
        await expect(cleanPastEntry(past()[0], OPTIONS)).rejects.toThrow("isn't merged");
        expect(past()[0].cleaned).toBeNull();
        expect(
          useAgentSessionsStore.getState().recent.find((item) => item.key === key),
        ).toMatchObject({ canReopen: true });
      });
    });

    it("keeps no entry of a lead without a folder of its own", async () => {
      const key = startAgentSession(CLAUDE, "/home/a/relay", "relay", "", { team: FRONT_LEAD });
      await ready(key);
      await agentSessionOf(key)?.stop();
      expect(past()).toEqual([]);
    });
  });
});
