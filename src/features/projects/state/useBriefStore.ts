import { create } from "zustand";

import { onVaultLock } from "../../../core/accountVault/accountVault";

/**
 * Where a running brief is: its session starting, RIM reading the project's channels, the agent
 * answering, or the brief that did not finish.
 */
export type BriefRunState = "starting" | "reading" | "answering" | "failed";

/** A brief being made for a project, or the one that just failed. */
export interface RunningBrief {
  /** RIM's own id for this run, so a later run is not changed by an earlier one. */
  run: string;
  projectId: string;
  /** The session it is asked in. */
  sessionKey: string;
  /** The agent program's name as shown. */
  agentName: string;
  state: BriefRunState;
  /** Why it failed, as a sentence that holds no message text, or `null`. */
  error: string | null;
}

interface BriefStoreState {
  /** The running or failed brief of each project, by project id; never stored. */
  briefs: Record<string, RunningBrief>;
  /** The project whose "turn reading on" question is open, or `null`. */
  readsOffFor: string | null;
}

/** The briefs being made while the app runs. */
export const useBriefStore = create<BriefStoreState>(() => ({ briefs: {}, readsOffFor: null }));

/** Whether a brief runs for the project now: starting, reading or answering. */
export function briefRunning(projectId: string): boolean {
  const brief = useBriefStore.getState().briefs[projectId];
  return brief !== undefined && brief.state !== "failed";
}

/** Puts `brief` in as its project's, replacing the one there. */
export function setRunningBrief(brief: RunningBrief): void {
  useBriefStore.setState((state) => ({ briefs: { ...state.briefs, [brief.projectId]: brief } }));
}

/**
 * Changes the brief of run `run`, when it is still its project's.
 *
 * @returns Whether it was.
 */
export function updateRunningBrief(
  projectId: string,
  run: string,
  change: Partial<Pick<RunningBrief, "state" | "error" | "agentName">>,
): boolean {
  const current = useBriefStore.getState().briefs[projectId];
  if (current?.run !== run) return false;
  setRunningBrief({ ...current, ...change });
  return true;
}

/** Forgets the project's running or failed brief; with `run`, only when it is that run. */
export function clearRunningBrief(projectId: string, run?: string): void {
  useBriefStore.setState((state) => {
    const current = state.briefs[projectId];
    if (!current || (run !== undefined && current.run !== run)) return state;
    const { [projectId]: _gone, ...briefs } = state.briefs;
    return { briefs };
  });
}

// The briefs belong to the account signed in, as its sessions do.
onVaultLock(() => {
  useBriefStore.setState({ briefs: {}, readsOffFor: null });
});
