/**
 * A project's agent teams: in each named team, the leads the person starts, and the workers each
 * lead starts, reads, prompts, waits for and stops. Every function that a lead calls takes the
 * lead's connected agent and returns plain data or the sentence that says why it refused.
 */

import { logger } from "../../../core/logger";
import type { ContentBlock, ToolCall } from "../../agents/acp/acpClient";
import {
  sessionModelName,
  type AgentSession,
  type AgentSessionStatus,
} from "../../agents/acp/agentSession";
import { makeWorkerFolder, workerSlug, type WorkerFolder } from "../../agents/acp/workerFolder";
import { addedByRim } from "../../agents/runtime/addedByRim";
import { onLeadHeld } from "../../agents/state/leadSessions";
import {
  useAgentProgramsStore,
  type AgentProgramProfile,
  type PreferredModel,
} from "../../agents/state/useAgentProgramsStore";
import {
  AGENT_TITLE_LENGTH,
  agentSessionOf,
  isLiveStatus,
  liveSessionTitle,
  onWorkersEnding,
  onWorkersForgotten,
  projectOfSession,
  setLeadInstructions,
  shortenTitle,
  shownTitle,
  startAgentSession,
  stopAgentSession,
  teamOfSession,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
  type LeadFolder,
  type SessionTeam,
} from "../../agents/state/useAgentSessionsStore";
import type { ConnectedAgent } from "../../agents/state/useConnectedAgentsStore";
import type { AgentTeam, ProjectTeams } from "../state/projectTeam";
import { useProjectsStore, type Project } from "../state/useProjectsStore";
import {
  cutText,
  PAST_WORKER_TASK_LENGTH,
  useWorkerHistoryStore,
  type PastWorker,
} from "../state/useWorkerHistoryStore";
import { revokeTeamIdentities } from "./projectIdentity";

/** What a team function gives back: its value, or the sentence that says why it refused. */
export type TeamResult<T> = { ok: true; value: T } | { ok: false; message: string };

/** A worker's status as a lead is told it. */
export type WorkerStatus =
  "starting" | "working" | "ready" | "waiting_for_person" | "ended" | "failed" | "not_running";

/** What a lead is told about a worker. */
export interface WorkerInfo {
  /** The worker's session key. */
  id: string;
  /** The agent's title for its session, shortened, else the name it was started with. */
  name: string;
  /** The agent program's name. */
  program: string;
  /** The agent program's profile id. */
  programId: string;
  /** The model value it was started with, or `null` for the program's default or when unknown. */
  model: string | null;
  status: WorkerStatus;
  /** How many commands, or other work of its own, run in its background now. */
  backgroundCommands: number;
  /** The worker's folder, a full path. */
  folder: string;
  branch: string;
  /** The repositories, by folder name, it has worktrees of; empty when the project is one. */
  repos: string[];
  /**
   * When it started, or its session last started or ended a turn, waited or ended, ISO 8601, or
   * `null` when unknown.
   */
  lastActivityAt: string | null;
  /**
   * The worker's latest result, when {@link waitForWorkers} answers it done: the last message of
   * its last turn, cut to {@link WORKER_RESULT_LENGTH} characters, or `null` when it has none.
   */
  result?: string | null;
}

/** A program a lead may start workers of, as the allowance permits. */
export interface WorkerProgram {
  id: string;
  name: string;
  /** The model values the allowance permits, or `"any"`. */
  models: string[] | "any";
  /** The models the program offered in its latest session. */
  knownModels: { value: string; name: string }[];
}

/** What a lead may start: the programs, and how many of its workers run against the limit. */
export interface WorkerPrograms {
  programs: WorkerProgram[];
  running: number;
  maxWorkers: number;
}

/** One entry of a worker's transcript, as a lead reads it. */
export interface WorkerItem {
  /** Its index in the transcript. */
  at: number;
  kind: string;
  text: string;
}

/** A part of a worker's transcript, as a lead reads it. */
export interface WorkerReading {
  items: WorkerItem[];
  /** The index to read from next. */
  next: number;
  /** Whether entries remain after `next`. */
  more: boolean;
  status: WorkerStatus;
  /** How many commands, or other work of its own, run in its background now. */
  backgroundCommands: number;
}

/** A worker start outside the team's allowance, for the person to confirm. */
export interface WorkerStartConfirmation {
  projectId: string;
  /** The name of the lead's team. */
  teamName: string;
  /** The name of the lead's identity. */
  leadName: string;
  /** The lead as its workers and the project's page name it. */
  leadTitle: string;
  /** How many workers of the lead run or are starting, without this one. */
  running: number;
  /** How many workers the lead may run at once without asking. */
  maxWorkers: number;
  programName: string;
  /** The model value, or `null` for the program's default. */
  model: string | null;
  task: string;
  name: string;
  /** The git branch the worker would work on. */
  branch: string;
  /** The repositories the lead named, or `null` when it named none. */
  repos: string[] | null;
  /** The lead's branch, which the worker starts from, or `null` for a lead without one. */
  from: string | null;
}

/**
 * The person's answer to a worker start outside the allowance; `"busy"` when another
 * confirmation was open, so the person was not asked.
 */
export type WorkerStartDecision = "approved" | "refused" | "expired" | "discarded" | "busy";

/** What the team functions reach outside themselves; tests replace these. */
export interface TeamDeps {
  makeWorkerFolder: typeof makeWorkerFolder;
  startAgentSession: typeof startAgentSession;
  stopAgentSession: typeof stopAgentSession;
  /** Runs `run` after `ms` milliseconds; returns what {@link TeamDeps.clearTimer} takes. */
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
  /** The time now, in milliseconds since the epoch. */
  now: () => number;
  /** Asks the person about a start outside the allowance; `signal` aborts when it is cancelled. */
  confirm: (request: WorkerStartConfirmation, signal: AbortSignal) => Promise<WorkerStartDecision>;
}

/** The dependencies, with `deps` in place of the defaults it names. */
function withDefaults(deps: Partial<TeamDeps>): TeamDeps {
  return {
    makeWorkerFolder,
    startAgentSession,
    stopAgentSession,
    setTimer: (run, ms) => setTimeout(run, ms),
    clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
    now: () => Date.now(),
    confirm: () => Promise.resolve("refused"),
    ...deps,
  };
}

/**
 * The longest {@link startWorker} takes in all, in milliseconds, so that its answer reaches the
 * lead before the bridge gives up on the call. A worker still starting by then gets its task
 * once it is ready.
 */
export const WORKER_START_BUDGET_MS = 100_000;

/** The longest a worker's name may be, in characters. */
export const WORKER_NAME_LENGTH = 80;

/** The longest task or message a lead may send a worker, in characters. */
export const WORKER_TEXT_LENGTH = 20_000;

/** The most text one reading of a worker gives, in characters, past its first entry. */
export const WORKER_READ_BUDGET = 32_000;

/** The most text of a worker's latest result a lead is given, in characters. */
export const WORKER_RESULT_LENGTH = 8000;

/** What RIM asks every worker to end its turn with, so its lead reads a short result. */
export const WORKER_REPORT_LINE =
  "When you finish, end your last message with a short report: what you changed, which files, the tests you ran and their result, and what is still open.";

/** How much of a worker's transcript a lead reads: its latest result, or every entry. */
export type WorkerDetail = "result" | "all";

/** The default, least and most seconds {@link waitForWorkers} waits. */
const WAIT_SECONDS = { default: 45, least: 1, most: 50 };

const PROJECT_GONE = "The project is gone.";
const TEAMS_OFF = "Agent teams are off in this project.";
const NO_FOLDER = "The project has no folder.";
const TEAM_GONE = "This team is gone.";
const PROGRAM_GONE = "That agent program was removed from Settings > Agents.";
const ONLY_LEAD = "Only a team's lead can start workers.";
const UNKNOWN_PROGRAM =
  "There is no agent program with that id. List them with rim_list_worker_programs.";
const NAME_AND_TASK = "Give the worker a name and a task.";
const UNKNOWN_MODEL = "That program doesn't offer that model.";
const OUTSIDE_ALLOWANCE =
  "That start is outside your team's allowance. Ask the person to allow it in the team's settings.";
const NO_ANSWER = "The person didn't answer in time.";
const SAID_NO = "The person said no.";
const PERSON_BUSY = "The person is answering another request. Try again in a moment.";
const DID_NOT_START = "The worker's program didn't start.";
/** The team's name in the entry of a lead whose team was removed. */
const REMOVED_TEAM = "Removed team";
const NOT_YOURS = "That worker isn't one of yours.";
const NOT_RUNNING = "That worker isn't running.";
const BUSY = "The worker is busy. Wait for it with rim_wait_for_workers, then send.";
const EMPTY_MESSAGE = "Give the worker a message.";
const START_CANCELLED =
  "The start was cancelled: the team stopped, its lead ended or its settings changed. No worker started.";
/** What a cancelled lead start says when it left nothing. */
export const LEAD_START_CANCELLED = "This start was cancelled.";
/** What a lead start that ended early says of the folder it left. */
export const LEAD_FOLDER_LISTED = "Its folder is listed on the project's page.";
const WORKERS_ENDED =
  "Those workers ended with their lead and are gone. Their folders and branches stay.";

/** Statuses in which a worker counts against the number that may run at once. */
const RUNNING_STATUSES: ReadonlySet<WorkerStatus> = new Set([
  "starting",
  "working",
  "ready",
  "waiting_for_person",
]);

/** Statuses in which a worker is busy with its start or a turn. */
const BUSY_STATUSES: ReadonlySet<WorkerStatus> = new Set(["starting", "working"]);

/** Statuses in which a worker is done with its turn, for good or until its next prompt. */
const DONE_STATUSES: ReadonlySet<WorkerStatus> = new Set(["ready", "ended", "failed"]);

/** What RIM remembers of a worker it started, for as long as the worker's session is in memory. */
interface WorkerMemo {
  /** The name it was started with. */
  name: string;
  /** The model value it was started with, or `null` for the program's default. */
  model: string | null;
  /** When it started, or its session's status last changed, ISO 8601. */
  lastActivityAt: string;
  /** Whether it finished a turn, waits for the person, ended or failed and its lead wasn't told. */
  news: boolean;
}

/** The workers started in this run of the app, by session key. */
const workerMemos = new Map<string, WorkerMemo>();

/** A worker start that has passed its first checks and has not started a session yet. */
interface PendingStart {
  projectId: string;
  teamId: string;
  /** The session key of the lead that starts the worker. */
  leadKey: string;
  /** Aborted when the start is cancelled. */
  controller: AbortController;
}

/** The worker starts pending in this run of the app. */
const pendingStarts = new Set<PendingStart>();

/** How many worker starts of the lead with session key `leadKey` are pending. */
function pendingCount(leadKey: string): number {
  let count = 0;
  for (const pending of pendingStarts) if (pending.leadKey === leadKey) count += 1;
  return count;
}

/**
 * Cancels the pending worker starts of a project's team: each refuses at its next step, and a
 * confirmation it has open closes.
 *
 * @param teamId - The team whose starts to cancel; every team's when it is left out.
 */
export function cancelPendingStarts(projectId: string, teamId?: string): void {
  for (const pending of pendingStarts) {
    if (pending.projectId === projectId && (teamId === undefined || pending.teamId === teamId)) {
      pending.controller.abort();
    }
  }
}

/** A lead start whose folder is being made, so that no session runs yet. */
interface PendingLeadStart {
  projectId: string;
  teamId: string;
  /** Aborted when the start is cancelled. */
  controller: AbortController;
}

/** The lead starts pending in this run of the app. */
const pendingLeadStarts = new Set<PendingLeadStart>();

/** Told each time a pending lead start is added, cancelled or over. */
const leadStartListeners = new Set<() => void>();

/** How often {@link pendingLeadStarts} or a start in it changed. */
let leadStartChanges = 0;

/** Tells every listener that the pending lead starts changed. */
function leadStartsChanged(): void {
  leadStartChanges += 1;
  for (const listener of [...leadStartListeners]) listener();
}

/**
 * Tells `listener` each time a pending lead start is added, cancelled or over.
 *
 * @returns A function that stops telling it.
 */
export function onLeadStartsChange(listener: () => void): () => void {
  leadStartListeners.add(listener);
  return () => {
    leadStartListeners.delete(listener);
  };
}

/** A number that changes with the pending lead starts. */
export function leadStartsVersion(): number {
  return leadStartChanges;
}

/** How many lead starts of the project's team are pending and not cancelled. */
function startingLeads(projectId: string, teamId: string): number {
  return [...pendingLeadStarts].filter(
    (pending) =>
      pending.projectId === projectId &&
      pending.teamId === teamId &&
      !pending.controller.signal.aborted,
  ).length;
}

/**
 * Cancels the pending lead starts of a project's team: none of them opens a session.
 *
 * @param teamId - The team whose starts to cancel; every team's when it is left out.
 */
function cancelPendingLeadStarts(projectId: string, teamId?: string): void {
  for (const pending of [...pendingLeadStarts]) {
    if (pending.projectId === projectId && (teamId === undefined || pending.teamId === teamId)) {
      pending.controller.abort();
    }
  }
}

/** The workers being stopped because their lead ended, until the sessions store forgets them. */
const endingWithLead = new Set<string>();

/** Whether {@link workerMemos} drops the memos of forgotten workers yet. */
let forgettingMemos = false;

/**
 * Remembers a worker RIM started. The first time, it also starts noting the workers that end with
 * their lead and dropping the memos of the workers the sessions store forgets; not at module load,
 * since the two modules import each other.
 */
function rememberWorker(key: string, memo: WorkerMemo): void {
  if (!forgettingMemos) {
    forgettingMemos = true;
    onWorkersEnding((keys) => {
      for (const ending of keys) endingWithLead.add(ending);
    });
    onWorkersForgotten((keys) => {
      for (const forgotten of keys) {
        workerMemos.delete(forgotten);
        endingWithLead.delete(forgotten);
      }
    });
  }
  workerMemos.set(key, memo);
}

/** Notes that the lead of the worker with `key` knows how the worker stands. */
function leadTold(key: string): void {
  const memo = workerMemos.get(key);
  if (memo?.news) workerMemos.set(key, { ...memo, news: false });
}

/** The worker's name as its team's card shows it: its title, else the name it started with. */
function workerName(key: string): string | null {
  return liveSessionTitle(key) ?? workerMemos.get(key)?.name ?? null;
}

/** Changes the past worker with `key`, adding its current name when it has one. */
function recordWorker(key: string, patch: Partial<Omit<PastWorker, "id">>): void {
  const name = workerName(key);
  useWorkerHistoryStore.getState().update(key, name === null ? patch : { ...patch, name });
}

function refuse<T>(message: string): TeamResult<T> {
  return { ok: false, message };
}

/** Where a folder made for a session that did not start is. */
function folderLeft(made: WorkerFolder): string {
  return `Its folder was left at ${made.folder}, on branch ${made.branch}.`;
}

function projectOf(projectId: string): Project | undefined {
  return useProjectsStore.getState().projects.find((project) => project.id === projectId);
}

function profileOf(profileId: string): AgentProgramProfile | undefined {
  return useAgentProgramsStore.getState().profiles.find((profile) => profile.id === profileId);
}

/** How many commands, or other work of the agent, run in the session's background now. */
function backgroundOf(session: AgentSession | undefined): number {
  return session?.getSnapshot().background.length ?? 0;
}

/** A session's status as the status of a team's member. */
export function memberStatusOf(status: AgentSessionStatus): WorkerStatus {
  return status === "waiting" ? "waiting_for_person" : status;
}

/** A session's status as a lead is told it. */
function statusOf(session: AgentSession | undefined): WorkerStatus {
  return session ? memberStatusOf(session.status) : "not_running";
}

/**
 * The worker place of the session with `key`, when `lead`'s own session started it, in the lead's
 * project; never another lead's worker, of the same team or not, nor one that is being stopped
 * because the lead's earlier run ended.
 */
function workerOf(
  lead: ConnectedAgent,
  key: string,
): Extract<SessionTeam, { role: "worker" }> | null {
  const team = teamOfSession(key);
  return team?.role === "worker" &&
    lead.leadKey !== undefined &&
    team.leadKey === lead.leadKey &&
    !endingWithLead.has(key) &&
    lead.projectId !== null &&
    projectOfSession(key) === lead.projectId
    ? team
    : null;
}

/** The keys of every session in memory that is a worker `lead` started. */
function workerKeys(lead: ConnectedAgent): string[] {
  return Object.keys(useRunningAgentSessionsStore.getState().teams).filter(
    (key) => workerOf(lead, key) !== null,
  );
}

/** What a lead is told of its worker with `key`, from its session and what RIM remembers of it. */
function infoOf(key: string, team: Extract<SessionTeam, { role: "worker" }>): WorkerInfo {
  const memo = workerMemos.get(key);
  const session = agentSessionOf(key);
  const snapshot = session?.getSnapshot();
  const programId = snapshot?.profileId ?? "";
  const title = snapshot?.title ?? null;
  return {
    id: key,
    name:
      title !== null && title.trim() !== ""
        ? shortenTitle(title, AGENT_TITLE_LENGTH)
        : (memo?.name ?? ""),
    program: profileOf(programId)?.name ?? snapshot?.name ?? "",
    programId,
    model: memo?.model ?? null,
    status: statusOf(session),
    backgroundCommands: backgroundOf(session),
    folder: snapshot?.cwd ?? team.worktree,
    branch: team.branch,
    repos: team.repos ?? [],
    lastActivityAt: memo?.lastActivityAt ?? null,
  };
}

/** The worker's latest result as a lead reads it, or `null` when it has none. */
function resultOf(session: AgentSession): string | null {
  return latestResult(session.transcript)?.text ?? null;
}

/**
 * Records in the past workers how the worker with `key` ended: failed, done when it ended after
 * a finished turn, else ended with its lead or stopped.
 *
 * @param lastLive - Its last status while its program ran, or `null` when it never ran.
 */
function recordEnd(
  key: string,
  session: AgentSession,
  status: "ended" | "failed",
  lastLive: AgentSessionStatus | null,
  now: () => number,
): void {
  const endedAt = new Date(now()).toISOString();
  if (status === "failed") {
    recordWorker(key, { end: "failed", endedAt });
    return;
  }
  const end =
    lastLive === "ready" ? "done" : endingWithLead.has(key) ? "ended_with_lead" : "stopped";
  recordWorker(key, { end, endedAt, result: resultOf(session) });
}

/**
 * Follows a worker session until it ends or fails: keeps the time of its latest status change and
 * whether that is news for its lead in its memo, and keeps its past worker's name, latest result
 * and how it ended. Getting ready for its first prompt is no news.
 */
function followWorker(key: string, session: AgentSession, now: () => number): void {
  const first = session.getSnapshot();
  let status = first.status;
  let title = first.title;
  let lastLive: AgentSessionStatus | null = isLiveStatus(status) ? status : null;
  if (status === "ended" || status === "failed") {
    recordEnd(key, session, status, lastLive, now);
    return;
  }
  const unsubscribe = session.subscribe(() => {
    const snapshot = session.getSnapshot();
    if (snapshot.title !== title) {
      title = snapshot.title;
      recordWorker(key, {});
    }
    const after = snapshot.status;
    if (after === status) return;
    const before = status;
    status = after;
    const memo = workerMemos.get(key);
    if (memo) {
      const news =
        after === "ready" ? before !== "starting" : !BUSY_STATUSES.has(statusOf(session));
      workerMemos.set(key, { ...memo, lastActivityAt: new Date(now()).toISOString(), news });
    }
    if (after === "ready" && (before === "working" || before === "waiting")) {
      recordWorker(key, { result: resultOf(session) });
    }
    if (after === "ended" || after === "failed") {
      recordEnd(key, session, after, lastLive, now);
      unsubscribe();
      return;
    }
    lastLive = after;
  });
}

/** How many of the workers `lead` started are live. */
function runningWorkers(lead: ConnectedAgent): number {
  return workerKeys(lead).filter((key) => RUNNING_STATUSES.has(statusOf(agentSessionOf(key))))
    .length;
}

/** The ids of the project's teams that have a live lead or worker, or a lead starting. */
export function runningTeamIds(projectId: string): Set<string> {
  const { sessions, teams, projectIds } = useRunningAgentSessionsStore.getState();
  const ids = new Set<string>();
  for (const [key, session] of Object.entries(sessions)) {
    const team = teams[key];
    if (team !== undefined && projectIds[key] === projectId && isLiveStatus(session.status)) {
      ids.add(team.teamId);
    }
  }
  for (const pending of pendingLeadStarts) {
    if (pending.projectId === projectId && !pending.controller.signal.aborted) {
      ids.add(pending.teamId);
    }
  }
  return ids;
}

/** Whether the lead with session key `leadKey` has a live session in memory. */
function leadLive(leadKey: string): boolean {
  const { sessions, teams } = useRunningAgentSessionsStore.getState();
  const session = sessions[leadKey];
  return session !== undefined && teams[leadKey]?.role === "lead" && isLiveStatus(session.status);
}

/**
 * Aborts `controller` once the lead with session key `leadKey` is not live: at once when it isn't
 * now, else when the sessions in memory or its own session change.
 *
 * @returns A function that stops watching.
 */
function abortWhenLeadEnds(leadKey: string, controller: AbortController): () => void {
  const check = () => {
    if (!leadLive(leadKey)) controller.abort();
  };
  check();
  const unsubscribes = [
    useRunningAgentSessionsStore.subscribe(check),
    agentSessionOf(leadKey)?.subscribe(check),
  ];
  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe?.();
  };
}

/** The team `teamId` of `project`, if it is still there. */
function teamOf(project: Project, teamId: string): AgentTeam | undefined {
  return project.local.teams.teams.find((team) => team.id === teamId);
}

/** The project, the team and the session of the lead a call came from. */
interface LeadPlace {
  project: Project;
  team: AgentTeam;
  /** The lead's session key. */
  leadKey: string;
}

/**
 * The project and team `lead` leads, with teams on, and its session, which is live, or why it
 * can't act as a lead.
 */
function leadTeam(lead: ConnectedAgent): TeamResult<LeadPlace> {
  const { leadOf, leadKey, projectId } = lead;
  if (!leadOf || !leadKey || projectId === null) return refuse(ONLY_LEAD);
  const project = projectOf(projectId);
  if (!project) return refuse(PROJECT_GONE);
  if (!project.local.teams.on) return refuse(TEAMS_OFF);
  const team = teamOf(project, leadOf);
  if (!team) return refuse(TEAM_GONE);
  if (!leadLive(leadKey)) return refuse(ONLY_LEAD);
  return { ok: true, value: { project, team, leadKey } };
}

/** `text` trimmed, when it is 1 to `length` characters long. */
function trimmedWithin(text: string, length: number): string | null {
  const trimmed = text.trim();
  return trimmed.length >= 1 && trimmed.length <= length ? trimmed : null;
}

/** The title a lead's session shows now, or `null` when it has none. */
function leadTitle(key: string): string | null {
  const entry = useAgentSessionsStore.getState().recent.find((item) => item.key === key);
  const title = entry ? shownTitle(entry) : liveSessionTitle(key);
  return title !== null && title.trim() !== "" ? title : null;
}

/** What a lead of the team named `teamName` is called while its session has no title. */
export function untitledLead(teamName: string): string {
  return `${teamName} lead`;
}

/** The name `lead`'s workers know it by: its session's title, else its identity's name. */
function leadNameOf(lead: ConnectedAgent, leadKey: string): string {
  return leadTitle(leadKey) ?? lead.name;
}

/** What a lead's past entry says of its team and program. */
interface LeadEntrySource {
  projectId: string;
  teamId: string;
  teamName: string;
  program: string;
  /** The model value it starts with, or `null` for the program's default. */
  model: string | null;
  /** The folder made for it. */
  folder: LeadFolder;
  /** When this run started, ISO 8601. */
  startedAt: string;
}

/** The past entry of the lead with session `key`, while it runs. */
function runningLeadEntry(key: string, source: LeadEntrySource): PastWorker {
  const { projectId, teamId, teamName, program, model, folder, startedAt } = source;
  return {
    id: key,
    role: "lead",
    leadId: null,
    leadName: null,
    projectId,
    teamId,
    teamName,
    name: leadTitle(key) ?? untitledLead(teamName),
    program,
    model,
    task: "",
    result: null,
    startedAt,
    endedAt: null,
    end: "running",
    branch: folder.branch,
    worktree: folder.worktree,
    repos: [...folder.repos],
    bases: [...folder.bases],
    cleaned: null,
    folderKept: false,
  };
}

/**
 * Marks the past entry of the lead with session `key` as running, or adds one again for a lead
 * opened again after its entry was dropped, as started now, so that it is not the oldest at once.
 * A lead with neither an entry nor a recent session is a new one, whose start adds its entry.
 */
function keepLeadEntry(key: string, teamId: string, folder: LeadFolder): void {
  const history = useWorkerHistoryStore.getState();
  if (history.workers.some((entry) => entry.id === key)) {
    history.update(key, { end: "running", endedAt: null });
    return;
  }
  const recent = useAgentSessionsStore.getState().recent.find((item) => item.key === key);
  const project = projectOf(projectOfSession(key) ?? "");
  if (!recent || !project) return;
  const profile = profileOf(recent.profileId);
  history.add(
    runningLeadEntry(key, {
      projectId: project.id,
      teamId,
      teamName: teamOf(project, teamId)?.name ?? REMOVED_TEAM,
      program: profile?.name ?? recent.agentName,
      model: profile ? firstModel(project, profile) : null,
      folder,
      startedAt: new Date().toISOString(),
    }),
  );
}

/**
 * Follows a lead's session until it ends or fails, keeping its past entry's name and how it ended.
 * An entry from an earlier run of the session is running again. A lead without a folder of its own
 * has no entry.
 */
function followLead(key: string, session: AgentSession): void {
  const place = teamOfSession(key);
  if (place?.role !== "lead" || place.folder === null) return;
  keepLeadEntry(key, place.teamId, place.folder);
  const history = useWorkerHistoryStore.getState();
  let title: string | null = null;
  let done = false;
  const unsubscribes: (() => void)[] = [];
  const check = () => {
    if (done) return;
    const { status } = session.getSnapshot();
    const over = !isLiveStatus(status);
    const replaced = agentSessionOf(key) !== session;
    if (over || replaced) {
      done = true;
      for (const unsubscribe of unsubscribes) unsubscribe();
    }
    if (replaced) return;
    const now = leadTitle(key);
    const name = now !== null && now !== title ? { name: now } : {};
    title = now;
    if (over) {
      const end = status === "failed" ? "failed" : "stopped";
      history.update(key, { ...name, end, endedAt: new Date().toISOString() });
    } else if ("name" in name) {
      history.update(key, name);
    }
  };
  unsubscribes.push(session.subscribe(check), useAgentSessionsStore.subscribe(check));
  check();
}

onLeadHeld(followLead);

/** The model value a new session of `profile` in `project` starts with, or `null` for its default. */
function firstModel(project: Project, profile: AgentProgramProfile): string | null {
  const own = project.local.profileId === profile.id ? project.local.model : null;
  return (own ?? profile.preferredModel ?? null)?.value ?? null;
}

/** What the person starts a lead with, beyond its program. */
export interface LeadStartInput {
  projectId: string;
  /** The id of the team it leads. */
  teamId: string;
  /** A name the person gave the session. */
  name?: string;
  /** The name of its folder and branch, as {@link leadSlug} makes it. */
  slug: string;
  /**
   * The repositories, by folder name, it gets a worktree of when the project's folder holds
   * several; all of them when left out.
   */
  repos?: string[];
  /** Aborts when the person cancels the start. */
  signal?: AbortSignal;
}

/**
 * The name of a lead's folder and branch: the team's name, what the lead is named or `lead`, and a
 * random suffix.
 *
 * @param random - Gives the suffix; random by default.
 */
export function leadSlug(teamName: string, name: string, random?: () => string): string {
  return workerSlug(`${teamName} ${name.trim() || "lead"}`, random);
}

/** The project and team a lead of `profile`'s program can start in, or why it can't. */
function teamToLead(
  profile: AgentProgramProfile,
  projectId: string,
  teamId: string,
): TeamResult<{ project: Project; team: AgentTeam }> {
  const project = projectOf(projectId);
  if (!project) return refuse(PROJECT_GONE);
  if (!project.local.teams.on) return refuse(TEAMS_OFF);
  const team = teamOf(project, teamId);
  if (!team) return refuse(TEAM_GONE);
  if (!profileOf(profile.id)) return refuse(PROGRAM_GONE);
  return { ok: true, value: { project, team } };
}

/**
 * Why a lead of `profile`'s program can't start in the project's team, such as a team that is gone,
 * or `null` when it can as far as RIM's settings say.
 */
export function leadStartRefusal(
  profile: AgentProgramProfile,
  projectId: string,
  teamId: string,
): string | null {
  const found = teamToLead(profile, projectId, teamId);
  return found.ok ? null : found.message;
}

/**
 * Starts a lead of one of a project's agent teams in a new git worktree of the project's folder,
 * with the team's lead instructions, when it has any, waiting to go with the person's first prompt.
 * A team can have any number of leads at once. Until its folder is made the start is pending, and
 * `signal` or {@link stopTeam} cancels it. A folder made for a lead that then can't start, or whose
 * start was cancelled, is left, and gets a past entry that lists it.
 *
 * @returns The session's key, or why it was not started.
 */
export async function startLeadSession(
  profile: AgentProgramProfile,
  { projectId, teamId, name = "", slug, repos, signal }: LeadStartInput,
  deps: Partial<TeamDeps> = {},
): Promise<TeamResult<string>> {
  const use = withDefaults(deps);
  const found = teamToLead(profile, projectId, teamId);
  if (!found.ok) return found;
  const { folder } = found.value.project.local;
  if (folder === null) return refuse(NO_FOLDER);
  if (signal?.aborted) return refuse(LEAD_START_CANCELLED);
  const controller = new AbortController();
  const cancelled = controller.signal;
  const cancel = () => controller.abort();
  const pending: PendingLeadStart = { projectId, teamId, controller };
  cancelled.addEventListener("abort", leadStartsChanged);
  signal?.addEventListener("abort", cancel);
  pendingLeadStarts.add(pending);
  leadStartsChanged();
  let made: WorkerFolder;
  try {
    made = await use.makeWorkerFolder(folder, slug, repos);
  } catch (error) {
    if (cancelled.aborted) return refuse(LEAD_START_CANCELLED);
    return refuse(error instanceof Error ? error.message : String(error));
  } finally {
    signal?.removeEventListener("abort", cancel);
    pendingLeadStarts.delete(pending);
    leadStartsChanged();
  }
  const still = cancelled.aborted
    ? refuse<{ project: Project; team: AgentTeam }>(LEAD_START_CANCELLED)
    : teamToLead(profile, projectId, teamId);
  if (!still.ok) {
    const project = projectOf(projectId);
    if (!project) return refuse(`${still.message} ${folderLeft(made)}`);
    const { name: teamName } = found.value.team;
    const at = new Date(use.now()).toISOString();
    useWorkerHistoryStore.getState().add({
      ...runningLeadEntry(crypto.randomUUID(), {
        projectId,
        teamId,
        teamName,
        program: profile.name,
        model: firstModel(project, profile),
        folder: made,
        startedAt: at,
      }),
      name: name.trim() || untitledLead(teamName),
      endedAt: at,
      end: "stopped",
    });
    return refuse(`${still.message} ${LEAD_FOLDER_LISTED}`);
  }
  const { project, team } = still.value;
  const key = use.startAgentSession(profile, made.folder, projectId, name, {
    team: { role: "lead", teamId, folder: made },
  });
  useWorkerHistoryStore.getState().add(
    runningLeadEntry(key, {
      projectId,
      teamId,
      teamName: team.name,
      program: profile.name,
      model: firstModel(project, profile),
      folder: made,
      startedAt: new Date(use.now()).toISOString(),
    }),
  );
  if (team.leadInstructions !== "") setLeadInstructions(key, null);
  return { ok: true, value: key };
}

/**
 * The programs and models the allowance of `lead`'s team lets it start, of the programs that are
 * still added, and how many of its own workers run against its limit.
 */
export function workerPrograms(lead: ConnectedAgent): TeamResult<WorkerPrograms> {
  const found = leadTeam(lead);
  if (!found.ok) return found;
  const { team } = found.value;
  const programs: WorkerProgram[] = [];
  for (const [id, allowed] of Object.entries(team.programs)) {
    const profile = profileOf(id);
    if (!profile) continue;
    programs.push({
      id,
      name: profile.name,
      models: allowed.models === "any" ? "any" : [...allowed.models],
      knownModels: (profile.knownModels?.options ?? []).map(({ value, name }) => ({ value, name })),
    });
  }
  return {
    ok: true,
    value: { programs, running: runningWorkers(lead), maxWorkers: team.maxWorkers },
  };
}

/** What a lead asks to start a worker with. */
export interface WorkerStartInput {
  /** The program's profile id. */
  program: string;
  /**
   * The model value, or none for the team's default model of the program, else the allowance's
   * first model, else the program's default.
   */
  model?: string;
  name: string;
  task: string;
  /**
   * The repositories, by folder name, a worker gets a worktree of when the project's folder holds
   * several; all of them when left out.
   */
  repos?: string[];
}

/**
 * Whether a start of `profileId` with `model` is within `team`'s allowance for a lead with
 * `running` workers running or starting.
 */
function withinAllowance(
  team: AgentTeam,
  profileId: string,
  model: string | null,
  running: number,
): boolean {
  const allowed = team.programs[profileId];
  if (!allowed) return false;
  if (allowed.models !== "any" && (model === null || !allowed.models.includes(model))) {
    return false;
  }
  return running < team.maxWorkers;
}

/**
 * Resolves once the session is ready, failed or ended, or `ms` milliseconds pass.
 *
 * @returns `null` once ready, `"starting"` when the time passed first, else why it did not start.
 */
function untilReady(session: AgentSession, deps: TeamDeps, ms: number): Promise<string | null> {
  return new Promise((resolve) => {
    let timer: unknown = null;
    let unsubscribe = () => {};
    const settle = (outcome: string | null) => {
      unsubscribe();
      if (timer !== null) deps.clearTimer(timer);
      resolve(outcome);
    };
    const check = (): boolean => {
      const { status, error } = session.getSnapshot();
      if (status === "ready") settle(null);
      else if (status === "failed" || status === "ended") settle(error ?? DID_NOT_START);
      else return false;
      return true;
    };
    if (check()) return;
    unsubscribe = session.subscribe(() => void check());
    timer = deps.setTimer(() => settle("starting"), ms);
  });
}

/**
 * The prompt a worker gets: the lead's text, then the team's worker instructions and the report
 * line.
 *
 * @param text - What the lead wrote.
 * @param team - The lead's team.
 * @returns `text`, a blank line, a line naming the team, its worker instructions when it has
 *   any, and {@link WORKER_REPORT_LINE}.
 */
export function workerPrompt(text: string, team: AgentTeam): string {
  const lines = team.workerInstructions === "" ? [] : [team.workerInstructions];
  lines.push(WORKER_REPORT_LINE);
  return addedByRim(text, team.name, lines.join("\n"));
}

/** Sends a worker its task as the lead's prompt. */
function sendTask(session: AgentSession, task: string, leadName: string): void {
  session.prompt(task, undefined, leadName).catch((error: unknown) => {
    logger.warn("[RIM:agents] a worker's task was not sent", error);
  });
}

/** Sends a worker that is still starting its task once it is ready; nothing when it fails or ends. */
function sendTaskWhenReady(session: AgentSession, task: string, leadName: string): void {
  const unsubscribe = session.subscribe(() => {
    const { status } = session.getSnapshot();
    if (status === "starting") return;
    unsubscribe();
    if (status === "ready") sendTask(session, task, leadName);
  });
}

/**
 * Starts a worker of `lead` in a new git worktree made from the last commit on the lead's branch,
 * or from the project's folder for a lead without a worktree, on a branch named after the team and
 * the worker, and sends it its task, with the team's worker instructions and the report line, once
 * its program is ready, without waiting for the turn. A start outside the team's allowance waits
 * for the person. Until its session starts, the start counts against the lead's allowance, and it
 * is refused once it is cancelled, the lead's team is no longer there or the lead ended; a folder
 * already made is left and named, and gets a past entry that lists it. It answers within
 * {@link WORKER_START_BUDGET_MS}: a worker whose program is still starting by then is answered as
 * starting, and gets its task once ready.
 *
 * @returns The worker, or why it was not started.
 */
export async function startWorker(
  lead: ConnectedAgent,
  input: WorkerStartInput,
  deps: Partial<TeamDeps> = {},
): Promise<TeamResult<WorkerInfo>> {
  const use = withDefaults(deps);
  const began = use.now();
  const found = leadTeam(lead);
  if (!found.ok) return found;
  const { project, team, leadKey } = found.value;
  const folder = project.local.folder;
  if (folder === null) return refuse(NO_FOLDER);
  const profile = profileOf(input.program);
  if (!profile) return refuse(UNKNOWN_PROGRAM);
  const name = trimmedWithin(input.name, WORKER_NAME_LENGTH);
  const task = trimmedWithin(input.task, WORKER_TEXT_LENGTH);
  if (name === null || task === null) return refuse(NAME_AND_TASK);
  const known = profile.knownModels ?? null;
  let model: string | null;
  if (input.model !== undefined) {
    if (!known?.options.some((option) => option.value === input.model)) {
      return refuse(UNKNOWN_MODEL);
    }
    model = input.model;
  } else {
    const allowed = team.programs[profile.id];
    const firstAllowed =
      Array.isArray(allowed?.models) && allowed.models.length > 0 ? allowed.models[0] : null;
    model = allowed?.defaultModel ?? firstAllowed;
  }
  const slug = workerSlug(`${team.name} ${name}`);
  const place = teamOfSession(leadKey);
  const leadFolder = place?.role === "lead" ? place.folder : null;
  const leadName = leadNameOf(lead, leadKey);
  const running = runningWorkers(lead) + pendingCount(leadKey);
  const within = withinAllowance(team, profile.id, model, running);
  const pending: PendingStart = {
    projectId: project.id,
    teamId: team.id,
    leadKey,
    controller: new AbortController(),
  };
  pendingStarts.add(pending);
  const stopWatching = abortWhenLeadEnds(leadKey, pending.controller);
  /** Why the start is no longer wanted, or `null` while it still is. */
  const stillWanted = (): string | null => {
    if (pending.controller.signal.aborted) return START_CANCELLED;
    const now = leadTeam(lead);
    return now.ok ? null : now.message;
  };
  /** The past entry of the worker `id` in the folder `made`, while it runs. */
  const entryOf = (id: string, made: WorkerFolder, startedAt: string): PastWorker => ({
    id,
    role: "worker",
    leadId: leadKey,
    leadName,
    projectId: project.id,
    teamId: team.id,
    teamName: team.name,
    name,
    program: profile.name,
    model,
    task: cutText(task, PAST_WORKER_TASK_LENGTH),
    result: null,
    startedAt,
    endedAt: null,
    end: "running",
    branch: made.branch,
    worktree: made.worktree,
    repos: [...made.repos],
    bases: [...made.bases],
    cleaned: null,
    folderKept: false,
  });
  let key: string;
  try {
    const unwanted = stillWanted();
    if (unwanted !== null) return refuse(unwanted);
    if (!within) {
      const decision = await use.confirm(
        {
          projectId: project.id,
          teamName: team.name,
          leadName: lead.name,
          leadTitle: leadName,
          running,
          maxWorkers: team.maxWorkers,
          programName: profile.name,
          model,
          task,
          name,
          branch: `rim/${slug}`,
          repos: input.repos ?? null,
          from: leadFolder?.branch ?? null,
        },
        pending.controller.signal,
      );
      const asked = stillWanted();
      if (asked !== null) return refuse(asked);
      if (decision === "expired") return refuse(NO_ANSWER);
      if (decision === "discarded") return refuse(SAID_NO);
      if (decision === "busy") return refuse(PERSON_BUSY);
      if (decision !== "approved") return refuse(OUTSIDE_ALLOWANCE);
    }
    let made: WorkerFolder;
    try {
      made = await use.makeWorkerFolder(folder, slug, input.repos, leadFolder?.worktree);
    } catch (error) {
      return refuse(error instanceof Error ? error.message : String(error));
    }
    if (stillWanted() !== null) {
      if (projectOf(project.id)) {
        const at = new Date(use.now()).toISOString();
        useWorkerHistoryStore.getState().add({
          ...entryOf(crypto.randomUUID(), made, at),
          endedAt: at,
          end: leadLive(leadKey) ? "stopped" : "ended_with_lead",
        });
      }
      return refuse(`${START_CANCELLED} ${folderLeft(made)}`);
    }
    const preferred: PreferredModel | null =
      model === null ? null : { configId: known?.configId ?? null, value: model };
    key = use.startAgentSession(profile, made.folder, project.id, name, {
      team: {
        role: "worker",
        teamId: team.id,
        leadKey,
        branch: made.branch,
        worktree: made.worktree,
        ...(made.repos.length > 0 ? { repos: made.repos } : {}),
        leadName,
      },
      model: preferred,
    });
    useWorkerHistoryStore.getState().add(entryOf(key, made, new Date(use.now()).toISOString()));
  } finally {
    stopWatching();
    pendingStarts.delete(pending);
  }
  rememberWorker(key, {
    name,
    model,
    lastActivityAt: new Date(use.now()).toISOString(),
    news: false,
  });
  const session = agentSessionOf(key);
  if (!session) {
    recordWorker(key, { end: "failed", endedAt: new Date(use.now()).toISOString() });
    return refuse(DID_NOT_START);
  }
  followWorker(key, session, use.now);
  const left = Math.max(0, WORKER_START_BUDGET_MS - (use.now() - began));
  const outcome = await untilReady(session, use, left);
  const prompt = workerPrompt(task, team);
  if (outcome === "starting") sendTaskWhenReady(session, prompt, leadName);
  else if (outcome !== null) {
    leadTold(key);
    return refuse(outcome);
  } else sendTask(session, prompt, leadName);
  const worker = workerOf(lead, key);
  return worker ? { ok: true, value: infoOf(key, worker) } : refuse(DID_NOT_START);
}

/** The workers `lead` started, running or not, the newest activity first. */
export function listWorkers(lead: ConnectedAgent): TeamResult<WorkerInfo[]> {
  const found = leadTeam(lead);
  if (!found.ok) return found;
  const workers = workerKeys(lead).map((key) => infoOf(key, workerOf(lead, key)!));
  // A worker with no time of its own counts as the newest.
  workers.sort((a, b) => (b.lastActivityAt ?? "￿").localeCompare(a.lastActivityAt ?? "￿"));
  return { ok: true, value: workers };
}

/** Where a tool call is, in the words a lead reads. */
function callState({ status, background }: ToolCall): string {
  return background === "running" ? "in the background" : (background ?? status);
}

/** The text of one transcript entry as a lead reads it, or `null` for an entry it skips. */
function readItem(
  item: AgentSession["transcript"][number],
): Pick<WorkerItem, "kind" | "text"> | null {
  switch (item.kind) {
    case "user":
      return {
        kind: "prompt",
        text: `${item.fromLead !== undefined ? "From the lead: " : "From the person: "}${item.text}`,
      };
    case "agent_message":
      return { kind: "message", text: messageText(item.content) };
    case "thought":
      return null;
    case "tool_call":
      return { kind: "tool", text: `${item.call.title} (${callState(item.call)})` };
    case "plan":
      return {
        kind: "plan",
        text: item.entries.map((entry) => `- [${entry.status}] ${entry.content}`).join("\n"),
      };
    case "notice":
      return { kind: "notice", text: item.text };
    case "rim_post":
      return null;
  }
}

/** The text of an agent message's content, its text blocks joined by line breaks. */
function messageText(content: readonly ContentBlock[]): string {
  return content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
}

/**
 * Where a worker's latest result is in its transcript: the last agent message after the last
 * prompt, or the last agent message when there is no prompt. A message sent while a turn ran
 * does not count as a prompt here, and neither does work the agent went on with by itself or after
 * RIM's note that a background command ended, which continues that prompt's.
 *
 * @returns The entry's index and its text cut to {@link WORKER_RESULT_LENGTH} characters, keeping
 *   the end and starting with "…" when cut, or `null` when there is no such message.
 */
function latestResult(transcript: AgentSession["transcript"]): { at: number; text: string } | null {
  for (let at = transcript.length - 1; at >= 0; at -= 1) {
    const item = transcript[at];
    if (item.kind === "user" && !item.midTurn) return null;
    if (item.kind !== "agent_message") continue;
    const text = messageText(item.content);
    return {
      at,
      text:
        text.length > WORKER_RESULT_LENGTH
          ? `…${text.slice(text.length - (WORKER_RESULT_LENGTH - 1))}`
          : text,
    };
  }
  return null;
}

/**
 * Reads one of `lead`'s workers. With `detail` `"result"`, its latest result: the last message of
 * its last turn, cut to {@link WORKER_RESULT_LENGTH} characters keeping the end. With `"all"`,
 * what it did from transcript index `after`: its prompts, messages, tool calls, plans and the
 * app's notices, without its thoughts; one such reading stops before its text passes
 * {@link WORKER_READ_BUDGET} characters, and gives at least one entry. A reading that reaches the
 * end of what a worker that isn't busy did counts as telling the lead, so that
 * {@link waitForWorkers} does not give the worker again for it.
 *
 * @param after - Where an `"all"` reading starts; a `"result"` reading ignores it.
 * @returns The entries, where to read from next, and whether more remain.
 */
export function readWorker(
  lead: ConnectedAgent,
  workerId: string,
  after = 0,
  detail: WorkerDetail = "result",
): TeamResult<WorkerReading> {
  const found = leadTeam(lead);
  if (!found.ok) return found;
  if (workerOf(lead, workerId) === null) return refuse(NOT_YOURS);
  const session = agentSessionOf(workerId);
  if (!session) {
    return {
      ok: true,
      value: { items: [], next: 0, more: false, status: "not_running", backgroundCommands: 0 },
    };
  }
  const transcript = session.transcript;
  const status = statusOf(session);
  const backgroundCommands = backgroundOf(session);
  if (detail === "result") {
    if (!BUSY_STATUSES.has(status)) leadTold(workerId);
    const result = latestResult(transcript);
    return {
      ok: true,
      value: {
        items: result === null ? [] : [{ at: result.at, kind: "message", text: result.text }],
        next: transcript.length,
        more: false,
        status,
        backgroundCommands,
      },
    };
  }
  const start = Math.min(Math.max(0, Math.floor(after) || 0), transcript.length);
  const items: WorkerItem[] = [];
  let used = 0;
  let next = start;
  for (; next < transcript.length; next += 1) {
    const read = readItem(transcript[next]);
    if (read === null) continue;
    if (items.length > 0 && used + read.text.length > WORKER_READ_BUDGET) break;
    used += read.text.length;
    items.push({ at: next, ...read });
  }
  const more = next < transcript.length;
  if (!more && !BUSY_STATUSES.has(status)) leadTold(workerId);
  return { ok: true, value: { items, next, more, status, backgroundCommands } };
}

/**
 * Sends one of `lead`'s workers a prompt, marked as the lead's, with the team's worker
 * instructions and the report line after `text`, without waiting for the turn.
 *
 * @returns `"sent"`, or why it was not sent.
 */
export function messageWorker(
  lead: ConnectedAgent,
  workerId: string,
  text: string,
): TeamResult<"sent"> {
  const found = leadTeam(lead);
  if (!found.ok) return found;
  if (workerOf(lead, workerId) === null) return refuse(NOT_YOURS);
  const session = agentSessionOf(workerId);
  if (!session || !isLiveStatus(session.status)) return refuse(NOT_RUNNING);
  if (session.status !== "ready") return refuse(BUSY);
  const message = trimmedWithin(text, WORKER_TEXT_LENGTH);
  if (message === null) return refuse(EMPTY_MESSAGE);
  session
    .prompt(
      workerPrompt(message, found.value.team),
      undefined,
      leadNameOf(lead, found.value.leadKey),
    )
    .catch((error: unknown) => {
      logger.warn("[RIM:agents] a lead's message to a worker was not sent", error);
    });
  return { ok: true, value: "sent" };
}

/**
 * Waits until one of `lead`'s workers finishes its turn, waits for the person, ends or fails, or
 * `seconds` pass. It answers at once when one of them did so and `lead` was not told yet, or when
 * none of them is starting or working. Each waited-on worker that is then ready, ended or failed
 * comes with its latest result.
 *
 * @param workerIds - The workers to wait for; by default every one of `lead`'s that is starting
 *   or working, or that `lead` was not told about yet.
 * @param seconds - How long to wait at most, 1 to 50.
 * @returns Every waited-on worker as it is then, or why it did not wait or can no longer answer,
 *   as when the workers ended with their lead while it waited.
 */
export async function waitForWorkers(
  lead: ConnectedAgent,
  workerIds: string[] | undefined,
  seconds = WAIT_SECONDS.default,
  deps: Partial<TeamDeps> = {},
): Promise<TeamResult<WorkerInfo[]>> {
  const use = withDefaults(deps);
  const found = leadTeam(lead);
  if (!found.ok) return found;
  const isBusy = (id: string) => BUSY_STATUSES.has(statusOf(agentSessionOf(id)));
  const hasNews = (id: string) => workerMemos.get(id)?.news === true;
  const ids = workerIds ?? workerKeys(lead).filter((key) => isBusy(key) || hasNews(key));
  if (ids.some((id) => workerOf(lead, id) === null)) return refuse(NOT_YOURS);
  const busyAtFirst = new Set(ids.filter(isBusy));
  if (busyAtFirst.size > 0 && !ids.some(hasNews)) {
    const clamped = Math.min(
      WAIT_SECONDS.most,
      Math.max(WAIT_SECONDS.least, Number.isFinite(seconds) ? seconds : WAIT_SECONDS.default),
    );
    const sessions = ids.flatMap((id) => agentSessionOf(id) ?? []);
    await new Promise<void>((resolve) => {
      const unsubscribes: (() => void)[] = [];
      let timer: unknown = null;
      const settle = () => {
        for (const unsubscribe of unsubscribes) unsubscribe();
        if (timer !== null) use.clearTimer(timer);
        resolve();
      };
      const done = () =>
        ids.some(
          (id) =>
            agentSessionOf(id) !== undefined && !isBusy(id) && (busyAtFirst.has(id) || hasNews(id)),
        );
      // A worker with a queued message is ready only until that starts its next turn, so a change
      // counts when it still holds a moment later.
      const check = () => {
        if (done()) queueMicrotask(() => done() && settle());
      };
      for (const session of sessions) unsubscribes.push(session.subscribe(check));
      timer = use.setTimer(settle, clamped * 1000);
    });
  }
  if (!leadLive(found.value.leadKey)) return refuse(WORKERS_ENDED);
  const still = leadTeam(lead);
  if (!still.ok) return still;
  const infos: WorkerInfo[] = [];
  const told: string[] = [];
  for (const id of ids) {
    const place = workerOf(lead, id);
    if (place === null) return refuse(WORKERS_ENDED);
    const info = infoOf(id, place);
    if (!BUSY_STATUSES.has(info.status)) told.push(id);
    if (!DONE_STATUSES.has(info.status)) {
      infos.push(info);
      continue;
    }
    const session = agentSessionOf(id);
    const result = session ? latestResult(session.transcript) : null;
    infos.push({ ...info, result: result?.text ?? null });
  }
  told.forEach(leadTold);
  return { ok: true, value: infos };
}

/**
 * Stops one of `lead`'s workers.
 *
 * @returns `"stopped"`, or why it was not stopped.
 */
export async function stopWorker(
  lead: ConnectedAgent,
  workerId: string,
  deps: Partial<TeamDeps> = {},
): Promise<TeamResult<"stopped">> {
  const found = leadTeam(lead);
  if (!found.ok) return found;
  if (workerOf(lead, workerId) === null) return refuse(NOT_YOURS);
  await withDefaults(deps).stopAgentSession(workerId);
  leadTold(workerId);
  return { ok: true, value: "stopped" };
}

/**
 * Cancels the project's pending lead and worker starts and stops every live session of the project
 * that leads one of its teams or works in it.
 *
 * @param teamId - The team whose sessions to stop; every team's when it is left out.
 */
export async function stopTeam(
  projectId: string,
  teamId?: string,
  deps: Partial<TeamDeps> = {},
): Promise<void> {
  cancelPendingLeadStarts(projectId, teamId);
  cancelPendingStarts(projectId, teamId);
  const use = withDefaults(deps);
  const { sessions, teams, projectIds } = useRunningAgentSessionsStore.getState();
  const keys = Object.entries(sessions)
    .filter(([key, session]) => {
      const team = teams[key];
      return (
        team !== undefined &&
        (teamId === undefined || team.teamId === teamId) &&
        projectIds[key] === projectId &&
        isLiveStatus(session.status)
      );
    })
    .map(([key]) => key);
  await Promise.all(keys.map((key) => use.stopAgentSession(key)));
}

/** One member of a team, lead or worker, as the project page shows it. */
export interface TeamMemberView {
  /** The member's session key. */
  key: string;
  /** Its title, else the name a worker was started with, else that it is the team's lead. */
  name: string;
  /** The agent program's name. */
  program: string;
  /** The model the session is set to now, else the one a worker was started with, or `null`. */
  model: string | null;
  status: WorkerStatus;
  /** Its git branch; `null` for a lead without a folder of its own. */
  branch: string | null;
  /** The tokens the session reports in use in its context, or `null` when not reported. */
  contextUsed: number | null;
}

/** One running lead of a team, with its workers, as the project page shows it. */
export interface LeadView extends TeamMemberView {
  /** Whether its program runs. */
  live: boolean;
  /**
   * The branch its worktree started from, or `null` for several repositories or without a folder
   * of its own.
   */
  baseBranch: string | null;
  /** The repositories, by folder name, it has worktrees of; empty when the project is one. */
  repos: string[];
  /** The workers it started that are in memory, the newest activity first. */
  workers: TeamMemberView[];
  /** How many of them run against its limit. */
  runningWorkers: number;
}

/** One of a project's teams as the project page shows it. */
export interface TeamView {
  team: AgentTeam;
  /** The team's running leads, the oldest first. */
  leads: LeadView[];
  /** How many leads are starting whose folder is still being made. */
  startingLeads: number;
  /** How many workers of all its leads run. */
  runningWorkers: number;
  /** The members that wait for the person's answer, each lead followed by its workers. */
  waiting: TeamMemberView[];
}

/** The keys of the live leads of `teamId` in the project, the oldest first. */
function liveLeadKeys(projectId: string, teamId: string): string[] {
  const { sessions, teams, projectIds } = useRunningAgentSessionsStore.getState();
  return Object.keys(sessions).filter(
    (key) => teams[key]?.teamId === teamId && projectIds[key] === projectId && leadLive(key),
  );
}

/** The live lead of `team` with session `key`, and the workers it started. */
function leadView(key: string, team: AgentTeam): LeadView {
  const snapshot = agentSessionOf(key)?.getSnapshot();
  const place = teamOfSession(key);
  const folder = place?.role === "lead" ? place.folder : null;
  const workers = workerViews(key);
  return {
    key,
    name: leadTitle(key) ?? untitledLead(team.name),
    program: profileOf(snapshot?.profileId ?? "")?.name ?? snapshot?.name ?? "",
    model: snapshot ? sessionModelName(snapshot) : null,
    status: statusOf(agentSessionOf(key)),
    branch: folder?.branch ?? null,
    contextUsed: snapshot?.usage?.used ?? null,
    live: leadLive(key),
    baseBranch:
      folder !== null && folder.repos.length === 0 && folder.bases.length === 1
        ? folder.bases[0].branch
        : null,
    repos: folder?.repos ?? [],
    workers,
    runningWorkers: workers.filter((worker) => RUNNING_STATUSES.has(worker.status)).length,
  };
}

/** A worker of a team, from its session in memory and what RIM remembers of it. */
function workerView(key: string, place: Extract<SessionTeam, { role: "worker" }>): TeamMemberView {
  const info = infoOf(key, place);
  const snapshot = agentSessionOf(key)?.getSnapshot();
  return {
    key,
    name: info.name,
    program: info.program,
    model: (snapshot ? sessionModelName(snapshot) : null) ?? info.model,
    status: info.status,
    branch: info.branch,
    contextUsed: snapshot?.usage?.used ?? null,
  };
}

/** The workers in memory the lead with `leadKey` started, the newest activity first. */
function workerViews(leadKey: string): TeamMemberView[] {
  const { teams } = useRunningAgentSessionsStore.getState();
  // A worker with no time of its own counts as the newest.
  const time = (key: string) => workerMemos.get(key)?.lastActivityAt ?? "\uffff";
  return Object.entries(teams)
    .flatMap(([key, place]) =>
      place.role === "worker" && place.leadKey === leadKey ? [{ key, place }] : [],
    )
    .sort((a, b) => time(b.key).localeCompare(time(a.key)))
    .map(({ key, place }) => workerView(key, place));
}

/**
 * The project's teams as its page shows them, in the person's order: each team's running leads,
 * each with the workers it started, how many workers run, and the members that wait for the
 * person.
 *
 * @returns One view per team; none when the project is gone.
 */
export function projectTeamViews(projectId: string): TeamView[] {
  const project = projectOf(projectId);
  if (!project) return [];
  return project.local.teams.teams.map((team) => {
    const leads = liveLeadKeys(projectId, team.id).map((key) => leadView(key, team));
    return {
      team,
      leads,
      startingLeads: startingLeads(projectId, team.id),
      runningWorkers: leads.reduce((sum, lead) => sum + lead.runningWorkers, 0),
      waiting: leads
        .flatMap((lead) => [lead, ...lead.workers])
        .filter((member) => member.status === "waiting_for_person"),
    };
  });
}

/**
 * What stopping the lead with `key` does, as its confirmation says it: whether running workers of
 * its own stop too, that the team's other running leads go on, and that folders and branches stay.
 *
 * @returns The sentences, with names as they are stored, or `null` when the session is no lead.
 */
export function stopLeadText(key: string): string | null {
  const place = teamOfSession(key);
  const projectId = projectOfSession(key);
  if (place?.role !== "lead" || projectId === null) return null;
  const view = projectTeamViews(projectId).find((item) => item.team.id === place.teamId);
  const workers = view?.leads.find((lead) => lead.key === key)?.runningWorkers ?? 0;
  const others = (view?.leads ?? []).filter((lead) => lead.key !== key).map((lead) => lead.name);
  const sentences: string[] = [];
  if (workers === 0) sentences.push("It has no workers running.");
  else if (workers === 1) sentences.push("Its 1 worker stops too.");
  else sentences.push(`Its ${workers} workers stop too.`);
  if (others.length > 0) {
    const names =
      others.length === 1
        ? others[0]
        : `${others.slice(0, -1).join(", ")} and ${others[others.length - 1]}`;
    sentences.push(`${names} ${others.length === 1 ? "keeps" : "keep"} running.`);
  }
  sentences.push("Folders and branches stay.");
  return sentences.join(" ");
}

/**
 * Keeps a project's team settings. Turning teams off stops every team's leads and workers; a team
 * taken away is stopped and its lead identities are disconnected. A team whose settings change
 * keeps running, and its pending worker starts are cancelled.
 *
 * @param teams - The settings to keep; they are cleaned first.
 */
export async function applyTeamSettings(
  projectId: string,
  teams: ProjectTeams,
  deps: Partial<TeamDeps> = {},
): Promise<void> {
  const before = projectOf(projectId)?.local.teams;
  useProjectsStore.getState().setTeams(projectId, teams);
  const after = projectOf(projectId)?.local.teams;
  const kept = new Set(after?.teams.map((team) => team.id) ?? []);
  const gone = (before?.teams ?? []).filter((team) => !kept.has(team.id)).map((team) => team.id);
  const turnedOff = before?.on === true && after?.on !== true;
  const was = new Map((before?.teams ?? []).map((team) => [team.id, JSON.stringify(team)]));
  for (const team of after?.teams ?? []) {
    const earlier = was.get(team.id);
    if (earlier !== undefined && earlier !== JSON.stringify(team)) {
      cancelPendingStarts(projectId, team.id);
    }
  }
  const stops = turnedOff
    ? [stopTeam(projectId, undefined, deps)]
    : gone.map((teamId) => stopTeam(projectId, teamId, deps));
  for (const teamId of gone) revokeTeamIdentities(projectId, teamId);
  await Promise.all(stops);
}
