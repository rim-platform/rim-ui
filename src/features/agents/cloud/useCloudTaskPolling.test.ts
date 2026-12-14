import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

const ipc = vi.hoisted(() => ({ githubTask: vi.fn() }));
vi.mock("./cloudAgentsIpc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./cloudAgentsIpc")>()),
  githubTask: ipc.githubTask,
}));
const notices = vi.hoisted(() => ({ notifyCloudTask: vi.fn() }));
vi.mock("./cloudTaskNotices", () => notices);
const platform = vi.hoisted(() => ({ current: "desktop" }));
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => platform.current,
}));
const vault = vi.hoisted(() => ({ account: { endpoint: "e", principalId: "p" } as object | null }));
vi.mock("../../../core/accountVault/accountVault", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/accountVault/accountVault")>()),
  useAccountVault: () => ({ account: vault.account }),
}));

import { CloudAgentError, type CloudTaskInfo } from "./cloudAgentsIpc";
import {
  CLOUD_POLL_MS,
  resetCloudTaskPollingForTests,
  resumeCloudTaskPolling,
  useCloudTaskPolling,
} from "./useCloudTaskPolling";
import { useCloudTasksStore, type CloudTask } from "./useCloudTasksStore";

const NOW = new Date("2026-12-09T12:00:00Z");

function task(id: string, extra: Partial<CloudTask> = {}): CloudTask {
  return {
    key: `github:${id}`,
    provider: "github",
    agentLabel: "GitHub Copilot",
    owner: "acme",
    repo: "app",
    routineId: null,
    taskId: id,
    link: null,
    firstLine: `Task ${id}`,
    channel: null,
    createdAt: "2026-12-09T11:00:00Z",
    updatedAt: "2026-12-09T11:00:00Z",
    state: "in_progress",
    pullRequestOpened: false,
    errorMessage: null,
    ...extra,
  };
}

function info(id: string, extra: Partial<CloudTaskInfo> = {}): CloudTaskInfo {
  return {
    id,
    htmlUrl: `https://github.com/acme/app/tasks/${id}`,
    state: "in_progress",
    pullRequestOpened: false,
    errorMessage: null,
    ...extra,
  };
}

/** Runs one polling round and lets its requests settle. */
async function tick() {
  await vi.advanceTimersByTimeAsync(CLOUD_POLL_MS);
}

function stateOf(id: string) {
  return useCloudTasksStore.getState().tasks.find((item) => item.taskId === id);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  platform.current = "desktop";
  vault.account = { endpoint: "e", principalId: "p" };
});

afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  resetCloudTaskPollingForTests();
  useCloudTasksStore.setState({ tasks: [], targetByChannel: {} });
  ipc.githubTask.mockReset();
  notices.notifyCloudTask.mockReset();
});

describe("useCloudTaskPolling", () => {
  it("polls active Copilot tasks only, one at a time", async () => {
    const store = useCloudTasksStore.getState();
    store.upsert(task("1"));
    store.upsert(task("2", { state: "queued" }));
    store.upsert(task("done", { state: "completed" }));
    store.upsert(task("old", { createdAt: "2026-11-20T11:00:00Z" }));
    store.upsert(task("claude", { provider: "claude", owner: null, repo: null, state: "started" }));
    let inFlight = 0;
    let most = 0;
    ipc.githubTask.mockImplementation(async (_owner: string, _repo: string, id: string) => {
      inFlight++;
      most = Math.max(most, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 10));
      inFlight--;
      return info(id);
    });
    const { unmount } = renderHook(() => useCloudTaskPolling());
    expect(ipc.githubTask).not.toHaveBeenCalled();
    await tick();
    await vi.advanceTimersByTimeAsync(50);
    expect(ipc.githubTask.mock.calls.map((call) => call[2]).sort()).toEqual(["1", "2"]);
    expect(most).toBe(1);
    unmount();
  });

  it("raises a notice on each change", async () => {
    const store = useCloudTasksStore.getState();
    store.upsert(task("wait"));
    store.upsert(task("pr"));
    store.upsert(task("done"));
    store.upsert(task("idle"));
    store.upsert(task("fail"));
    store.upsert(task("same"));
    const answers: Record<string, CloudTaskInfo> = {
      wait: info("wait", { state: "waiting_for_user" }),
      pr: info("pr", { pullRequestOpened: true }),
      done: info("done", { state: "completed" }),
      idle: info("idle", { state: "idle" }),
      fail: info("fail", { state: "timed_out", errorMessage: "too slow" }),
      same: info("same"),
    };
    ipc.githubTask.mockImplementation((_o: string, _r: string, id: string) =>
      Promise.resolve(answers[id]),
    );
    renderHook(() => useCloudTaskPolling());
    await tick();
    const kinds = Object.fromEntries(
      notices.notifyCloudTask.mock.calls.map(([notice]) => [notice.task.taskId, notice.kind]),
    );
    expect(kinds).toEqual({
      wait: "waiting",
      pr: "pull_request",
      done: "finished",
      idle: "finished",
      fail: "failed",
    });
    expect(stateOf("fail")).toMatchObject({ state: "timed_out", errorMessage: "too slow" });
    expect(stateOf("pr")?.link).toBe("https://github.com/acme/app/tasks/pr");
    expect(stateOf("same")?.updatedAt).toBe("2026-12-09T11:00:00Z");
    expect(stateOf("wait")?.updatedAt).toBe("2026-12-09T12:00:30.000Z");
  });

  it("stops when GitHub rejects the token, and resumes after connecting again", async () => {
    useCloudTasksStore.getState().upsert(task("1"));
    ipc.githubTask.mockRejectedValue(new CloudAgentError({ kind: "token_rejected" }));
    renderHook(() => useCloudTaskPolling());
    await tick();
    await tick();
    expect(ipc.githubTask).toHaveBeenCalledTimes(1);
    ipc.githubTask.mockResolvedValue(info("1"));
    resumeCloudTaskPolling();
    await tick();
    expect(ipc.githubTask).toHaveBeenCalledTimes(2);
  });

  it("keeps polling after another failure", async () => {
    useCloudTasksStore.getState().upsert(task("1"));
    ipc.githubTask.mockRejectedValueOnce(new CloudAgentError({ kind: "network", message: "x" }));
    ipc.githubTask.mockResolvedValue(info("1"));
    renderHook(() => useCloudTaskPolling());
    await tick();
    await tick();
    expect(ipc.githubTask).toHaveBeenCalledTimes(2);
  });

  it("runs no interval without active tasks, and starts one when a task arrives", async () => {
    ipc.githubTask.mockResolvedValue(info("1"));
    renderHook(() => useCloudTaskPolling());
    expect(vi.getTimerCount()).toBe(0);
    useCloudTasksStore.getState().upsert(task("1"));
    expect(vi.getTimerCount()).toBe(1);
    await tick();
    expect(ipc.githubTask).toHaveBeenCalledTimes(1);
  });

  it("does nothing on the web or while the vault is locked", async () => {
    useCloudTasksStore.getState().upsert(task("1"));
    platform.current = "web";
    const web = renderHook(() => useCloudTaskPolling());
    await tick();
    web.unmount();
    platform.current = "desktop";
    vault.account = null;
    renderHook(() => useCloudTaskPolling());
    await tick();
    expect(ipc.githubTask).not.toHaveBeenCalled();
  });
});
