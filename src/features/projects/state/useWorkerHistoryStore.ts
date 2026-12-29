import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { registerSealedStore, sealedStateStorage } from "../../../core/accountVault/sealedStorage";
import { readWorkerBase, type WorkerBase } from "../../agents/acp/workerFolder";
import { useRunningAgentSessionsStore } from "../../agents/state/useAgentSessionsStore";

/** How a past worker ended, or `"running"` while its session runs. */
export type PastWorkerEnd =
  "running" | "done" | "stopped" | "failed" | "ended_with_lead" | "app_closed";

/** What a past worker's clean-up removed: its folder only, or its folder and branch. */
export type PastWorkerCleaned = "folder" | "all";

/** Whether a past entry was a team's lead or a worker one started. */
export type PastWorkerRole = "worker" | "lead";

/**
 * What this device keeps of an agent team's lead with a folder of its own, or of a worker a lead
 * started: never its transcript, only what a worker was asked, its last result, and where the
 * work is.
 */
export interface PastWorker {
  /** Its session key. */
  id: string;
  role: PastWorkerRole;
  /** The session key of the lead that started a worker, or `null` for a lead or when unknown. */
  leadId: string | null;
  /** The lead's name when it started a worker, or `null` for a lead or when unknown. */
  leadName: string | null;
  projectId: string;
  teamId: string;
  /** The team's name when it started. */
  teamName: string;
  /** Its name as its team's card names it: its title, else the name it started with. */
  name: string;
  /** The agent program's name. */
  program: string;
  /** The model value it started with, or `null` for the program's default. */
  model: string | null;
  /**
   * The lead's task, without what RIM adds to it, at most {@link PAST_WORKER_TASK_LENGTH}; empty
   * for a lead.
   */
  task: string;
  /**
   * A worker's latest result, at most {@link PAST_WORKER_RESULT_LENGTH}, or `null` before it has
   * one and for a lead.
   */
  result: string | null;
  /** When it started, ISO 8601. */
  startedAt: string;
  /** When it ended, ISO 8601, or `null` while running or when unknown. */
  endedAt: string | null;
  end: PastWorkerEnd;
  branch: string;
  /** Its top folder, a full path. */
  worktree: string;
  /** The repositories, by folder name, it had worktrees of; empty for one repository. */
  repos: string[];
  /** Where each repository started. */
  bases: WorkerBase[];
  /** What a clean-up removed, or `null` before one. */
  cleaned: PastWorkerCleaned | null;
  /**
   * Whether the last clean-up left the top folder of a worker of several repositories, holding
   * files the worker wrote or changed; `false` before one.
   */
  folderKept: boolean;
}

/** The most past workers kept for each project, and the most past leads. */
export const PAST_WORKERS_LIMIT = 50;

/** The longest task kept, in characters. */
export const PAST_WORKER_TASK_LENGTH = 4000;

/** The longest result kept, in characters. */
export const PAST_WORKER_RESULT_LENGTH = 8000;

const ENDS: ReadonlySet<string> = new Set<PastWorkerEnd>([
  "running",
  "done",
  "stopped",
  "failed",
  "ended_with_lead",
  "app_closed",
]);

function isString(value: unknown): value is string {
  return typeof value === "string";
}

/** `value` when it is a string or `null`, else `undefined`. */
function stringOrNull(value: unknown): string | null | undefined {
  return value === null || isString(value) ? value : undefined;
}

/** `text` cut to `length` characters, ending with "…" when cut. */
export function cutText(text: string, length: number): string {
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

/** A stored past worker, or `null` when it is not well formed. */
function storedWorker(value: unknown): PastWorker | null {
  if (typeof value !== "object" || value === null) return null;
  const item = value as Partial<Record<keyof PastWorker, unknown>>;
  const { id, projectId, teamId, teamName, name, program, task, startedAt, branch, worktree } =
    item;
  if (
    ![id, projectId, teamId, teamName, name, program, task, startedAt, branch, worktree].every(
      isString,
    ) ||
    id === "" ||
    projectId === ""
  ) {
    return null;
  }
  const role = item.role ?? "worker";
  if (role !== "worker" && role !== "lead") return null;
  const model = stringOrNull(item.model);
  const result = stringOrNull(item.result);
  const endedAt = stringOrNull(item.endedAt);
  if (model === undefined || result === undefined || endedAt === undefined) return null;
  if (!isString(item.end) || !ENDS.has(item.end)) return null;
  if (!Array.isArray(item.repos) || !item.repos.every(isString)) return null;
  if (!Array.isArray(item.bases)) return null;
  const bases = item.bases.map(readWorkerBase);
  if (bases.some((base) => base === null)) return null;
  const cleaned = item.cleaned ?? null;
  if (cleaned !== null && cleaned !== "folder" && cleaned !== "all") return null;
  const folderKept = item.folderKept ?? false;
  if (typeof folderKept !== "boolean") return null;
  return {
    id: id as string,
    role,
    leadId: isString(item.leadId) ? item.leadId : null,
    leadName: isString(item.leadName) ? item.leadName : null,
    projectId: projectId as string,
    teamId: teamId as string,
    teamName: teamName as string,
    name: name as string,
    program: program as string,
    model,
    task: cutText(task as string, PAST_WORKER_TASK_LENGTH),
    result: result === null ? null : cutText(result, PAST_WORKER_RESULT_LENGTH),
    startedAt: startedAt as string,
    endedAt,
    end: item.end as PastWorkerEnd,
    branch: branch as string,
    worktree: worktree as string,
    repos: [...(item.repos as string[])],
    bases: bases as WorkerBase[],
    cleaned,
    folderKept,
  };
}

/**
 * `entries` in their order, without the oldest workers and the oldest leads of each project past
 * {@link PAST_WORKERS_LIMIT} of each.
 */
function capped(entries: PastWorker[]): PastWorker[] {
  const counts = new Map<string, number>();
  const kept = new Set(
    [...entries]
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .filter((entry) => {
        const group = `${entry.role} ${entry.projectId}`;
        const count = (counts.get(group) ?? 0) + 1;
        counts.set(group, count);
        return count <= PAST_WORKERS_LIMIT;
      }),
  );
  return entries.filter((entry) => kept.has(entry));
}

/**
 * Brings stored past workers and leads up to the current shape: leaves out entries that are not well
 * formed, reads one without a role as a worker's, keeps at most {@link PAST_WORKERS_LIMIT} workers
 * and as many leads per project, and marks an entry still running whose session is not in memory as
 * ended when the app closed.
 *
 * @param persisted - What the storage held, of any version.
 * @returns The state with every entry in the current shape.
 */
export function migratePastWorkers(persisted: unknown): { workers: PastWorker[] } {
  const stored = (persisted as { workers?: unknown } | null | undefined)?.workers;
  if (!Array.isArray(stored)) return { workers: [] };
  const live = useRunningAgentSessionsStore.getState().sessions;
  const workers = stored.flatMap((item) => {
    const worker = storedWorker(item);
    if (worker === null) return [];
    return [
      worker.end === "running" && live[worker.id] === undefined
        ? { ...worker, end: "app_closed" as const }
        : worker,
    ];
  });
  return { workers: capped(workers) };
}

interface WorkerHistoryState {
  /** The past workers and leads, in the order they were added. */
  workers: PastWorker[];
  /** Adds an entry, replacing one with its id, and drops each project's oldest past the limits. */
  add: (entry: PastWorker) => void;
  /** Changes the entry with `id`; nothing when there is none. */
  update: (id: string, patch: Partial<Omit<PastWorker, "id">>) => void;
  /** Drops the entry with `id`. */
  forget: (id: string) => void;
}

/** The past workers and leads of this account's agent teams on this device, sealed under the vault. */
export const useWorkerHistoryStore = create<WorkerHistoryState>()(
  persist(
    (set) => ({
      workers: [],
      add: (entry) =>
        set((state) => ({
          workers: capped([...state.workers.filter((item) => item.id !== entry.id), entry]),
        })),
      update: (id, patch) =>
        set((state) =>
          state.workers.some((item) => item.id === id)
            ? {
                workers: state.workers.map((item) =>
                  item.id === id ? { ...item, ...patch, id } : item,
                ),
              }
            : state,
        ),
      forget: (id) => set((state) => ({ workers: state.workers.filter((item) => item.id !== id) })),
    }),
    {
      name: "rim-worker-history",
      storage: createJSONStorage(() => sealedStateStorage),
      skipHydration: true,
      version: 0,
      partialize: (state) => ({ workers: state.workers }),
      migrate: (persisted) => migratePastWorkers(persisted) as WorkerHistoryState,
      merge: (persisted, current) => ({ ...current, ...migratePastWorkers(persisted) }),
    },
  ),
);
registerSealedStore(useWorkerHistoryStore);
// Hydrates at once as well, for when this module loads after the vault was unlocked.
void useWorkerHistoryStore.persist.rehydrate();
