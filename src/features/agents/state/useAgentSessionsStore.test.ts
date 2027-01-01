import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const lookup = vi.hoisted(() => ({
  allowedAgentPrograms: vi.fn(() => Promise.resolve([] as { program: string; args: string[] }[])),
  findAgentPrograms: vi.fn((names: string[]) =>
    Promise.resolve(names.map(() => null as string | null)),
  ),
}));
vi.mock("../acp/agentRunner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../acp/agentRunner")>()),
  ...(await import("../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
  ...lookup,
}));
const notifications = vi.hoisted(() => ({ show: vi.fn(() => Promise.resolve()) }));
vi.mock("../../notifications/runtime/desktopNotification", () => ({
  showDesktopNotification: notifications.show,
}));
const focus = vi.hoisted(() => ({ current: false }));
vi.mock("../../../shared/utils/appWindows", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../shared/utils/appWindows")>()),
  focusedAppWindow: () => (focus.current ? { id: null, win: window } : null),
}));
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => "desktop",
}));

import { queryClient } from "../../../core/query/queryClient";
import { useToastStore } from "../../../shared/toast/useToastStore";
import { useShellStore } from "../../../shell/state/useShellStore";
import { queryKeys } from "../../../core/query/keys";
import { fakeAcpAgent as agent, helloAnswer } from "../../../test/fakeAcpAgent";
import {
  backgroundHello,
  ownTurnSpawned,
  taskEnded,
  taskSpawned,
} from "../../../test/fakeBackground";
import { useNotificationSettingsStore } from "../../notifications/state/useNotificationSettingsStore";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import { ADD_AGAIN, sessionGoneSentence, type AgentSession } from "../acp/agentSession";
import { leadPrompt } from "../runtime/addedByRim";
import { inQuietHours } from "../runtime/agentSessionNotifications";
import { useAgentProgramsStore, type AgentProgramProfile } from "./useAgentProgramsStore";
import {
  agentSessionOf,
  chooseAgentSessionModel,
  AGENT_TITLE_LENGTH,
  chooseAgentSessionOption,
  endLeadWorkers,
  markAgentSessionSeen,
  migrateRecentSessions,
  onWorkersForgotten,
  projectOfSession,
  reopenAgentSession,
  retryAgentSession,
  RECENT_SESSIONS_LIMIT,
  keepSessionPage,
  removeRecentAgentSession,
  renameAgentSession,
  requestStopAgentSession,
  setAgentSessionDepsForTests,
  shownTitle,
  startAgentSession,
  stopAllAgentSessions,
  teamOfSession,
  dismissAgentSession,
  setLeadInstructions,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
  type LeadFolder,
  type RecentAgentSession,
  type SessionTeam,
} from "./useAgentSessionsStore";
import { useSessionPageStore } from "./useSessionPageStore";
import { useStartAgentSessionStore } from "./useStartAgentSessionStore";
import { useTranscriptFoldStore } from "./useTranscriptFoldStore";

const TOKEN = "rimagent_sessions-store-token-0123456789abcdefghijk";

const PROFILE: AgentProgramProfile = {
  id: "p1",
  name: "Fake Agent",
  program: "fake-agent",
  resolvedProgram: "/usr/bin/fake-agent",
  args: [],
  defaultFolder: "/home/a/project",
  presetId: null,
  agentId: "a1",
  token: TOKEN,
  addedAt: "2026-11-10T10:00:00.000Z",
};

const SECRET = "the transcript text that must never be stored";

function entry(key: string, at: string, extra: Partial<RecentAgentSession> = {}) {
  return {
    key,
    profileId: "p1",
    agentName: "Fake Agent",
    cwd: "/p",
    acpSessionId: `acp-${key}`,
    title: null,
    customTitle: null,
    startedAt: at,
    lastActivityAt: at,
    canReopen: true,
    ...extra,
  };
}

/** The agent answers a prompt with `text` and ends the turn. */
function answersWith(text: string) {
  agent.on("session/prompt", (_params, id) => {
    queueMicrotask(() => {
      agent.update("sess_1", {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text },
      });
      agent.respond(id, { stopReason: "end_turn" });
    });
    return undefined;
  });
}

async function started(): Promise<string> {
  const key = startAgentSession(PROFILE, "/home/a/project");
  await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
  return key;
}

describe("agent sessions store", () => {
  beforeEach(() => {
    agent.reset();
    agent
      .on("initialize", () => helloAnswer())
      .on("session/new", () => ({ sessionId: "sess_1" }))
      .on("session/cancel", () => undefined);
    setAgentSessionDepsForTests({
      bridgeStatus: () =>
        Promise.resolve({ enabled: true, listening: true, error: null, port: 47821 }),
    });
    useAgentProgramsStore.setState({ profiles: [PROFILE] });
    focus.current = false;
  });

  afterEach(async () => {
    await stopAllAgentSessions();
    useAgentSessionsStore.setState({ recent: [] });
    useAgentProgramsStore.setState({ profiles: [] });
    useWorkspaceStore.setState({ workspaceId: null });
    useNotificationSettingsStore.setState({ enabled: true });
    useToastStore.setState({ toasts: [] });
    useShellStore.getState().reset();
    queryClient.clear();
    notifications.show.mockClear();
    setAgentSessionDepsForTests({});
  });

  it("lists a session once the agent opens it, titled by the first prompt", async () => {
    answersWith(SECRET);
    const key = await started();
    const [listed] = useAgentSessionsStore.getState().recent;
    expect(listed).toMatchObject({
      key,
      profileId: "p1",
      agentName: "Fake Agent",
      cwd: "/home/a/project",
      acpSessionId: "sess_1",
      title: null,
      // An agent keeps a session only from its first prompt.
      canReopen: false,
    });
    const long = `Check what is in #incidents ${"and then some more ".repeat(10)}`;
    await agentSessionOf(key)!.prompt(long);
    expect(useAgentSessionsStore.getState().recent[0].canReopen).toBe(true);
    const title = useAgentSessionsStore.getState().recent[0].title!;
    expect(title).toHaveLength(80);
    expect(title.startsWith("Check what is in #incidents and then")).toBe(true);
    expect(title.endsWith("…")).toBe(true);
    agent.update("sess_1", { sessionUpdate: "session_info_update", title: "Incident summary" });
    expect(useAgentSessionsStore.getState().recent[0].title).toBe("Incident summary");
  });

  it("names a lead after its task, not what RIM added for the team", async () => {
    answersWith("Done");
    const key = await started();
    await agentSessionOf(key)!.prompt(leadPrompt("Fix the build", "Frontend", "Plan first."));
    expect(useAgentSessionsStore.getState().recent[0].title).toBe("Fix the build");
  });

  it("forgets a lead's waiting instructions with its session and at sign-out", async () => {
    const waiting = () => useRunningAgentSessionsStore.getState().leadInstructions;
    agent.separateRuns = true;
    const closed = await started();
    const kept = await started();
    setLeadInstructions(closed, null);
    setLeadInstructions(kept, "Only read.");
    await agentSessionOf(closed)!.stop();
    dismissAgentSession(closed);
    expect(waiting()).toEqual({ [kept]: "Only read." });
    setLeadInstructions(kept, undefined);
    expect(waiting()).toEqual({});
    setLeadInstructions(kept, null);
    await stopAllAgentSessions();
    expect(waiting()).toEqual({});
  });

  it("offers no reopening of a session nothing was sent in, nor of one the agent lost", async () => {
    const key = await started();
    await stopAllAgentSessions();
    expect(reopenAgentSession(key)).toBe("cannot_reopen");

    // An entry kept as reopenable whose session the agent has no record of.
    const store = useAgentSessionsStore.getState();
    store.upsert({ ...store.recent[0], canReopen: true });
    agent.on("session/load", (_params, id) => {
      queueMicrotask(() => agent.fail(id, -32002, "Resource not found"));
      return undefined;
    });
    expect(reopenAgentSession(key)).toBeNull();
    await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("failed"));
    expect(agentSessionOf(key)?.getSnapshot().error).toBe(sessionGoneSentence("Fake Agent"));
    await vi.waitFor(() =>
      expect(useAgentSessionsStore.getState().recent[0].canReopen).toBe(false),
    );
  });

  it("finds a stored profile's allowed path before starting it", async () => {
    useAgentProgramsStore.setState({ profiles: [{ ...PROFILE, resolvedProgram: null }] });
    lookup.allowedAgentPrograms.mockResolvedValueOnce([{ program: "/opt/fake-agent", args: [] }]);
    lookup.findAgentPrograms.mockResolvedValueOnce(["/opt/fake-agent"]);
    const key = startAgentSession(useAgentProgramsStore.getState().profiles[0], "/home/a/project");
    await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
    expect(agent.startAgentRun).toHaveBeenCalledWith({
      program: "/opt/fake-agent",
      args: [],
      cwd: "/home/a/project",
    });
    expect(useAgentProgramsStore.getState().profiles[0].resolvedProgram).toBe("/opt/fake-agent");
  });

  it("fails with a sentence when the allowed path can't be found", async () => {
    const stale = { ...PROFILE, resolvedProgram: null };
    useAgentProgramsStore.setState({ profiles: [stale] });
    const key = startAgentSession(stale, "/home/a/project");
    await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("failed"));
    expect(agentSessionOf(key)?.getSnapshot().error).toBe(ADD_AGAIN);
    expect(agent.startAgentRun).not.toHaveBeenCalled();
  });

  it("stores the session's metadata and none of its transcript", async () => {
    answersWith(SECRET);
    const key = await started();
    await agentSessionOf(key)!.prompt("Summarise it");
    expect(JSON.stringify(agentSessionOf(key)!.transcript)).toContain(SECRET);
    const { partialize } = useAgentSessionsStore.persist.getOptions();
    const stored = JSON.stringify(partialize!(useAgentSessionsStore.getState()));
    expect(stored).not.toContain(SECRET);
    expect(stored).not.toContain(TOKEN);
    const [kept] = JSON.parse(stored).recent as Record<string, unknown>[];
    expect(Object.keys(kept).sort()).toEqual(
      [
        "acpSessionId",
        "agentName",
        "canReopen",
        "customTitle",
        "cwd",
        "key",
        "lastActivityAt",
        "profileId",
        "projectId",
        "startedAt",
        "team",
        "title",
      ].sort(),
    );
  });

  it("keeps the newest sessions within the limit", () => {
    const store = useAgentSessionsStore.getState();
    for (let i = 0; i < RECENT_SESSIONS_LIMIT + 3; i++) {
      store.upsert(entry(`k${i}`, new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString()));
    }
    const keys = useAgentSessionsStore.getState().recent.map((item) => item.key);
    expect(keys).toHaveLength(RECENT_SESSIONS_LIMIT);
    expect(keys[0]).toBe(`k${RECENT_SESSIONS_LIMIT + 2}`);
    expect(keys).not.toContain("k0");
    removeRecentAgentSession(keys[0]);
    expect(useAgentSessionsStore.getState().recent).toHaveLength(RECENT_SESSIONS_LIMIT - 1);
  });

  describe("projects", () => {
    const at = (i: number) => new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString();

    it("loads an entry saved without a project as one outside projects", () => {
      const { projectId: _gone, ...old } = entry("old", at(0));
      const { recent } = migrateRecentSessions({
        recent: [old, entry("x", at(1), { projectId: "" })],
      });
      expect(recent.map((item) => item.projectId)).toEqual([null, null]);
      expect(
        migrateRecentSessions({ recent: [entry("p", at(0), { projectId: "a" })] }).recent[0]
          .projectId,
      ).toBe("a");
    });

    it("cuts a stored list by group, the newest of each", () => {
      const stored = [];
      for (let i = 0; i < RECENT_SESSIONS_LIMIT + 1; i++) {
        stored.push(entry(`a${i}`, at(i), { projectId: "a" }));
        stored.push(entry(`n${i}`, at(i)));
      }
      stored.push(entry("b0", at(0), { projectId: "b" }));
      const keys = migrateRecentSessions({ recent: stored }).recent.map((item) => item.key);
      expect(keys).toHaveLength(RECENT_SESSIONS_LIMIT * 2 + 1);
      expect(keys).not.toContain("a0");
      expect(keys).not.toContain("n0");
      expect(keys).toContain("b0");
    });

    it("trims each group on its own, and keeps an old one that is running", async () => {
      const store = useAgentSessionsStore.getState();
      const key = await started();
      store.upsert({ ...entry(key, at(0)), acpSessionId: "sess_1" });
      for (let i = 1; i <= RECENT_SESSIONS_LIMIT; i++) {
        store.upsert(entry(`a${i}`, at(i), { projectId: "a" }));
      }
      store.upsert(entry("b1", at(0), { projectId: "b" }));
      store.upsert(entry("a0", at(0), { projectId: "a" }));
      store.upsert(entry("z", at(RECENT_SESSIONS_LIMIT + 1)));
      const keys = useAgentSessionsStore.getState().recent.map((item) => item.key);
      expect(keys).not.toContain("a0");
      expect(keys).toContain("b1");
      expect(keys).toContain("a1");
      expect(keys).toContain(key);
    });

    it("keeps a running session over the limit of its project", async () => {
      const key = startAgentSession(PROFILE, "/p", "a");
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
      const store = useAgentSessionsStore.getState();
      for (let i = 1; i <= RECENT_SESSIONS_LIMIT; i++) {
        store.upsert(entry(`a${i}`, at(i + 5), { projectId: "a" }));
      }
      store.upsert({
        ...useAgentSessionsStore.getState().recent.find((e) => e.key === key)!,
        lastActivityAt: at(0),
      });
      expect(useAgentSessionsStore.getState().recent.map((item) => item.key)).toContain(key);
    });

    it("keeps the project of a session when it starts, updates, reopens and retries", async () => {
      const key = startAgentSession(PROFILE, "/home/a/project", "a");
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
      expect(projectOfSession(key)).toBe("a");
      expect(useAgentSessionsStore.getState().recent[0].projectId).toBe("a");
      agent.update("sess_1", { sessionUpdate: "session_info_update", title: "Titled" });
      expect(useAgentSessionsStore.getState().recent[0]).toMatchObject({
        title: "Titled",
        projectId: "a",
      });
      agent.on("session/prompt", () => ({ stopReason: "end_turn" }));
      await agentSessionOf(key)!.prompt("Hello");

      await stopAllAgentSessions();
      expect(useRunningAgentSessionsStore.getState().projectIds).toEqual({});
      expect(projectOfSession(key)).toBe("a");
      agent.on("session/load", () => ({}));
      expect(reopenAgentSession(key)).toBeNull();
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
      expect(projectOfSession(key)).toBe("a");
      agent.update("sess_1", { sessionUpdate: "session_info_update", title: "Again" });
      expect(useAgentSessionsStore.getState().recent[0]).toMatchObject({
        title: "Again",
        projectId: "a",
      });

      expect(await retryAgentSession(key)).toBeNull();
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
      expect(projectOfSession(key)).toBe("a");
      agent.update("sess_1", { sessionUpdate: "session_info_update", title: "Retried" });
      expect(useAgentSessionsStore.getState().recent[0]).toMatchObject({
        title: "Retried",
        projectId: "a",
      });
    });

    it("leaves nothing of a session signed out while its program still stopped", async () => {
      const worker = startAgentSession(PROFILE, "/p", "a", "", {
        team: {
          role: "worker",
          teamId: "t1",
          leadKey: "k-lead",
          branch: "rim/fix-build-abc123",
          worktree: "/home/a/project-fix-build-abc123",
          leadName: "Lead",
        },
      });
      await vi.waitFor(() => expect(agentSessionOf(worker)?.status).toBe("ready"));
      const session = agentSessionOf(worker)!;
      useStartAgentSessionStore
        .getState()
        .showFor({ projectId: "a", profileId: null, folder: "/p" });
      useTranscriptFoldStore.getState().toggle(`${worker}:call:1`);
      const stopping = stopAllAgentSessions();
      useAgentSessionsStore.setState({ recent: [] });
      await stopping;
      expect(session.status).toBe("ended");
      expect(useAgentSessionsStore.getState().recent).toEqual([]);
      expect(useStartAgentSessionStore.getState()).toMatchObject({ open: false, start: null });
      expect(useTranscriptFoldStore.getState().open).toEqual({});
    });

    it("does not retry a session signed out while its old run stopped", async () => {
      const key = startAgentSession(PROFILE, "/home/a/project", "a");
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
      const runs = agent.startAgentRun.mock.calls.length;
      const retry = retryAgentSession(key);
      await stopAllAgentSessions();
      expect(await retry).toBe("unknown");
      expect(useRunningAgentSessionsStore.getState().sessions).toEqual({});
      expect(agent.startAgentRun).toHaveBeenCalledTimes(runs);
    });

    it("keeps the prompt of a session opened again, not its scroll position", async () => {
      agent.on("session/load", () => ({}));
      agent.on("session/prompt", () => ({ stopReason: "end_turn" }));
      const key = startAgentSession(PROFILE, "/home/a/project", "a");
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
      await agentSessionOf(key)!.prompt("Hello");
      keepSessionPage(key, {
        text: "draft",
        scroll: { top: 300, behind: false, transcript: [], status: "ready" },
      });
      await agentSessionOf(key)!.stop();
      expect(reopenAgentSession(key)).toBeNull();
      expect(useSessionPageStore.getState().pages[key]).toMatchObject({
        text: "draft",
        scroll: null,
      });
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
    });

    it("does not move a session started outside projects into one", async () => {
      const key = await started();
      expect(projectOfSession(key)).toBeNull();
      useAgentSessionsStore.getState().upsert({
        ...useAgentSessionsStore.getState().recent[0],
        title: "x",
      });
      expect(projectOfSession(key)).toBeNull();
      expect(projectOfSession("missing")).toBeNull();
    });
  });

  describe("teams", () => {
    const at = (i: number) => new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString();
    const FOLDER: LeadFolder = {
      folder: "/home/a/project.rim-workers/t-search-aaaaaa",
      worktree: "/home/a/project.rim-workers/t-search-aaaaaa",
      branch: "rim/t-search-aaaaaa",
      repos: ["ui"],
      bases: [
        { repo: "ui", repository: "/home/a/project/ui", sha: "a".repeat(40), branch: "main" },
      ],
    };
    const LEAD: SessionTeam = { role: "lead", teamId: "t1", folder: FOLDER };
    const WORKER: SessionTeam = {
      role: "worker",
      teamId: "t1",
      leadKey: "k-lead",
      branch: "rim/fix-build-abc123",
      worktree: "/home/a/project-fix-build-abc123",
      leadName: "Fake Agent lead in A",
    };

    it("reads a stored lead's team place with a team id", () => {
      const read = (team: unknown) =>
        migrateRecentSessions({ recent: [entry("k", at(0), { team } as never)] }).recent[0].team;
      expect(read(LEAD)).toEqual(LEAD);
      expect(read({ ...LEAD, extra: 1 })).toEqual(LEAD);
      expect(read({ role: "lead" })).toBeNull();
      expect(read({ role: "lead", teamId: "" })).toBeNull();
      expect(read({ role: "lead", teamId: 7 })).toBeNull();
      expect(read({ role: "boss", teamId: "t1" })).toBeNull();
      expect(read(undefined)).toBeNull();
      expect(read("lead")).toBeNull();
    });

    it("reads a stored lead without a folder, or with a broken one, as working in the project's", () => {
      const read = (folder?: unknown) =>
        migrateRecentSessions({
          recent: [
            entry("k", at(0), {
              team: { role: "lead", teamId: "t1", ...(folder === undefined ? {} : { folder }) },
            } as never),
          ],
        }).recent[0];
      const plain = { role: "lead", teamId: "t1", folder: null };
      expect(read()).toMatchObject({ key: "k", cwd: "/p", canReopen: true, team: plain });
      expect(read({ ...FOLDER, extra: 1 }).team).toEqual(LEAD);
      for (const broken of [
        null,
        "folder",
        { ...FOLDER, folder: 7 },
        { ...FOLDER, worktree: "" },
        { ...FOLDER, branch: undefined },
        { ...FOLDER, repos: "ui" },
        { ...FOLDER, repos: [1] },
        { ...FOLDER, bases: null },
        { ...FOLDER, bases: [{ ...FOLDER.bases[0], sha: 1 }] },
      ]) {
        expect(read(broken).team).toEqual(plain);
      }
    });

    it("drops every stored entry of a worker, well formed or not", () => {
      const { teamId: _noTeam, ...noTeam } = WORKER;
      const { recent } = migrateRecentSessions({
        recent: [
          entry("worker", at(0), { team: WORKER }),
          entry("broken-worker", at(1), { team: { ...noTeam, branch: "" } } as never),
          entry("lead", at(2), { team: LEAD }),
          entry("alone", at(3)),
        ],
      });
      expect(recent.map((item) => item.key)).toEqual(["lead", "alone"]);
    });

    it("keeps no recent entry for a worker, and one for a lead", async () => {
      answersWith("done");
      const worker = startAgentSession(PROFILE, "/p", "a", "Fix the build", { team: WORKER });
      await vi.waitFor(() => expect(agentSessionOf(worker)?.status).toBe("ready"));
      await agentSessionOf(worker)!.prompt("Go", undefined, WORKER.leadName);
      const lead = startAgentSession(PROFILE, "/p", "a", "", { team: LEAD });
      await vi.waitFor(() => expect(agentSessionOf(lead)?.status).toBe("ready"));
      expect(useAgentSessionsStore.getState().recent.map((item) => item.key)).toEqual([lead]);
      expect(teamOfSession(worker)).toEqual(WORKER);
    });

    it("neither reopens nor retries a worker", async () => {
      const key = startAgentSession(PROFILE, "/p", "a", "", { team: WORKER });
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
      const session = agentSessionOf(key);
      expect(await retryAgentSession(key)).toBe("unknown");
      expect(reopenAgentSession(key)).toBe("unknown");
      expect(agentSessionOf(key)).toBe(session);
      expect(session?.status).toBe("ready");
      expect(agent.startAgentRun).toHaveBeenCalledTimes(1);
    });

    describe("when a lead ends", () => {
      /** Puts a stand-in worker session in memory with its team place and project, unseen. */
      function worker(key: string, team: SessionTeam, projectId: string, live: boolean) {
        const session = {
          status: live ? "working" : "ended",
          stop: vi.fn(() => {
            session.status = "ended";
            return Promise.resolve();
          }),
        };
        useRunningAgentSessionsStore.setState((state) => ({
          sessions: { ...state.sessions, [key]: session as unknown as AgentSession },
          projectIds: { ...state.projectIds, [key]: projectId },
          teams: { ...state.teams, [key]: team },
          unseen: { ...state.unseen, [key]: true },
        }));
        return session;
      }

      it("stops its own live workers and forgets them all, and no other lead's of the same team", async () => {
        const forgotten = vi.fn();
        const off = onWorkersForgotten(forgotten);
        agent.separateRuns = true;
        const lead = startAgentSession(PROFILE, "/p", "a", "", { team: LEAD });
        await vi.waitFor(() => expect(agentSessionOf(lead)?.status).toBe("ready"));
        const other = startAgentSession(PROFILE, "/p", "a", "", { team: LEAD });
        await vi.waitFor(() => expect(agentSessionOf(other)?.status).toBe("ready"));
        const mine = { ...WORKER, leadKey: lead };
        const live = worker("w-live", mine, "a", true);
        const ended = worker("w-ended", mine, "a", false);
        const theirs = worker("w-other-lead", { ...WORKER, leadKey: other }, "a", true);
        useRunningAgentSessionsStore.setState({
          focusComposerKey: "w-live",
          stopConfirmKey: "w-ended",
          renameKey: "w-other-lead",
        });

        // An ended worker stays while its lead runs, so the lead can still read it.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        expect(agentSessionOf("w-ended")).toBeDefined();
        expect(forgotten).not.toHaveBeenCalled();

        await agentSessionOf(lead)!.stop();
        await vi.waitFor(() => expect(forgotten).toHaveBeenCalledTimes(1));
        expect(forgotten).toHaveBeenCalledWith(["w-live", "w-ended"]);
        expect(live.stop).toHaveBeenCalledTimes(1);
        expect(ended.stop).not.toHaveBeenCalled();
        const state = useRunningAgentSessionsStore.getState();
        const kept = [lead, other, "w-other-lead"].sort();
        expect(Object.keys(state.sessions).sort()).toEqual(kept);
        expect(Object.keys(state.projectIds).sort()).toEqual(kept);
        expect(Object.keys(state.teams).sort()).toEqual(kept);
        expect(Object.keys(state.unseen)).toEqual(["w-other-lead"]);
        expect(theirs.stop).not.toHaveBeenCalled();
        expect(agentSessionOf(other)?.status).toBe("ready");
        expect(state.focusComposerKey).toBeNull();
        expect(state.stopConfirmKey).toBeNull();
        expect(state.renameKey).toBe("w-other-lead");
        off();
      });

      it("asks before stopping a ready lead only while a worker of its own is live", async () => {
        const lead = startAgentSession(PROFILE, "/p", "a", "", { team: LEAD });
        await vi.waitFor(() => expect(agentSessionOf(lead)?.status).toBe("ready"));
        worker("w-live", { ...WORKER, leadKey: lead }, "a", true);
        expect(requestStopAgentSession(lead)).toBe(true);
        expect(useRunningAgentSessionsStore.getState().stopConfirmKey).toBe(lead);
        expect(agentSessionOf(lead)?.status).toBe("ready");
        await agentSessionOf(lead)!.stop();
        expect(useRunningAgentSessionsStore.getState().stopConfirmKey).toBeNull();

        const idle = startAgentSession(PROFILE, "/p", "a", "", { team: LEAD });
        await vi.waitFor(() => expect(agentSessionOf(idle)?.status).toBe("ready"));
        worker("w-ended", { ...WORKER, leadKey: idle }, "a", false);
        worker("w-other", { ...WORKER, leadKey: "another" }, "a", true);
        expect(requestStopAgentSession(idle)).toBe(true);
        await vi.waitFor(() => expect(agentSessionOf(idle)?.status).toBe("ended"));
        expect(useRunningAgentSessionsStore.getState().stopConfirmKey).toBeNull();
      });

      it("forgets the workers even when one of them can't be stopped", async () => {
        const failing = worker("w1", WORKER, "a", true);
        failing.stop.mockImplementationOnce(() => Promise.reject(new Error("gone")));
        await endLeadWorkers("k-lead");
        expect(useRunningAgentSessionsStore.getState().teams).toEqual({});
      });
    });

    it("keeps a session's team place in memory and in its entry, and forgets it with the session", async () => {
      const key = startAgentSession(PROFILE, "/p", "a", "", { team: LEAD });
      expect(teamOfSession(key)).toEqual(LEAD);
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
      expect(useAgentSessionsStore.getState().recent[0].team).toEqual(LEAD);
      await stopAllAgentSessions();
      expect(useRunningAgentSessionsStore.getState().teams).toEqual({});
      expect(teamOfSession(key)).toEqual(LEAD);
      expect(teamOfSession("missing")).toBeNull();
    });

    it("takes the composer focus for a lead's start, never for a worker's", async () => {
      useRunningAgentSessionsStore.setState({ focusComposerKey: null });
      const worker = startAgentSession(PROFILE, "/p", "a", "", { team: WORKER });
      expect(useRunningAgentSessionsStore.getState().focusComposerKey).toBeNull();
      const lead = startAgentSession(PROFILE, "/p", "a", "", { team: LEAD });
      expect(useRunningAgentSessionsStore.getState().focusComposerKey).toBe(lead);
      await vi.waitFor(() => expect(agentSessionOf(worker)?.status).toBe("ready"));
      await stopAllAgentSessions();
    });

    it("keeps no team place for a session outside a team", async () => {
      const key = await started();
      expect(teamOfSession(key)).toBeNull();
      expect(useAgentSessionsStore.getState().recent[0].team).toBeNull();
      expect(useRunningAgentSessionsStore.getState().teams).toEqual({});
    });

    it("forgets a worker's team place with its session when it is dismissed", async () => {
      const key = startAgentSession(PROFILE, "/p", "a", "", { team: WORKER });
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
      agent.exit({ code: 0, signal: null, reason: "exited" });
      dismissAgentSession(key);
      expect(useRunningAgentSessionsStore.getState().teams).toEqual({});
      expect(teamOfSession(key)).toBeNull();
    });

    it("reopens and retries a lead as the lead", async () => {
      const key = startAgentSession(PROFILE, "/p", "a", "", { team: LEAD });
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
      agent.on("session/prompt", () => ({ stopReason: "end_turn" }));
      await agentSessionOf(key)!.prompt("Hello");
      await stopAllAgentSessions();
      agent.on("session/load", () => ({}));
      expect(reopenAgentSession(key)).toBeNull();
      expect(useRunningAgentSessionsStore.getState().teams[key]).toEqual(LEAD);
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
      expect(await retryAgentSession(key)).toBeNull();
      expect(useRunningAgentSessionsStore.getState().teams[key]).toEqual(LEAD);
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
      expect(useAgentSessionsStore.getState().recent[0].team).toEqual(LEAD);
    });

    it("says nothing when a worker's turn ends, and still says when it waits for the person", async () => {
      answersWith(SECRET);
      const key = startAgentSession(PROFILE, "/p", "a", "", { team: WORKER });
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
      await agentSessionOf(key)!.prompt("Fix the build", undefined, WORKER.leadName);
      await new Promise<void>((resolve) => queueMicrotask(resolve));
      expect(notifications.show).not.toHaveBeenCalled();
      expect(useRunningAgentSessionsStore.getState().unseen).toEqual({});

      agent.on("session/prompt", () => {
        queueMicrotask(() =>
          agent.ask(9, "session/request_permission", {
            sessionId: "sess_1",
            toolCall: { toolCallId: "c1", title: "Run tests" },
            options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
          }),
        );
        return undefined;
      });
      void agentSessionOf(key)!.prompt("Run the tests", undefined, WORKER.leadName);
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("waiting"));
      expect(notifications.show).toHaveBeenCalledTimes(1);
      expect(useRunningAgentSessionsStore.getState().unseen).toEqual({ [key]: true });
    });
  });

  it("leaves out stored entries that lack what one needs", () => {
    const { recent } = migrateRecentSessions({
      recent: [entry("ok", "2026-11-01T00:00:00.000Z"), { key: "bad" }, null, 7],
    });
    expect(recent.map((item) => item.key)).toEqual(["ok"]);
    expect(migrateRecentSessions(null)).toEqual({ recent: [] });
  });

  describe("custom names", () => {
    const custom = () => useAgentSessionsStore.getState().recent[0];

    it("shows the person's name over the agent's title, and the title again once it is cleared", () => {
      useAgentSessionsStore
        .getState()
        .upsert(entry("a", "2026-12-01T10:00:00.000Z", { title: "Agent title" }));
      expect(shownTitle(custom())).toBe("Agent title");
      renameAgentSession("a", "  My name ");
      expect(custom().customTitle).toBe("My name");
      expect(shownTitle(custom())).toBe("My name");
      expect(custom().title).toBe("Agent title");
      renameAgentSession("a", "   ");
      expect(custom().customTitle).toBeNull();
      expect(shownTitle(custom())).toBe("Agent title");
    });

    it("cuts a name to the limit, to one line, without control characters", () => {
      useAgentSessionsStore.getState().upsert(entry("a", "2026-12-01T10:00:00.000Z"));
      renameAgentSession("a", "x".repeat(AGENT_TITLE_LENGTH + 30));
      expect(custom().customTitle).toHaveLength(AGENT_TITLE_LENGTH);
      renameAgentSession("a", "one\ntwo\u0000\u0007 three\u009f");
      expect(custom().customTitle).toBe("one two three");
      renameAgentSession("a", "\u0000\u0007");
      expect(custom().customTitle).toBeNull();
    });

    it("ignores a key that is not in the list", () => {
      renameAgentSession("none", "Name");
      expect(useAgentSessionsStore.getState().recent).toEqual([]);
    });

    it("survives the agent changing its title and a stop", async () => {
      answersWith("hi");
      const key = await started();
      await agentSessionOf(key)!.prompt("Do it");
      renameAgentSession(key, "Mine");
      agent.update("sess_1", { sessionUpdate: "session_info_update", title: "New agent title" });
      const now = useAgentSessionsStore.getState().recent[0];
      expect(now.title).toBe("New agent title");
      expect(now.customTitle).toBe("Mine");
      await agentSessionOf(key)!.stop();
      expect(useAgentSessionsStore.getState().recent[0].customTitle).toBe("Mine");
    });

    it("notifies with the person's name", async () => {
      answersWith("hi");
      const key = await started();
      await agentSessionOf(key)!.prompt("Do it");
      renameAgentSession(key, "Mine");
      focus.current = false;
      await agentSessionOf(key)!.prompt("Again");
      await vi.waitFor(() =>
        expect(notifications.show).toHaveBeenLastCalledWith(
          expect.objectContaining({ body: "Mine" }),
        ),
      );
    });

    it("reads a stored name defensively", () => {
      const at = "2026-12-01T10:00:00.000Z";
      const stored = (customTitle: unknown) =>
        migrateRecentSessions({ recent: [{ ...entry("a", at), customTitle }] }).recent[0]
          .customTitle;
      expect(stored("  Mine  ")).toBe("Mine");
      expect(stored("")).toBeNull();
      expect(stored("   ")).toBeNull();
      expect(stored(7)).toBeNull();
      expect(stored("x".repeat(AGENT_TITLE_LENGTH + 1))).toBeNull();
      expect(stored("x".repeat(AGENT_TITLE_LENGTH))).toHaveLength(AGENT_TITLE_LENGTH);
      expect(
        migrateRecentSessions({ recent: [entry("old", at)] }).recent[0].customTitle,
      ).toBeNull();
      const { customTitle: _none, ...legacy } = entry("legacy", at);
      expect(migrateRecentSessions({ recent: [legacy] }).recent[0].customTitle).toBeNull();
    });
  });

  it("reopens a recent session with session/load", async () => {
    useAgentSessionsStore.getState().upsert(entry("old", "2026-11-01T00:00:00.000Z"));
    agent.on("session/load", () => ({}));
    expect(reopenAgentSession("old")).toBeNull();
    await vi.waitFor(() => expect(agentSessionOf("old")?.status).toBe("ready"));
    expect(agent.requests("session/load")[0].params).toMatchObject({
      sessionId: "acp-old",
      cwd: "/p",
    });
    expect(agent.requests("session/new")).toHaveLength(0);
    expect(reopenAgentSession("old")).toBe("running");
  });

  it("refuses to reopen what can't be", () => {
    const store = useAgentSessionsStore.getState();
    store.upsert(entry("no-load", "2026-11-01T00:00:00.000Z", { canReopen: false }));
    store.upsert(entry("no-profile", "2026-11-01T00:00:00.000Z", { profileId: "gone" }));
    expect(reopenAgentSession("no-load")).toBe("cannot_reopen");
    expect(reopenAgentSession("no-profile")).toBe("profile_gone");
    expect(reopenAgentSession("missing")).toBe("unknown");
    expect(agent.startAgentRun).not.toHaveBeenCalled();
  });

  it("shows nothing as running once the runner ends the program, as at app exit", async () => {
    const key = await started();
    agent.exit({ code: null, signal: 15, reason: "stopped" });
    expect(agentSessionOf(key)?.status).toBe("ended");
  });

  it("stops every session when the account's vault locks", async () => {
    const key = await started();
    const session = agentSessionOf(key)!;
    await stopAllAgentSessions();
    expect(session.status).toBe("ended");
    expect(useRunningAgentSessionsStore.getState().sessions).toEqual({});
  });

  describe("the agent's settings", () => {
    const MODEL_OPTION = {
      id: "model",
      name: "Model",
      category: "model",
      type: "select",
      currentValue: "sonnet",
      options: [
        { value: "sonnet", name: "Sonnet" },
        { value: "opus", name: "Opus" },
      ],
    };
    const EFFORT_OPTION = {
      id: "effort",
      name: "Effort",
      category: "thought_level",
      type: "select",
      currentValue: "high",
      options: [
        { value: "low", name: "Low" },
        { value: "high", name: "High" },
      ],
    };

    it("remembers a chosen model for the agent program, and nothing else it sets", async () => {
      agent
        .on("session/new", () => ({
          sessionId: "sess_1",
          configOptions: [MODEL_OPTION, EFFORT_OPTION],
        }))
        .on("session/set_config_option", (params) => {
          const { configId, value } = params as { configId: string; value: string };
          return {
            configOptions: [MODEL_OPTION, EFFORT_OPTION].map((option) =>
              option.id === configId ? { ...option, currentValue: value } : option,
            ),
          };
        });
      const key = await started();
      await expect(chooseAgentSessionOption(key, "effort", "low")).resolves.toBe(true);
      expect(useAgentProgramsStore.getState().profiles[0].preferredModel ?? null).toBeNull();
      await expect(chooseAgentSessionOption(key, "model", "opus")).resolves.toBe(true);
      expect(useAgentProgramsStore.getState().profiles[0].preferredModel).toEqual({
        configId: "model",
        value: "opus",
      });
    });

    it("remembers nothing when the agent refuses the model", async () => {
      agent
        .on("session/new", () => ({ sessionId: "sess_1", configOptions: [MODEL_OPTION] }))
        .on("session/set_config_option", (_params, id) => {
          queueMicrotask(() => agent.fail(id, -32603, "No"));
          return undefined;
        });
      const key = await started();
      await expect(chooseAgentSessionOption(key, "model", "opus")).resolves.toBe(false);
      expect(useAgentProgramsStore.getState().profiles[0].preferredModel ?? null).toBeNull();
    });

    it("remembers a model of the older model list", async () => {
      agent
        .on("session/new", () => ({
          sessionId: "sess_1",
          models: {
            currentModelId: "m1",
            availableModels: [
              { modelId: "m1", name: "One" },
              { modelId: "m2", name: "Two" },
            ],
          },
        }))
        .on("session/set_model", () => ({}));
      const key = await started();
      await expect(chooseAgentSessionModel(key, "m2")).resolves.toBe(true);
      expect(useAgentProgramsStore.getState().profiles[0].preferredModel).toEqual({
        configId: null,
        value: "m2",
      });
    });
  });

  describe("work in the background", () => {
    /** A ready session with the command `t1` in its background. */
    async function withCommand(): Promise<string> {
      agent.on("initialize", () => backgroundHello());
      const key = startAgentSession({ ...PROFILE, presetId: "claude-code" }, "/home/a/project");
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
      agent.update("sess_1", taskSpawned("t1"));
      expect(agentSessionOf(key)!.getSnapshot().background).toHaveLength(1);
      return key;
    }

    it("asks before stopping a ready session, and stops at once when nothing runs there", async () => {
      const key = await withCommand();
      expect(requestStopAgentSession(key)).toBe(true);
      expect(useRunningAgentSessionsStore.getState().stopConfirmKey).toBe(key);
      expect(agentSessionOf(key)?.status).toBe("ready");
      useRunningAgentSessionsStore.setState({ stopConfirmKey: null });
      agent.update("sess_1", taskEnded("t1"));
      expect(requestStopAgentSession(key)).toBe(true);
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ended"));
      expect(useRunningAgentSessionsStore.getState().stopConfirmKey).toBeNull();
    });

    it("shows a hidden list again for what runs there after it was empty", async () => {
      const key = await withCommand();
      const hidden = () => useSessionPageStore.getState().pages[key]?.backgroundHidden ?? false;
      keepSessionPage(key, { backgroundHidden: true });
      agent.update("sess_1", taskSpawned("t2"));
      agent.update("sess_1", taskEnded("t1"));
      expect(hidden()).toBe(true);
      agent.update("sess_1", taskEnded("t2"));
      expect(hidden()).toBe(false);
    });

    it("says when a turn the agent started by itself ends, and not when only a command does", async () => {
      const key = await withCommand();
      agent.update("sess_1", taskEnded("t1"));
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(notifications.show).not.toHaveBeenCalled();
      agent.update("sess_1", ownTurnSpawned("turn-1"));
      expect(agentSessionOf(key)?.status).toBe("working");
      agent.update("sess_1", taskEnded("turn-1"));
      expect(agentSessionOf(key)?.status).toBe("ready");
      await vi.waitFor(() => expect(notifications.show).toHaveBeenCalledTimes(1));
      expect(notifications.show.mock.calls[0]).toMatchObject([{ title: "Fake Agent finished" }]);
    });
  });

  describe("notifications", () => {
    it("says when a turn ends while the window isn't focused, with the title only", async () => {
      answersWith(SECRET);
      const key = await started();
      await agentSessionOf(key)!.prompt("Summarise the incident");
      expect(notifications.show).toHaveBeenCalledTimes(1);
      const [shown] = notifications.show.mock.calls[0] as unknown as [Record<string, unknown>];
      expect(shown).toMatchObject({
        title: "Fake Agent finished",
        body: "Summarise the incident",
        extra: { rimAgentSession: { key } },
      });
      expect(JSON.stringify(shown)).not.toContain(SECRET);
      expect(useToastStore.getState().toasts).toEqual([]);
    });

    it("says a turn ended only once its queued messages were sent and answered", async () => {
      const prompts: string[] = [];
      let first: number | null = null;
      agent.on("session/prompt", (params, id) => {
        const blocks = (params as { prompt: { text: string }[] }).prompt;
        prompts.push(blocks[0].text);
        if (first === null) first = id;
        else queueMicrotask(() => agent.respond(id, { stopReason: "end_turn" }));
        return undefined;
      });
      const key = await started();
      const session = agentSessionOf(key)!;
      const turn = session.prompt("First");
      await vi.waitFor(() => expect(first).not.toBeNull());
      session.enqueue("Second");
      agent.respond(first!, { stopReason: "end_turn" });
      await turn;
      await vi.waitFor(() => expect(prompts).toEqual(["First", "Second"]));
      await vi.waitFor(() => expect(session.status).toBe("ready"));
      expect(notifications.show).toHaveBeenCalledTimes(1);
    });

    it("says when the agent starts waiting for the person", async () => {
      agent.on("session/prompt", () => {
        queueMicrotask(() =>
          agent.ask(9, "session/request_permission", {
            sessionId: "sess_1",
            toolCall: { toolCallId: "c1", title: `Run ${SECRET}` },
            options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
          }),
        );
        return undefined;
      });
      const key = await started();
      void agentSessionOf(key)!.prompt("Fix it");
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("waiting"));
      expect(notifications.show).toHaveBeenCalledTimes(1);
      const [shown] = notifications.show.mock.calls[0] as unknown as [Record<string, unknown>];
      expect(shown).toMatchObject({ title: "Fake Agent is waiting for you", body: "Fix it" });
      expect(JSON.stringify(shown)).not.toContain(SECRET);
    });

    it("shows a toast instead while the window is focused, and Open opens the session", async () => {
      focus.current = true;
      answersWith(SECRET);
      const key = await started();
      await agentSessionOf(key)!.prompt("Summarise the incident");
      expect(notifications.show).not.toHaveBeenCalled();
      const toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0]).toMatchObject({
        variant: "info",
        title: "Fake Agent finished",
        description: "Summarise the incident",
        action: { label: "Open" },
      });
      expect(JSON.stringify(toasts)).not.toContain(SECRET);
      toasts[0].action!.onClick();
      expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key });
    });

    it("says waiting in a toast, replacing the session's toast before it", async () => {
      focus.current = true;
      answersWith("done");
      const key = await started();
      await agentSessionOf(key)!.prompt("First");
      agent.on("session/prompt", () => {
        queueMicrotask(() =>
          agent.ask(9, "session/request_permission", {
            sessionId: "sess_1",
            toolCall: { toolCallId: "c1", title: "Run it" },
            options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
          }),
        );
        return undefined;
      });
      void agentSessionOf(key)!.prompt("Second");
      await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("waiting"));
      const toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0]).toMatchObject({
        variant: "warning",
        title: "Fake Agent is waiting for you",
      });
      expect(notifications.show).not.toHaveBeenCalled();
    });

    it("says nothing while the person is on the session's page", async () => {
      focus.current = true;
      answersWith("done");
      const key = await started();
      useShellStore.getState().setMainSurface({ kind: "agent-session", key });
      await agentSessionOf(key)!.prompt("Go");
      expect(useToastStore.getState().toasts).toEqual([]);
      expect(notifications.show).not.toHaveBeenCalled();
      expect(useRunningAgentSessionsStore.getState().unseen).toEqual({});
    });

    it("shows no toast with notifications off", async () => {
      focus.current = true;
      answersWith("done");
      const key = await started();
      useNotificationSettingsStore.setState({ enabled: false });
      await agentSessionOf(key)!.prompt("Go");
      expect(useToastStore.getState().toasts).toEqual([]);
    });

    it("marks a session unseen until its page is shown, which also takes its toast away", async () => {
      focus.current = true;
      answersWith("done");
      const key = await started();
      expect(useRunningAgentSessionsStore.getState().unseen).toEqual({});
      await agentSessionOf(key)!.prompt("Go");
      expect(useRunningAgentSessionsStore.getState().unseen).toEqual({ [key]: true });
      markAgentSessionSeen(key);
      expect(useRunningAgentSessionsStore.getState().unseen).toEqual({});
      expect(useToastStore.getState().toasts[0]?.dismissing).toBe(true);
    });

    it("says nothing with notifications off or the workspace paused", async () => {
      answersWith("done");
      const key = await started();
      useNotificationSettingsStore.setState({ enabled: false });
      await agentSessionOf(key)!.prompt("One");
      useNotificationSettingsStore.setState({ enabled: true });
      useWorkspaceStore.setState({ workspaceId: "ws-1" });
      queryClient.setQueryData(queryKeys.notificationSettings("ws-1"), {
        serverId: "ws-1",
        dnd: null,
        dndPaused: true,
        dndPausedUntil: null,
      });
      await agentSessionOf(key)!.prompt("Two");
      expect(notifications.show).not.toHaveBeenCalled();
    });

    it("knows quiet hours, across midnight too", () => {
      const at = (iso: string) => new Date(iso);
      const night = { start: "22:00", end: "07:00", timezone: "UTC" };
      expect(inQuietHours(night, at("2026-11-10T23:30:00Z"))).toBe(true);
      expect(inQuietHours(night, at("2026-11-10T06:59:00Z"))).toBe(true);
      expect(inQuietHours(night, at("2026-11-10T12:00:00Z"))).toBe(false);
      const day = { start: "09:00:00", end: "17:00:00", timezone: "UTC" };
      expect(inQuietHours(day, at("2026-11-10T10:00:00Z"))).toBe(true);
      expect(inQuietHours(day, at("2026-11-10T18:00:00Z"))).toBe(false);
      expect(inQuietHours(null)).toBe(false);
    });
  });
});
