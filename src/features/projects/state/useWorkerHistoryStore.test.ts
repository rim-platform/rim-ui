import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { AgentSession } from "../../agents/acp/agentSession";
import { useRunningAgentSessionsStore } from "../../agents/state/useAgentSessionsStore";
import { useEndedLeads, useEndedWorkers } from "../hooks/useEndedWorkers";
import {
  migratePastWorkers,
  PAST_WORKER_RESULT_LENGTH,
  PAST_WORKER_TASK_LENGTH,
  PAST_WORKERS_LIMIT,
  useWorkerHistoryStore,
  type PastWorker,
} from "./useWorkerHistoryStore";

function worker(id: string, extra: Partial<PastWorker> = {}): PastWorker {
  return {
    id,
    role: "worker",
    leadId: null,
    leadName: null,
    projectId: "relay",
    teamId: "t-front",
    teamName: "Frontend",
    name: `Worker ${id}`,
    program: "Claude Code",
    model: null,
    task: "Fix the build.",
    result: null,
    startedAt: "2026-12-10T10:00:00.000Z",
    endedAt: "2026-12-10T10:30:00.000Z",
    end: "done",
    branch: `rim/frontend-${id}`,
    worktree: `/home/a/relay.rim-workers/frontend-${id}`,
    repos: [],
    bases: [{ repo: "", repository: "/home/a/relay", sha: "a".repeat(40), branch: "main" }],
    cleaned: null,
    folderKept: false,
    ...extra,
  };
}

/** The time `minute` minutes after 10:00 on 2026-12-10, ISO 8601. */
function at(minute: number): string {
  return new Date(Date.UTC(2026, 11, 10, 10, minute)).toISOString();
}

describe("the past workers store", () => {
  afterEach(() => {
    useWorkerHistoryStore.setState({ workers: [] });
    useRunningAgentSessionsStore.setState({ sessions: {} });
  });

  it("keeps the 50 newest per project, dropping the oldest on add", () => {
    const store = useWorkerHistoryStore.getState();
    for (let index = 0; index < PAST_WORKERS_LIMIT; index += 1) {
      store.add(worker(`w${index}`, { startedAt: at(index + 1) }));
    }
    store.add(worker("other", { projectId: "site", startedAt: at(0) }));
    store.add(worker("newest", { startedAt: at(59) }));
    const ids = useWorkerHistoryStore.getState().workers.map((item) => item.id);
    expect(ids).toHaveLength(PAST_WORKERS_LIMIT + 1);
    expect(ids).not.toContain("w0");
    expect(ids).toContain("w1");
    expect(ids).toContain("newest");
    expect(ids).toContain("other");
  });

  it("keeps 50 workers and 50 leads of a project apart", () => {
    const store = useWorkerHistoryStore.getState();
    for (let index = 0; index <= PAST_WORKERS_LIMIT; index += 1) {
      store.add(worker(`w${index}`, { startedAt: at(index) }));
      store.add(worker(`l${index}`, { role: "lead", task: "", startedAt: at(index) }));
    }
    const check = (entries: PastWorker[]) => {
      const ids = (role: PastWorker["role"]) =>
        entries.filter((entry) => entry.role === role).map((entry) => entry.id);
      expect(ids("worker")).toHaveLength(PAST_WORKERS_LIMIT);
      expect(ids("worker")).not.toContain("w0");
      expect(ids("lead")).toHaveLength(PAST_WORKERS_LIMIT);
      expect(ids("lead")).not.toContain("l0");
    };
    const { workers } = useWorkerHistoryStore.getState();
    check(workers);
    check(migratePastWorkers({ workers }).workers);
  });

  it("gives a project's ended workers and its ended leads apart, without running ones", () => {
    useWorkerHistoryStore.setState({
      workers: [
        worker("w1"),
        worker("l1", { role: "lead", end: "stopped" }),
        worker("l2", { role: "lead", end: "app_closed", startedAt: at(5) }),
        worker("l3", { role: "lead", end: "running" }),
        worker("l4", { role: "lead", projectId: "site" }),
      ],
    });
    const ids = (entries: PastWorker[]) => entries.map((entry) => entry.id);
    expect(ids(renderHook(() => useEndedWorkers("relay")).result.current)).toEqual(["w1"]);
    expect(ids(renderHook(() => useEndedLeads("relay")).result.current)).toEqual(["l2", "l1"]);
  });

  it("changes an entry, and forgets one", () => {
    const store = useWorkerHistoryStore.getState();
    store.add(worker("w1"));
    store.add(worker("w2"));
    store.update("w1", { cleaned: "all" });
    store.update("gone", { cleaned: "all" });
    expect(useWorkerHistoryStore.getState().workers.map((item) => item.cleaned)).toEqual([
      "all",
      null,
    ]);
    store.forget("w1");
    expect(useWorkerHistoryStore.getState().workers.map((item) => item.id)).toEqual(["w2"]);
  });

  it("marks a stored running entry as ended when RIM closed, unless its session is in memory", () => {
    useRunningAgentSessionsStore.setState({
      sessions: { live: {} as AgentSession },
    });
    const { workers } = migratePastWorkers({
      workers: [
        worker("stale", { end: "running", endedAt: null }),
        worker("live", { end: "running", endedAt: null }),
        worker("ended", { end: "stopped" }),
      ],
    });
    expect(workers.map((item) => [item.id, item.end])).toEqual([
      ["stale", "app_closed"],
      ["live", "running"],
      ["ended", "stopped"],
    ]);
  });

  it("drops entries that are not well formed, and cuts long texts", () => {
    const { bases: _bases, ...noBases } = worker("no-bases");
    const { workers } = migratePastWorkers({
      workers: [
        worker("good", { task: "t".repeat(PAST_WORKER_TASK_LENGTH + 5), result: "r".repeat(9000) }),
        null,
        "text",
        noBases,
        { ...worker("bad-end"), end: "exploded" },
        { ...worker("bad-role"), role: "boss" },
        { ...worker("bad-cleaned"), cleaned: "half" },
        { ...worker("bad-folder-kept"), folderKept: "yes" },
        { ...worker("bad-base"), bases: [{ repo: "", sha: 1 }] },
        { ...worker("bad-model"), model: 3 },
        { ...worker("bad-repos"), repos: [1] },
        { ...worker("no-id"), id: "" },
      ],
    });
    expect(workers.map((item) => item.id)).toEqual(["good"]);
    expect(workers[0].task).toHaveLength(PAST_WORKER_TASK_LENGTH);
    expect(workers[0].task.endsWith("…")).toBe(true);
    expect(workers[0].result).toHaveLength(PAST_WORKER_RESULT_LENGTH);
    expect(migratePastWorkers(null)).toEqual({ workers: [] });
    expect(migratePastWorkers({ workers: "nope" })).toEqual({ workers: [] });
  });

  it("keeps a stored entry of the right shape as it is", () => {
    const entry = worker("w1", {
      model: "opus",
      result: "Done.",
      cleaned: "folder",
      folderKept: true,
    });
    expect(migratePastWorkers({ workers: [entry] })).toEqual({ workers: [entry] });
  });

  it("reads a stored entry without a role as a worker's, of a lead it doesn't know", () => {
    const { role: _role, leadId: _leadId, leadName: _leadName, ...older } = worker("w1");
    expect(migratePastWorkers({ workers: [older] })).toEqual({ workers: [worker("w1")] });
    const lead = worker("l1", { role: "lead", task: "" });
    expect(migratePastWorkers({ workers: [lead] })).toEqual({ workers: [lead] });
    const known = worker("w2", { leadId: "l1", leadName: "Search" });
    expect(migratePastWorkers({ workers: [known] })).toEqual({ workers: [known] });
  });

  it("reads a stored entry without folderKept as not kept", () => {
    const { folderKept: _folderKept, ...older } = worker("w1", { cleaned: "all" });
    expect(migratePastWorkers({ workers: [older] })).toEqual({
      workers: [worker("w1", { cleaned: "all", folderKept: false })],
    });
  });
});
