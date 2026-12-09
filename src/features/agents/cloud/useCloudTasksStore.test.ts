import { afterEach, describe, expect, it } from "vitest";

import {
  CHANNEL_TARGETS_LIMIT,
  CLOUD_TASKS_LIMIT,
  isActiveCloudTask,
  migrateCloudTasks,
  useCloudTasksStore,
  type CloudTask,
} from "./useCloudTasksStore";

function task(id: string, at: string, extra: Partial<CloudTask> = {}): CloudTask {
  return {
    key: `github:${id}`,
    provider: "github",
    agentLabel: "GitHub Copilot",
    owner: "acme",
    repo: "app",
    routineId: null,
    taskId: id,
    link: `https://github.com/acme/app/tasks/${id}`,
    firstLine: "Fix the login",
    channel: { workspaceId: "ws-1", conversationId: "c-1", name: "backend" },
    createdAt: at,
    updatedAt: at,
    state: "queued",
    pullRequestOpened: false,
    errorMessage: null,
    ...extra,
  };
}

afterEach(() => {
  useCloudTasksStore.setState({ tasks: [], targetByChannel: {} });
});

describe("migrateCloudTasks", () => {
  it("keeps good entries and drops bad ones", () => {
    const good = task("1", "2026-12-09T10:00:00Z");
    const migrated = migrateCloudTasks({
      tasks: [
        good,
        { ...good, key: 5 },
        { ...good, key: "github:2", provider: "gitlab" },
        { ...good, key: "github:3", state: "exploded" },
        null,
        "text",
        { ...good, key: "github:4", owner: 7, channel: "nope", pullRequestOpened: "yes" },
      ],
      targetByChannel: {
        "c-1": { provider: "github", owner: "acme", repo: "app", baseRef: "dev" },
        "c-2": { provider: "github", owner: "acme" },
        "c-3": { provider: "claude", routineId: "trig_1" },
        "c-4": { provider: "claude" },
        "c-5": "github",
      },
    });
    expect(migrated.tasks.map((item) => item.key)).toEqual(["github:1", "github:4"]);
    expect(migrated.tasks[1]).toMatchObject({
      owner: null,
      channel: null,
      pullRequestOpened: false,
    });
    expect(migrated.targetByChannel).toEqual({
      "c-1": { provider: "github", owner: "acme", repo: "app", baseRef: "dev" },
      "c-3": { provider: "claude", routineId: "trig_1" },
    });
    expect(migrateCloudTasks(undefined)).toEqual({ tasks: [], targetByChannel: {} });
  });

  it("keeps the limits", () => {
    const tasks = Array.from({ length: CLOUD_TASKS_LIMIT + 5 }, (_, i) =>
      task(String(i), new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()),
    );
    const migrated = migrateCloudTasks({ tasks });
    expect(migrated.tasks).toHaveLength(CLOUD_TASKS_LIMIT);
    expect(migrated.tasks[0].taskId).toBe(String(CLOUD_TASKS_LIMIT + 4));
  });
});

describe("useCloudTasksStore", () => {
  it("upserts by key, newest first", () => {
    const store = useCloudTasksStore.getState();
    store.upsert(task("1", "2026-12-09T10:00:00Z"));
    store.upsert(task("2", "2026-12-09T11:00:00Z"));
    store.upsert(task("1", "2026-12-09T10:00:00Z", { state: "completed" }));
    const { tasks } = useCloudTasksStore.getState();
    expect(tasks.map((item) => item.key)).toEqual(["github:2", "github:1"]);
    expect(tasks[1].state).toBe("completed");
  });

  it("keeps at most the limit of tasks", () => {
    for (let i = 0; i < CLOUD_TASKS_LIMIT + 3; i++) {
      useCloudTasksStore
        .getState()
        .upsert(task(String(i), new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()));
    }
    const { tasks } = useCloudTasksStore.getState();
    expect(tasks).toHaveLength(CLOUD_TASKS_LIMIT);
    expect(tasks.some((item) => item.taskId === "0")).toBe(false);
  });

  it("removes a task", () => {
    useCloudTasksStore.getState().upsert(task("1", "2026-12-09T10:00:00Z"));
    useCloudTasksStore.getState().remove("github:1");
    expect(useCloudTasksStore.getState().tasks).toEqual([]);
  });

  it("remembers a target per channel, dropping the oldest past the limit", () => {
    const { rememberTarget } = useCloudTasksStore.getState();
    for (let i = 0; i < CHANNEL_TARGETS_LIMIT + 2; i++) {
      rememberTarget(`c-${i}`, { provider: "claude", routineId: `trig_${i}` });
    }
    rememberTarget("c-2", { provider: "github", owner: "acme", repo: "app", baseRef: null });
    const targets = useCloudTasksStore.getState().targetByChannel;
    expect(Object.keys(targets)).toHaveLength(CHANNEL_TARGETS_LIMIT);
    expect(targets["c-0"]).toBeUndefined();
    expect(targets["c-1"]).toBeUndefined();
    expect(targets["c-2"]).toEqual({
      provider: "github",
      owner: "acme",
      repo: "app",
      baseRef: null,
    });
    expect(Object.keys(targets).at(-1)).toBe("c-2");
  });
});

describe("isActiveCloudTask", () => {
  it("is true while the provider may still work on it", () => {
    for (const state of ["queued", "in_progress", "waiting_for_user"] as const) {
      expect(isActiveCloudTask({ state }), state).toBe(true);
    }
    for (const state of [
      "completed",
      "failed",
      "idle",
      "timed_out",
      "cancelled",
      "unknown",
      "started",
    ] as const) {
      expect(isActiveCloudTask({ state }), state).toBe(false);
    }
  });
});
