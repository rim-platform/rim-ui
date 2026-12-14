import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { registerSealedStore, sealedStateStorage } from "../../../core/accountVault/sealedStorage";
import type { GithubTaskState } from "./cloudAgentsIpc";

/** A task's state: GitHub's for a Copilot task, `started` for a Claude Code routine's run. */
export type CloudTaskState = GithubTaskState | "started";

/** A provider RIM hands cloud tasks to. */
export type CloudProvider = "github" | "claude";

/**
 * A task the person handed to a cloud agent: what RIM keeps of it on this computer. Never the
 * text that was sent.
 */
export interface CloudTask {
  /** `${provider}:${taskId}`. */
  key: string;
  provider: CloudProvider;
  /** "GitHub Copilot", or `Claude Code · ${routine name}`. */
  agentLabel: string;
  /** The repository's owner, for a Copilot task. */
  owner: string | null;
  /** The repository, for a Copilot task. */
  repo: string | null;
  /** The routine, for a Claude Code task. */
  routineId: string | null;
  /** GitHub's task id, or the Claude Code session id. */
  taskId: string;
  /** The task's page at the provider, or `null` when there is none. */
  link: string | null;
  /** The first line of the person's instruction. */
  firstLine: string;
  /** The channel the task came from, or `null` for a task started without one. */
  channel: { workspaceId: string; conversationId: string; name: string } | null;
  /** When it was sent, ISO 8601. */
  createdAt: string;
  /** When RIM last saw it change, ISO 8601. */
  updatedAt: string;
  state: CloudTaskState;
  pullRequestOpened: boolean;
  /** The last error the provider reported, or `null`. */
  errorMessage: string | null;
}

/** Where a channel's tasks went last time, offered first the next time. */
export interface ChannelTarget {
  provider: CloudProvider;
  owner?: string;
  repo?: string;
  baseRef?: string | null;
  routineId?: string;
}

/** The most tasks the list keeps. */
export const CLOUD_TASKS_LIMIT = 200;

/** The most channels whose target is remembered. */
export const CHANNEL_TARGETS_LIMIT = 200;

const STATES: ReadonlySet<string> = new Set<CloudTaskState>([
  "queued",
  "in_progress",
  "completed",
  "failed",
  "idle",
  "waiting_for_user",
  "timed_out",
  "cancelled",
  "unknown",
  "started",
]);

const ACTIVE_STATES: ReadonlySet<CloudTaskState> = new Set<CloudTaskState>([
  "queued",
  "in_progress",
  "waiting_for_user",
]);

/** Whether the provider may still be working on the task. */
export function isActiveCloudTask(task: Pick<CloudTask, "state">): boolean {
  return ACTIVE_STATES.has(task.state);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function stringOrNull(value: unknown): string | null {
  return isString(value) ? value : null;
}

function isProvider(value: unknown): value is CloudProvider {
  return value === "github" || value === "claude";
}

/** A stored task in the current shape, or `null` when it lacks what one needs. */
function taskOf(item: unknown): CloudTask | null {
  if (typeof item !== "object" || item === null) return null;
  const raw = item as Partial<Record<keyof CloudTask, unknown>>;
  const { key, provider, agentLabel, taskId, firstLine, createdAt, updatedAt, state } = raw;
  if (![key, agentLabel, taskId, firstLine, createdAt].every(isString)) return null;
  if (!isProvider(provider) || !isString(state) || !STATES.has(state)) return null;
  const channel = raw.channel as Partial<Record<string, unknown>> | null | undefined;
  const channelOk =
    channel && isString(channel.workspaceId) && isString(channel.conversationId)
      ? {
          workspaceId: channel.workspaceId,
          conversationId: channel.conversationId,
          name: isString(channel.name) ? channel.name : "",
        }
      : null;
  return {
    key: key as string,
    provider,
    agentLabel: agentLabel as string,
    owner: stringOrNull(raw.owner),
    repo: stringOrNull(raw.repo),
    routineId: stringOrNull(raw.routineId),
    taskId: taskId as string,
    link: stringOrNull(raw.link),
    firstLine: firstLine as string,
    channel: channelOk,
    createdAt: createdAt as string,
    updatedAt: isString(updatedAt) ? updatedAt : (createdAt as string),
    state: state as CloudTaskState,
    pullRequestOpened: raw.pullRequestOpened === true,
    errorMessage: stringOrNull(raw.errorMessage),
  };
}

/** A stored channel target in the current shape, or `null` when it is not one. */
function targetOf(item: unknown): ChannelTarget | null {
  if (typeof item !== "object" || item === null) return null;
  const raw = item as Partial<Record<keyof ChannelTarget, unknown>>;
  if (!isProvider(raw.provider)) return null;
  if (raw.provider === "github") {
    if (!isString(raw.owner) || !isString(raw.repo)) return null;
    return {
      provider: "github",
      owner: raw.owner,
      repo: raw.repo,
      baseRef: isString(raw.baseRef) ? raw.baseRef : null,
    };
  }
  return isString(raw.routineId) ? { provider: "claude", routineId: raw.routineId } : null;
}

/** The newest first, at most {@link CLOUD_TASKS_LIMIT}. */
function newestFirst(tasks: CloudTask[]): CloudTask[] {
  return [...tasks]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, CLOUD_TASKS_LIMIT);
}

/** The last {@link CHANNEL_TARGETS_LIMIT} entries, the oldest dropped first. */
function latestTargets(targets: Record<string, ChannelTarget>): Record<string, ChannelTarget> {
  const entries = Object.entries(targets);
  return Object.fromEntries(entries.slice(Math.max(0, entries.length - CHANNEL_TARGETS_LIMIT)));
}

interface PersistedCloudTasks {
  tasks: CloudTask[];
  targetByChannel: Record<string, ChannelTarget>;
}

/**
 * Brings stored cloud tasks up to the current shape, leaving out entries that lack what one
 * needs, and keeping the limits.
 *
 * @param persisted - What the storage held, of any version.
 */
export function migrateCloudTasks(persisted: unknown): PersistedCloudTasks {
  const stored = (persisted ?? {}) as { tasks?: unknown; targetByChannel?: unknown };
  const tasks = Array.isArray(stored.tasks)
    ? stored.tasks.map(taskOf).filter((task): task is CloudTask => task !== null)
    : [];
  const targets: Record<string, ChannelTarget> = {};
  if (typeof stored.targetByChannel === "object" && stored.targetByChannel !== null) {
    for (const [conversationId, value] of Object.entries(stored.targetByChannel)) {
      const target = targetOf(value);
      if (target) targets[conversationId] = target;
    }
  }
  return { tasks: newestFirst(tasks), targetByChannel: latestTargets(targets) };
}

interface CloudTasksState extends PersistedCloudTasks {
  /** Adds the task, or replaces the one with its key. */
  upsert: (task: CloudTask) => void;
  /** Drops the task with `key` from the list. */
  remove: (key: string) => void;
  /** Remembers where the channel's tasks went, as its newest entry. */
  rememberTarget: (conversationId: string, target: ChannelTarget) => void;
}

/** The cloud tasks for this account on this device, sealed under the account vault. */
export const useCloudTasksStore = create<CloudTasksState>()(
  persist(
    (set) => ({
      tasks: [],
      targetByChannel: {},
      upsert: (task) =>
        set((state) => ({
          tasks: newestFirst([...state.tasks.filter((item) => item.key !== task.key), task]),
        })),
      remove: (key) => set((state) => ({ tasks: state.tasks.filter((item) => item.key !== key) })),
      rememberTarget: (conversationId, target) =>
        set((state) => {
          const { [conversationId]: _old, ...others } = state.targetByChannel;
          return { targetByChannel: latestTargets({ ...others, [conversationId]: target }) };
        }),
    }),
    {
      name: "rim-cloud-agent-tasks",
      storage: createJSONStorage(() => sealedStateStorage),
      skipHydration: true,
      version: 0,
      partialize: (state) => ({ tasks: state.tasks, targetByChannel: state.targetByChannel }),
      migrate: (persisted) => migrateCloudTasks(persisted) as CloudTasksState,
      merge: (persisted, current) => ({ ...current, ...migrateCloudTasks(persisted) }),
    },
  ),
);
registerSealedStore(useCloudTasksStore);
// Hydrates at once as well, for when this module loads after the vault was unlocked.
void useCloudTasksStore.persist.rehydrate();
