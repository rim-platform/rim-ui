import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { onVaultLock } from "../../../core/accountVault/accountVault";
import { registerSealedStore, sealedStateStorage } from "../../../core/accountVault/sealedStorage";
import { logger } from "../../../core/logger";
import { resolveStoredPrograms } from "../acp/agentPrograms";
import { readWorkerFolder, type WorkerFolder } from "../acp/workerFolder";
import {
  AgentSession,
  MODEL_CATEGORY,
  type AgentSessionDeps,
  type AgentSessionSnapshot,
  type AgentSessionStatus,
} from "../acp/agentSession";
import {
  dismissAgentSessionToast,
  isViewingAgentSession,
  notifyAgentSession,
} from "../runtime/agentSessionNotifications";
import { splitAddedByRim } from "../runtime/addedByRim";
import { useShellStore } from "../../../shell/state/useShellStore";
import { useProjectsStore } from "../../projects/state/useProjectsStore";
import {
  disconnectProjectIdentity,
  ensureProjectIdentity,
  makeLeadIdentity,
  makeWorkerIdentity,
  revokeLeadIdentity,
  revokeWorkerIdentity,
} from "../../projects/runtime/projectIdentity";
import { tellLeadHeld } from "./leadSessions";
import {
  cleanKnownModels,
  useAgentProgramsStore,
  type AgentProgramProfile,
  type PreferredModel,
} from "./useAgentProgramsStore";
import { useSessionPageStore, type SessionPage } from "./useSessionPageStore";
import { useStartAgentSessionStore } from "./useStartAgentSessionStore";
import { useTranscriptFoldStore } from "./useTranscriptFoldStore";

/** The folder made for a lead: its git worktrees, the branch it works on and where each started. */
export type LeadFolder = WorkerFolder;

/** A session's place in one of a project's agent teams. */
export type SessionTeam =
  | {
      role: "lead";
      /** The id of the team it leads. */
      teamId: string;
      /** The folder made for it, or `null` for a lead that works in the project's own folder. */
      folder: LeadFolder | null;
    }
  | {
      role: "worker";
      /** The id of the team it works in. */
      teamId: string;
      /** The session key of the lead that started it, the only lead that reaches it. */
      leadKey: string;
      /** The git branch it works on. */
      branch: string;
      /** The git worktree it works in, a full path. */
      worktree: string;
      /** The repositories, by folder name, it has worktrees of; none when it has one worktree. */
      repos?: string[];
      /** The lead's name, as its prompts are marked. */
      leadName: string;
    };

/**
 * A session the person had with an agent program: what RIM keeps of it once it stops, so it can
 * be listed and opened again. Never any of its transcript.
 */
export interface RecentAgentSession {
  /** RIM's own key for the session. */
  key: string;
  profileId: string;
  /** What the person called the agent when the session ran. */
  agentName: string;
  /** The session's folder, a full path. */
  cwd: string;
  /** The agent's id for the session, which `session/load` takes. */
  acpSessionId: string;
  /** The agent's title for it, else the person's first prompt shortened, or `null` before either. */
  title: string | null;
  /** The name the person gave it, which is shown in place of `title`, or `null` for none. */
  customTitle: string | null;
  /** When it started, ISO 8601. */
  startedAt: string;
  /** When it last started or ended a turn, waited, or ended, ISO 8601. */
  lastActivityAt: string;
  /** Whether the agent offered to open earlier sessions again when this one ran. */
  canReopen: boolean;
  /** The project the session belongs to, or `null` outside projects. */
  projectId: string | null;
  /** Its place in the project's agent team as a lead, or `null`; a team's worker has no entry. */
  team: SessionTeam | null;
}

/** The most sessions the recent list keeps for each project, and for the ones outside projects. */
export const RECENT_SESSIONS_LIMIT = 20;

/** The longest title taken from the person's first prompt. */
export const PROMPT_TITLE_LENGTH = 80;

/** The longest title taken from the agent, and the longest name the person gives a session. */
export const AGENT_TITLE_LENGTH = 120;

/** The statuses of a session whose program is still running. */
const LIVE_STATUSES: ReadonlySet<AgentSessionStatus> = new Set([
  "starting",
  "ready",
  "working",
  "waiting",
]);

/** Whether a session's program is still running. */
export function isLiveStatus(status: AgentSessionStatus): boolean {
  return LIVE_STATUSES.has(status);
}

/** `text` on one line, cut to `length` characters with an ellipsis when longer. */
export function shortenTitle(text: string, length: number = PROMPT_TITLE_LENGTH): string {
  const line = text.replace(/\s+/gu, " ").trim();
  return line.length > length ? `${line.slice(0, length - 1)}…` : line;
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

/** The title shown for a session: the name the person gave it, else its own title, else `null`. */
export function shownTitle(
  entry: Pick<RecentAgentSession, "title" | "customTitle">,
): string | null {
  return entry.customTitle ?? entry.title;
}

/**
 * A name the person typed, cleaned for storing.
 *
 * @returns The name on one line, without control characters and cut to {@link AGENT_TITLE_LENGTH}
 *   characters, or `null` when nothing is left.
 */
function cleanCustomTitle(text: string): string | null {
  const clean = text
    .replace(/\s+/gu, " ")
    .replace(/\p{Cc}/gu, "")
    .trim()
    .slice(0, AGENT_TITLE_LENGTH)
    .trim();
  return clean === "" ? null : clean;
}

/** The group an entry counts in for the limit: its project, or `""` outside projects. */
function groupOf(entry: RecentAgentSession): string {
  return entry.projectId ?? "";
}

/** The role a stored team place names, whether or not the place is well formed. */
function storedRole(value: unknown): unknown {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>).role
    : undefined;
}

/**
 * A stored lead's team place, or `null` when it is not a lead's or has no team id. A folder that is
 * missing or not well formed reads as `null`. A worker is never stored.
 */
function storedTeam(value: unknown): SessionTeam | null {
  if (storedRole(value) !== "lead") return null;
  const { teamId, folder } = value as Record<string, unknown>;
  return isString(teamId) && teamId !== ""
    ? { role: "lead", teamId, folder: readWorkerFolder(folder) }
    : null;
}

/** A stored custom name when it is a trimmed, non-empty string within the limit, else `null`. */
function storedCustomTitle(value: unknown): string | null {
  if (!isString(value)) return null;
  const trimmed = value.trim();
  return trimmed !== "" && trimmed.length <= AGENT_TITLE_LENGTH ? trimmed : null;
}

/**
 * Brings a stored recent list up to the current shape, leaving out entries that lack what one
 * needs and every entry of a team's worker, which is never kept, and keeping at most
 * {@link RECENT_SESSIONS_LIMIT} for each project and for the ones outside projects.
 *
 * @param persisted - What the storage held, of any version.
 * @returns The state with every entry in the current shape.
 */
export function migrateRecentSessions(persisted: unknown): { recent: RecentAgentSession[] } {
  const stored = (persisted as { recent?: unknown } | null | undefined)?.recent;
  if (!Array.isArray(stored)) return { recent: [] };
  const recent: RecentAgentSession[] = [];
  for (const item of stored as Partial<Record<keyof RecentAgentSession, unknown>>[]) {
    if (typeof item !== "object" || item === null) continue;
    const { key, profileId, agentName, cwd, acpSessionId, title, startedAt, lastActivityAt } = item;
    if (![key, profileId, agentName, cwd, acpSessionId, startedAt].every(isString)) continue;
    if (storedRole(item.team) === "worker") continue;
    recent.push({
      key: key as string,
      profileId: profileId as string,
      agentName: agentName as string,
      cwd: cwd as string,
      acpSessionId: acpSessionId as string,
      title: isString(title) && title !== "" ? title : null,
      customTitle: storedCustomTitle(item.customTitle),
      startedAt: startedAt as string,
      lastActivityAt: isString(lastActivityAt) ? lastActivityAt : (startedAt as string),
      canReopen: item.canReopen === true,
      projectId: isString(item.projectId) && item.projectId !== "" ? item.projectId : null,
      team: storedTeam(item.team),
    });
  }
  const counts = new Map<string, number>();
  const kept = [...recent]
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))
    .filter((entry) => {
      const count = (counts.get(groupOf(entry)) ?? 0) + 1;
      counts.set(groupOf(entry), count);
      return count <= RECENT_SESSIONS_LIMIT;
    });
  const keptKeys = new Set(kept.map((entry) => entry.key));
  return { recent: recent.filter((entry) => keptKeys.has(entry.key)) };
}

interface RecentSessionsState {
  /** The recent sessions, the latest activity first. */
  recent: RecentAgentSession[];
  /** Adds the entry, or changes the one with its key, and keeps the list within the limit. */
  upsert: (entry: RecentAgentSession) => void;
  /** Sets the custom name of the entry with `key`, or clears it with `null`. */
  setCustomTitle: (key: string, name: string | null) => void;
  /** Drops the entry with `key`. */
  remove: (key: string) => void;
}

/**
 * The newest first, without the oldest of each group past the limit that are not running now.
 */
function trimmed(recent: RecentAgentSession[]): RecentAgentSession[] {
  const sorted = [...recent].sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
  const running = useRunningAgentSessionsStore.getState().sessions;
  const counts = new Map<string, number>();
  return sorted.filter((entry) => {
    const group = groupOf(entry);
    const count = (counts.get(group) ?? 0) + 1;
    counts.set(group, count);
    const live = running[entry.key];
    return count <= RECENT_SESSIONS_LIMIT || (live !== undefined && isLiveStatus(live.status));
  });
}

/** The recent agent sessions for this account on this device, sealed under the account vault. */
export const useAgentSessionsStore = create<RecentSessionsState>()(
  persist(
    (set) => ({
      recent: [],
      upsert: (entry) =>
        set((state) => ({
          recent: trimmed([...state.recent.filter((item) => item.key !== entry.key), entry]),
        })),
      setCustomTitle: (key, customTitle) =>
        set((state) => ({
          recent: state.recent.map((item) => (item.key === key ? { ...item, customTitle } : item)),
        })),
      remove: (key) =>
        set((state) => ({ recent: state.recent.filter((item) => item.key !== key) })),
    }),
    {
      name: "rim-agent-sessions",
      storage: createJSONStorage(() => sealedStateStorage),
      skipHydration: true,
      version: 0,
      partialize: (state) => ({ recent: state.recent }),
      migrate: (persisted) => migrateRecentSessions(persisted) as RecentSessionsState,
      merge: (persisted, current) => ({ ...current, ...migrateRecentSessions(persisted) }),
    },
  ),
);
registerSealedStore(useAgentSessionsStore);
// Hydrates at once as well, for when this module loads after the vault was unlocked.
void useAgentSessionsStore.persist.rehydrate();

interface RunningSessionsState {
  /** The sessions started since the app opened, by key, ended ones too; never stored. */
  sessions: Record<string, AgentSession>;
  /** The session whose Stop waits for the person to confirm it, or `null`. */
  stopConfirmKey: string | null;
  /** The session whose composer takes focus once it is ready, or `null`. */
  focusComposerKey: string | null;
  /** Text to put in a session's composer, by key, taken once by the composer; never stored. */
  fillComposer: Record<string, string>;
  /**
   * The leads, by session key, whose team's instructions have not been sent: the text changed for
   * that lead, or `null` for the team's own; never stored.
   */
  leadInstructions: Record<string, string | null>;
  /**
   * The sessions that finished a turn or started waiting since the person last had their page
   * open, by key; never stored.
   */
  unseen: Record<string, true>;
  /** The project of each session in memory that has one, by key; never stored. */
  projectIds: Record<string, string>;
  /** The team place of each session in memory that has one, by key; never stored. */
  teams: Record<string, SessionTeam>;
  /** The session whose page shows its rename field, or `null`; never stored. */
  renameKey: string | null;
}

/** The agent sessions in memory while the app runs, with their transcripts. */
export const useRunningAgentSessionsStore = create<RunningSessionsState>(() => ({
  sessions: {},
  stopConfirmKey: null,
  focusComposerKey: null,
  fillComposer: {},
  leadInstructions: {},
  unseen: {},
  projectIds: {},
  teams: {},
  renameKey: null,
}));

/**
 * Notes that the lead with `key` has its team's instructions still to be sent.
 *
 * @param changed - The text changed for this lead, `null` for the team's own, or `undefined` when
 *   nothing waits to be sent.
 */
export function setLeadInstructions(key: string, changed: string | null | undefined): void {
  useRunningAgentSessionsStore.setState((state) => {
    const { [key]: _before, ...others } = state.leadInstructions;
    return { leadInstructions: changed === undefined ? others : { ...others, [key]: changed } };
  });
}

/**
 * Keeps what the page of the session with `key` shows, while that session is in memory: a write
 * for a session closed or signed out meanwhile is dropped.
 */
export function keepSessionPage(key: string, patch: Partial<SessionPage>): void {
  if (!useRunningAgentSessionsStore.getState().sessions[key]) return;
  useSessionPageStore.getState().keep(key, patch);
}

/** Marks the session with `key` as having something the person has not seen. */
function markUnseen(key: string): void {
  if (isViewingAgentSession(key)) return;
  if (useRunningAgentSessionsStore.getState().unseen[key]) return;
  useRunningAgentSessionsStore.setState((state) => ({ unseen: { ...state.unseen, [key]: true } }));
}

/**
 * Notes that the person has the page of the session with `key` open: it is no longer unseen, and
 * its toast goes away.
 */
export function markAgentSessionSeen(key: string): void {
  dismissAgentSessionToast(key);
  if (!useRunningAgentSessionsStore.getState().unseen[key]) return;
  useRunningAgentSessionsStore.setState((state) => {
    const { [key]: _seen, ...unseen } = state.unseen;
    return { unseen };
  });
}

/** What a session reaches outside itself; tests replace these. */
let sessionDeps: Partial<AgentSessionDeps> = {};

/** Replaces what new sessions reach outside themselves, for tests. */
export function setAgentSessionDepsForTests(deps: Partial<AgentSessionDeps>): void {
  sessionDeps = deps;
}

/** Keeps the models a program's session offered, for the project form to list. */
function keepModels(
  profileId: string,
  configId: string | null,
  options: { value: string; name: string }[],
  current: string | null,
): void {
  const programs = useAgentProgramsStore.getState();
  if (!programs.profiles.some((profile) => profile.id === profileId)) return;
  const known = cleanKnownModels(configId, options, new Date().toISOString(), current);
  if (known !== null) programs.update(profileId, { knownModels: known });
}

/** A session that reports the models it is offered, with what tests replaced. */
function newSession(): AgentSession {
  return new AgentSession({ modelsOffered: keepModels, ...sessionDeps });
}

/**
 * The title a session has now: the agent's, else the sender's own words of the first prompt,
 * shortened.
 */
function titleOf(snapshot: AgentSessionSnapshot, before: string | null): string | null {
  if (snapshot.title !== null) return shortenTitle(snapshot.title, AGENT_TITLE_LENGTH);
  if (before !== null) return before;
  const first = snapshot.transcript.find((item) => item.kind === "user");
  if (first?.kind !== "user") return null;
  const { own } = splitAddedByRim(first.text);
  return own.trim() !== "" ? shortenTitle(own) : null;
}

/** Whether the change from `before` to `after` is activity the recent list records. */
function isActivity(before: AgentSessionSnapshot, after: AgentSessionSnapshot): boolean {
  return before.status !== after.status;
}

/**
 * Whether the session can be opened again later: the agent can load sessions, and something was
 * sent in it, since an agent keeps a session only from its first prompt.
 */
function canReopenNow(after: AgentSessionSnapshot, entry: RecentAgentSession | undefined): boolean {
  const loads = after.agent?.agentCapabilities.loadSession ?? entry?.canReopen ?? false;
  const kept = entry?.canReopen === true || after.transcript.some((item) => item.kind === "user");
  return loads && kept;
}

/** The team place of the session with `key`: the one in memory first, then its recent entry. */
export function teamOfSession(key: string): SessionTeam | null {
  return (
    useRunningAgentSessionsStore.getState().teams[key] ??
    useAgentSessionsStore.getState().recent.find((item) => item.key === key)?.team ??
    null
  );
}

/**
 * Follows a session: keeps its recent entry up to date once the agent opened it, shows a hidden
 * list of background work again once it is empty, for what runs there next, and raises a
 * notification when it starts waiting for the person or a turn ends. A team's worker has no recent
 * entry, and raises no notification when a turn ends, since its lead takes that. When a team's
 * lead ends, the workers it started are stopped and forgotten, and its identity is disconnected, as
 * a worker's is when that worker ends. A session no longer in memory, one closed, replaced or left
 * at sign-out, changes nothing.
 */
function follow(key: string, session: AgentSession, startedAt: string): void {
  let before = session.getSnapshot();
  session.subscribe(() => {
    if (agentSessionOf(key) !== session) return;
    const after = session.getSnapshot();
    const previous = before;
    before = after;
    const running = useRunningAgentSessionsStore.getState();
    const teamPlace = running.teams[key];
    if (
      after.background.length === 0 &&
      useSessionPageStore.getState().pages[key]?.backgroundHidden
    ) {
      keepSessionPage(key, { backgroundHidden: false });
    }
    if (isLiveStatus(previous.status) && !isLiveStatus(after.status)) {
      // Nothing is left to confirm, and the question must not show again when it is reopened.
      if (running.stopConfirmKey === key) {
        useRunningAgentSessionsStore.setState({ stopConfirmKey: null });
      }
      if (teamPlace?.role === "lead") {
        void endLeadWorkers(key);
        revokeLeadIdentity(key);
      } else if (teamPlace?.role === "worker") {
        revokeWorkerIdentity(key);
      }
    }
    if (
      teamPlace?.role !== "worker" &&
      after.sessionId !== null &&
      after.profileId !== null &&
      after.cwd !== null
    ) {
      const store = useAgentSessionsStore.getState();
      const entry = store.recent.find((item) => item.key === key);
      const title = titleOf(after, entry?.title ?? null);
      const changed =
        !entry ||
        entry.acpSessionId !== after.sessionId ||
        entry.title !== title ||
        isActivity(previous, after) ||
        (after.agent !== null && previous.agent === null);
      if (changed) {
        store.upsert({
          key,
          profileId: after.profileId,
          agentName: after.name,
          cwd: after.cwd,
          acpSessionId: after.sessionId,
          title,
          customTitle: entry?.customTitle ?? startNames.get(key) ?? null,
          startedAt: entry?.startedAt ?? startedAt,
          lastActivityAt:
            entry && !isActivity(previous, after) ? entry.lastActivityAt : new Date().toISOString(),
          canReopen: canReopenNow(after, entry),
          projectId:
            entry?.projectId ?? useRunningAgentSessionsStore.getState().projectIds[key] ?? null,
          team: entry?.team ?? useRunningAgentSessionsStore.getState().teams[key] ?? null,
        });
        // The entry now holds the start name; a later rename or clearing must not bring it back.
        startNames.delete(key);
      }
    }
    const current = useAgentSessionsStore.getState().recent.find((item) => item.key === key);
    const title = current ? shownTitle(current) : null;
    if (previous.status !== "waiting" && after.status === "waiting") {
      markUnseen(key);
      notifyAgentSession({ kind: "waiting", key, agentName: after.name, title: title ?? null });
    } else if (
      (previous.status === "working" || previous.status === "waiting") &&
      after.status === "ready" &&
      teamOfSession(key)?.role !== "worker"
    ) {
      // Queued messages start the next turn at once; only a session left ready has finished.
      queueMicrotask(() => {
        if (session.getSnapshot().status !== "ready" || agentSessionOf(key) !== session) return;
        markUnseen(key);
        notifyAgentSession({ kind: "finished", key, agentName: after.name, title: title ?? null });
      });
    }
  });
}

/** Names given in the start dialog, by session key, until the session's entry is made. */
const startNames = new Map<string, string>();

/**
 * The title of a session in memory that has no recent entry, such as a team's worker: the agent's
 * own title once it has a non-blank one, else the name it was started with.
 *
 * @param key - The session's key.
 * @returns The title, or `null` when the session has neither.
 */
export function liveSessionTitle(key: string): string | null {
  const title = useRunningAgentSessionsStore.getState().sessions[key]?.getSnapshot().title;
  if (title !== undefined && title !== null && title.trim() !== "") {
    return shortenTitle(title, AGENT_TITLE_LENGTH);
  }
  return startNames.get(key) ?? null;
}

/**
 * Puts `session` in memory under `key`, replacing an ended one there, and follows it. What the
 * ended one's page kept stays, but for its scroll position, which means nothing in the new one's
 * transcript.
 *
 * @param projectId - The project the session belongs to, or `null`.
 * @param team - Its place in the project's agent team, or `null`.
 */
function hold(
  key: string,
  session: AgentSession,
  startedAt: string,
  projectId: string | null,
  team: SessionTeam | null,
): void {
  useRunningAgentSessionsStore.setState((state) => {
    const { [key]: _before, ...others } = state.projectIds;
    const { [key]: _team, ...otherTeams } = state.teams;
    return {
      sessions: { ...state.sessions, [key]: session },
      projectIds: projectId === null ? others : { ...others, [key]: projectId },
      teams: team === null ? otherTeams : { ...otherTeams, [key]: team },
    };
  });
  if (useSessionPageStore.getState().pages[key]) keepSessionPage(key, { scroll: null });
  follow(key, session, startedAt);
  if (team?.role === "lead") tellLeadHeld(key, session);
}

/**
 * The name a lead's or a worker's identity is made with: the one the session was started with, else
 * its recent entry's title, or `null` before it has either.
 */
function identityTitle(key: string): string | null {
  const entry = useAgentSessionsStore.getState().recent.find((item) => item.key === key);
  return startNames.get(key) ?? (entry ? shownTitle(entry) : null);
}

/**
 * Starts `session`, first finding the full path of a stored profile that has none, so a session
 * started before Settings > Agents looked it up still starts the program that was allowed. A
 * session in a project reads RIM with the program's identity in that project, and with none at
 * all when the project is gone; never with the program's own. A team's lead or worker reads with an
 * identity made for this run alone instead, or with none at all when it can't be made, disconnected
 * when the session ended meanwhile. A new session of the project's own program uses the project's
 * model, if it has one, instead of the program's remembered model; a model given in `options` comes
 * before both.
 *
 * @param key - The session's key.
 * @param projectId - The project the session belongs to, or `null`.
 * @param reopen - The agent's id of the session to open again, or `undefined` for a new one.
 * @param options - Its place in the project's agent team, and the model a worker starts with.
 */
async function begin(
  key: string,
  session: AgentSession,
  profile: AgentProgramProfile,
  cwd: string,
  projectId: string | null,
  reopen: string | undefined,
  options: SessionStartOptions,
): Promise<void> {
  let current = profile;
  if (current.resolvedProgram === null) {
    await resolveStoredPrograms().catch((error: unknown) => {
      logger.warn("[RIM:agents] could not look up the allowed agent programs", error);
    });
    current =
      useAgentProgramsStore.getState().profiles.find((item) => item.id === profile.id) ?? profile;
  }
  if (session.status !== "starting") return;
  if (projectId === null) {
    await session.start({ profile: current, cwd, reopen });
    return;
  }
  const project = useProjectsStore.getState().projects.find((item) => item.id === projectId);
  const model =
    options.model ??
    (project?.local.profileId === current.id ? (project.local.model ?? null) : null);
  const { team } = options;
  const identity = await (
    team === null
      ? ensureProjectIdentity(projectId, current)
      : team.role === "lead"
        ? makeLeadIdentity(projectId, team.teamId, key, current, identityTitle(key))
        : makeWorkerIdentity(projectId, key, current, identityTitle(key))
  ).catch(() => {
    logger.warn("[RIM:agents] could not make the program's identity in the project");
    return null;
  });
  if (session.status !== "starting") {
    if (team !== null && identity !== null) disconnectProjectIdentity(identity.agentId);
    return;
  }
  await session.start({
    profile: current,
    cwd,
    reopen,
    identity: identity === null ? "none" : identity,
    projectSession: true,
    model,
  });
  const { ownRimConnectionsOff, claudeSettingsReadable } = session.getSnapshot();
  if (ownRimConnectionsOff !== null && claudeSettingsReadable !== null) {
    useProjectsStore.getState().noteOwnRimConnections(projectId, current.id, {
      names: ownRimConnectionsOff,
      readable: claudeSettingsReadable,
    });
  }
}

/** What a session starts with beyond its program, folder and project. */
export interface SessionStartOptions {
  /** Its place in the project's agent team, or `null`. */
  team: SessionTeam | null;
  /** The model a worker starts with, before the project's and the program's remembered one. */
  model?: PreferredModel | null;
}

/**
 * Starts a session with `profile` in `cwd`, in the project `projectId` when there is one.
 *
 * @param name - A name the person gave it, which its entry takes once the agent opens it.
 * @param options - Its place in the project's agent team, and the model a worker starts with.
 * @returns The session's key, at once; the session reports its start in its own snapshot.
 */
export function startAgentSession(
  profile: AgentProgramProfile,
  cwd: string,
  projectId: string | null = null,
  name = "",
  options: SessionStartOptions = { team: null },
): string {
  const key = crypto.randomUUID();
  const cleaned = cleanCustomTitle(name);
  if (cleaned !== null) startNames.set(key, cleaned);
  const session = newSession();
  hold(key, session, new Date().toISOString(), projectId, options.team);
  // A worker is started by its lead, so it doesn't take the person's composer focus.
  if (options.team?.role !== "worker") {
    useRunningAgentSessionsStore.setState({ focusComposerKey: key });
  }
  void begin(key, session, profile, cwd, projectId, undefined, options);
  return key;
}

/** Why a recent session was not opened again. */
export type ReopenRefusal = "profile_gone" | "cannot_reopen" | "running" | "unknown";

/**
 * Opens a recent session again in a new run of its agent program, which replays it.
 *
 * @returns `null` once the new run is starting, or why it was not started.
 */
export function reopenAgentSession(key: string): ReopenRefusal | null {
  const entry = useAgentSessionsStore.getState().recent.find((item) => item.key === key);
  if (!entry) return "unknown";
  const current = useRunningAgentSessionsStore.getState().sessions[key];
  if (current && isLiveStatus(current.status)) return "running";
  if (!entry.canReopen) return "cannot_reopen";
  const profile = useAgentProgramsStore
    .getState()
    .profiles.find((candidate) => candidate.id === entry.profileId);
  if (!profile) return "profile_gone";
  const team = entry.team ?? useRunningAgentSessionsStore.getState().teams[key] ?? null;
  const session = newSession();
  hold(key, session, entry.startedAt, entry.projectId, team);
  useRunningAgentSessionsStore.setState({ focusComposerKey: key });
  void begin(key, session, profile, entry.cwd, entry.projectId, entry.acpSessionId, { team }).then(
    () => {
      if (!session.wasGone()) return;
      // The agent has no record of it, so it is no longer offered to reopen.
      const store = useAgentSessionsStore.getState();
      const now = store.recent.find((item) => item.key === key);
      if (now) store.upsert({ ...now, canReopen: false });
    },
  );
  return null;
}

/** Why a session was not started again after signing in. */
export type RetryRefusal = "profile_gone" | "unknown";

/**
 * Starts a session again in a new run of its agent program, in the same folder, after the
 * person signed in: the old run is stopped first, and the prompt the agent refused for want of
 * signing in is sent again once the new session is ready. It keeps its key, so its page stays
 * open. A team's worker is never retried: its lead starts another.
 *
 * @returns `null` once the new run is starting, or why it was not started.
 */
export async function retryAgentSession(key: string): Promise<RetryRefusal | null> {
  const current = agentSessionOf(key);
  if (!current) return "unknown";
  if (useRunningAgentSessionsStore.getState().teams[key]?.role === "worker") return "unknown";
  const { profileId, cwd, retryPrompt } = current.getSnapshot();
  if (cwd === null) return "unknown";
  const profile = useAgentProgramsStore
    .getState()
    .profiles.find((candidate) => candidate.id === profileId);
  if (!profile) return "profile_gone";
  await current.stop().catch((error: unknown) => {
    logger.warn("[RIM:agents] could not stop an agent session", error);
  });
  // Signed out or closed while the old run stopped.
  if (agentSessionOf(key) !== current) return "unknown";
  const entry = useAgentSessionsStore.getState().recent.find((item) => item.key === key);
  const running = useRunningAgentSessionsStore.getState();
  const projectId = entry?.projectId ?? running.projectIds[key] ?? null;
  const team = entry?.team ?? running.teams[key] ?? null;
  const session = newSession();
  hold(key, session, entry?.startedAt ?? new Date().toISOString(), projectId, team);
  useRunningAgentSessionsStore.setState({ focusComposerKey: key });
  void begin(key, session, profile, cwd, projectId, undefined, { team }).then(() => {
    if (retryPrompt === null || session.status !== "ready") return;
    session.prompt(retryPrompt.text, retryPrompt.context).catch((error: unknown) => {
      logger.warn("[RIM:agents] could not send the prompt again", error);
    });
  });
  return null;
}

/** The project of the session with `key`: the one in memory first, then its recent entry. */
export function projectOfSession(key: string): string | null {
  return (
    useRunningAgentSessionsStore.getState().projectIds[key] ??
    useAgentSessionsStore.getState().recent.find((item) => item.key === key)?.projectId ??
    null
  );
}

/** The session in memory under `key`, if any. */
export function agentSessionOf(key: string): AgentSession | undefined {
  return useRunningAgentSessionsStore.getState().sessions[key];
}

/** Keeps `profileId`'s remembered model, which its next sessions switch to. */
function rememberModel(profileId: string | null, configId: string | null, value: string): void {
  if (profileId === null) return;
  const programs = useAgentProgramsStore.getState();
  if (!programs.profiles.some((profile) => profile.id === profileId)) return;
  programs.update(profileId, { preferredModel: { configId, value } });
}

/**
 * Sets one of the agent's config options in the session with `key`, as the person chose it in
 * the session's header. A model option is remembered for the agent program's next sessions.
 *
 * @returns Whether the agent took it; when it did not, the session says why.
 */
export async function chooseAgentSessionOption(
  key: string,
  configId: string,
  value: string,
): Promise<boolean> {
  const session = agentSessionOf(key);
  if (!session) return false;
  const { configOptions, profileId } = session.getSnapshot();
  const option = configOptions.find((item) => item.id === configId);
  const changed = await session.setConfigOption(configId, value);
  if (changed && option?.category === MODEL_CATEGORY) rememberModel(profileId, configId, value);
  return changed;
}

/**
 * Switches the session with `key` to a model of the agent's older model list, as the person
 * chose it, and remembers it for the agent program's next sessions.
 *
 * @returns Whether the agent took it; when it did not, the session says why.
 */
export async function chooseAgentSessionModel(key: string, modelId: string): Promise<boolean> {
  const session = agentSessionOf(key);
  if (!session) return false;
  const changed = await session.setModel(modelId);
  if (changed) rememberModel(session.getSnapshot().profileId, null, modelId);
  return changed;
}

/** Stops the session's program; nothing when it is not running. */
export async function stopAgentSession(key: string): Promise<void> {
  const { stopConfirmKey } = useRunningAgentSessionsStore.getState();
  if (stopConfirmKey === key) useRunningAgentSessionsStore.setState({ stopConfirmKey: null });
  await agentSessionOf(key)?.stop();
}

/** Whether a worker the lead with `key` started is live. */
function hasLiveWorker(key: string): boolean {
  const { sessions, teams } = useRunningAgentSessionsStore.getState();
  return Object.entries(teams).some(
    ([worker, team]) =>
      team.role === "worker" &&
      team.leadKey === key &&
      sessions[worker] !== undefined &&
      isLiveStatus(sessions[worker].status),
  );
}

/**
 * Stops the session, or asks the person first while a turn or something in the background is
 * running or, for a team's lead, while a worker it started is live.
 *
 * @returns Whether the session was running.
 */
export function requestStopAgentSession(key: string): boolean {
  const session = agentSessionOf(key);
  if (!session || !isLiveStatus(session.status)) return false;
  const inTurn = session.status === "working" || session.status === "waiting";
  if (inTurn || session.getSnapshot().background.length > 0 || hasLiveWorker(key)) {
    useRunningAgentSessionsStore.setState({ stopConfirmKey: key });
  } else {
    void stopAgentSession(key);
  }
  return true;
}

/** Asks the person whether to stop the session, in any live status; nothing when it isn't running. */
export function askToStopAgentSession(key: string): void {
  const session = agentSessionOf(key);
  if (!session || !isLiveStatus(session.status)) return;
  useRunningAgentSessionsStore.setState({ stopConfirmKey: key });
}

/**
 * Gives the session with `key` a name of the person's own, shown in place of the agent's title.
 * The name is cut to one line without control characters; an empty one restores the agent's title.
 * It changes the recent entry only, so it works for running and stopped sessions alike.
 */
export function renameAgentSession(key: string, name: string): void {
  useAgentSessionsStore.getState().setCustomTitle(key, cleanCustomTitle(name));
}

/** Asks the page of the session with `key` to show its rename field. */
export function requestRenameAgentSession(key: string): void {
  useRunningAgentSessionsStore.setState({ renameKey: key });
}

/** Hides the rename field of the session page. */
export function endRenameAgentSession(): void {
  useRunningAgentSessionsStore.setState({ renameKey: null });
}

/** Forgets a session that is no longer running, with its transcript; its recent entry stays. */
export function dismissAgentSession(key: string): void {
  const session = agentSessionOf(key);
  if (!session || isLiveStatus(session.status)) return;
  useRunningAgentSessionsStore.setState((state) => {
    const { [key]: _gone, ...sessions } = state.sessions;
    const { [key]: _seen, ...unseen } = state.unseen;
    const { [key]: _project, ...projectIds } = state.projectIds;
    const { [key]: _team, ...teams } = state.teams;
    const { [key]: _waiting, ...leadInstructions } = state.leadInstructions;
    return { sessions, unseen, projectIds, teams, leadInstructions };
  });
  useSessionPageStore.getState().forget([key]);
  useShellStore.getState().forgetSessionVisits([key]);
}

/** Listeners told the keys of the worker sessions {@link endLeadWorkers} forgot. */
const workersForgottenListeners = new Set<(keys: string[]) => void>();

/**
 * Tells `listener` the keys of the worker sessions forgotten when their lead ends.
 *
 * @returns A function that stops telling it.
 */
export function onWorkersForgotten(listener: (keys: string[]) => void): () => void {
  workersForgottenListeners.add(listener);
  return () => {
    workersForgottenListeners.delete(listener);
  };
}

/** Listeners told the keys of the worker sessions {@link endLeadWorkers} is about to stop. */
const workersEndingListeners = new Set<(keys: string[]) => void>();

/**
 * Tells `listener` the keys of a lead's worker sessions when it ends, before they are stopped and
 * forgotten.
 *
 * @returns A function that stops telling it.
 */
export function onWorkersEnding(listener: (keys: string[]) => void): () => void {
  workersEndingListeners.add(listener);
  return () => {
    workersEndingListeners.delete(listener);
  };
}

/** The keys of the worker sessions forgotten when their lead ended, in this run of the app. */
const workersEndedWithLead = new Set<string>();

/** Whether the session with `key` was a team's worker, forgotten when its lead ended. */
export function endedWithLead(key: string): boolean {
  return workersEndedWithLead.has(key);
}

/** Stops the live workers the lead with `leadKey` started, and forgets every worker of that lead. */
export async function endLeadWorkers(leadKey: string): Promise<void> {
  const { sessions, teams } = useRunningAgentSessionsStore.getState();
  const keys = Object.keys(teams).filter((key) => {
    const team = teams[key];
    return team.role === "worker" && team.leadKey === leadKey;
  });
  if (keys.length === 0) return;
  for (const listener of [...workersEndingListeners]) listener(keys);
  await Promise.all(
    keys.flatMap((key) => {
      const session = sessions[key];
      if (!session || !isLiveStatus(session.status)) return [];
      return [
        session.stop().catch((error: unknown) => {
          logger.warn("[RIM:agents] could not stop a worker", error);
        }),
      ];
    }),
  );
  // A program that could not be stopped reports no end, and its session is forgotten all the same.
  for (const key of keys) revokeWorkerIdentity(key);
  const gone = new Set(keys);
  const without = <T>(record: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(record).filter(([key]) => !gone.has(key)));
  const clear = (key: string | null): string | null => (key !== null && gone.has(key) ? null : key);
  for (const key of keys) workersEndedWithLead.add(key);
  useRunningAgentSessionsStore.setState((state) => ({
    sessions: without(state.sessions),
    projectIds: without(state.projectIds),
    teams: without(state.teams),
    leadInstructions: without(state.leadInstructions),
    unseen: without(state.unseen),
    focusComposerKey: clear(state.focusComposerKey),
    stopConfirmKey: clear(state.stopConfirmKey),
    renameKey: clear(state.renameKey),
  }));
  useSessionPageStore.getState().forget(keys);
  useShellStore.getState().forgetSessionVisits(keys);
  for (const key of keys) startNames.delete(key);
  for (const listener of [...workersForgottenListeners]) listener(keys);
}

/** Drops a recent session from the list, and its transcript when it is not running. */
export function removeRecentAgentSession(key: string): void {
  dismissAgentSession(key);
  const session = agentSessionOf(key);
  if (!session || !isLiveStatus(session.status)) {
    useShellStore.getState().forgetSessionVisits([key]);
  }
  useAgentSessionsStore.getState().remove(key);
}

/** Stops every running session and forgets them all. */
export async function stopAllAgentSessions(): Promise<void> {
  const sessions = Object.values(useRunningAgentSessionsStore.getState().sessions);
  useRunningAgentSessionsStore.setState({
    sessions: {},
    stopConfirmKey: null,
    focusComposerKey: null,
    fillComposer: {},
    leadInstructions: {},
    unseen: {},
    projectIds: {},
    teams: {},
    renameKey: null,
  });
  useSessionPageStore.getState().clear();
  useTranscriptFoldStore.getState().clear();
  useStartAgentSessionStore.getState().close();
  await Promise.all(
    sessions.map((session) =>
      session.stop().catch((error: unknown) => {
        logger.warn("[RIM:agents] could not stop an agent session", error);
      }),
    ),
  );
}

// The sessions belong to the account signed in: they stop when it signs out or another signs in.
onVaultLock(() => {
  void stopAllAgentSessions();
});
