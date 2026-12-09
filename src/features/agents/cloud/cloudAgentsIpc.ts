/**
 * The desktop app's calls for cloud agents: GitHub Copilot's cloud agent and Claude Code
 * routines. Tokens stay in the desktop vault; none of these returns one.
 */

import { invoke, isTauri } from "@tauri-apps/api/core";

/** Why cloud agents can't be used here. */
export const CLOUD_DESKTOP_ONLY = "Cloud agents need the desktop app.";

/** The longest text a cloud agent is sent, in characters. */
export const CLOUD_TEXT_LIMIT = 65_536;

/** The GitHub account a stored token belongs to. */
export interface GithubAccount {
  login: string;
}

/** A task for Copilot's cloud agent. */
export interface GithubTaskRequest {
  owner: string;
  repo: string;
  prompt: string;
  /** The branch to start from, or `null` for the repository's default branch. */
  baseRef: string | null;
  createPullRequest: boolean;
}

/** A Copilot task's state as GitHub reports it, or `unknown` for a value RIM doesn't know. */
export type GithubTaskState =
  | "queued"
  | "in_progress"
  | "completed"
  | "failed"
  | "idle"
  | "waiting_for_user"
  | "timed_out"
  | "cancelled"
  | "unknown";

/** What RIM keeps of a Copilot task. */
export interface CloudTaskInfo {
  id: string;
  /** The task's page on github.com, or `null` when GitHub gave none. */
  htmlUrl: string | null;
  state: GithubTaskState;
  /** Whether the task has opened a pull request. */
  pullRequestOpened: boolean;
  /** The last error GitHub reported for the task, or `null`. */
  errorMessage: string | null;
}

/** A Claude Code routine RIM can start, without its URL or token. */
export interface ClaudeRoutine {
  /** The routine's trigger id, `trig_…`. */
  id: string;
  name: string;
  /** The repositories the person noted for it, as they typed them. */
  repos: string;
}

/** A routine to add, or to change when `id` names a saved one. */
export interface ClaudeRoutineInput {
  id: string | null;
  name: string;
  repos: string;
  /** The trigger URL; `null` keeps the saved one. Required when adding. */
  url: string | null;
  /** The trigger token; `null` keeps the saved one. Required when adding. */
  token: string | null;
}

/** The Claude Code session a routine started. */
export interface ClaudeSession {
  sessionId: string;
  sessionUrl: string;
}

/** Why a cloud agent call failed. */
export type CloudAgentFailure =
  | { kind: "not_configured" }
  | { kind: "token_rejected" }
  | { kind: "forbidden"; message: string }
  | { kind: "not_found" }
  | { kind: "invalid"; message: string }
  | { kind: "rate_limited"; retryAfterSecs: number | null }
  | { kind: "network"; message: string }
  | { kind: "provider"; status: number; message: string }
  | { kind: "too_long"; limit: number }
  | { kind: "bad_input"; message: string }
  | { kind: "vault"; message: string };

/** A failed cloud agent call, with the reason the desktop app gave. */
export class CloudAgentError extends Error {
  readonly failure: CloudAgentFailure;

  constructor(failure: CloudAgentFailure) {
    super(failure.kind);
    this.name = "CloudAgentError";
    this.failure = failure;
  }
}

/** Calls a desktop command, turning its error into a {@link CloudAgentError}. */
async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri()) throw new CloudAgentError({ kind: "network", message: CLOUD_DESKTOP_ONLY });
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      typeof (error as { kind?: unknown }).kind === "string"
    ) {
      throw new CloudAgentError(error as CloudAgentFailure);
    }
    throw new CloudAgentError({ kind: "network", message: String(error) });
  }
}

/** @returns The connected GitHub account, or `null` when no token is stored. */
export function githubAccount(): Promise<GithubAccount | null> {
  return call("cloud_agent_github_status");
}

/** Checks a token with GitHub and stores it. */
export function connectGithub(token: string): Promise<GithubAccount> {
  return call("cloud_agent_github_connect", { token });
}

/** Checks the stored token with GitHub again. */
export function checkGithub(): Promise<GithubAccount> {
  return call("cloud_agent_github_check");
}

/** Forgets the stored GitHub token. */
export function disconnectGithub(): Promise<void> {
  return call("cloud_agent_github_disconnect");
}

/** Starts a task for Copilot's cloud agent. */
export function startGithubTask(request: GithubTaskRequest): Promise<CloudTaskInfo> {
  return call("cloud_agent_github_start", { request });
}

/** Reads a Copilot task's state. */
export function githubTask(owner: string, repo: string, taskId: string): Promise<CloudTaskInfo> {
  return call("cloud_agent_github_task", { owner, repo, taskId });
}

/** @returns The saved Claude Code routines. */
export function claudeRoutines(): Promise<ClaudeRoutine[]> {
  return call("cloud_agent_claude_routines");
}

/** Adds a routine, or changes a saved one. */
export function saveClaudeRoutine(routine: ClaudeRoutineInput): Promise<ClaudeRoutine> {
  return call("cloud_agent_claude_save_routine", { routine });
}

/** Forgets a routine. */
export function removeClaudeRoutine(id: string): Promise<void> {
  return call("cloud_agent_claude_remove_routine", { id });
}

/** Starts a routine with the text as this run's context. */
export function fireClaudeRoutine(id: string, text: string): Promise<ClaudeSession> {
  return call("cloud_agent_claude_fire", { id, text });
}
