/**
 * Brief me: a new session of the project's agent program is asked the project's brief prompt,
 * with the last handoff note and the new messages of the project's channels read as the project's
 * identity, and its answer is kept as the project's brief. Only the person's own click sends it.
 */

import { isVaultUnlocked } from "../../../core/accountVault/accountVault";
import { detectPlatform } from "../../../core/runtime/runtime";
import { useShellStore } from "../../../shell/state/useShellStore";
import { toast } from "../../../shared/toast";
import { isFullPath } from "../../agents/acp/agentPrograms";
import { DESKTOP_ONLY_MESSAGE } from "../../agents/acp/agentRunner";
import type { AgentSession, AgentSessionStatus } from "../../agents/acp/agentSession";
import {
  agentSessionOf,
  startAgentSession,
  useRunningAgentSessionsStore,
} from "../../agents/state/useAgentSessionsStore";
import { useAgentProgramsStore } from "../../agents/state/useAgentProgramsStore";
import { useConnectedAgentsStore } from "../../agents/state/useConnectedAgentsStore";
import { useStartAgentSessionStore } from "../../agents/state/useStartAgentSessionStore";
import {
  BRIEF_MESSAGES_LIMIT,
  appBriefSources,
  briefPromptBlocks,
  briefSince,
  gatherBriefMessages,
  type BriefSources,
} from "./briefContext";
import { ensureProjectIdentity } from "./projectIdentity";
import {
  briefRunning,
  clearRunningBrief,
  setRunningBrief,
  updateRunningBrief,
  useBriefStore,
} from "../state/useBriefStore";
import {
  BRIEF_LENGTH,
  DEFAULT_BRIEF_PROMPT,
  useProjectsStore,
  type Project,
} from "../state/useProjectsStore";
import { agentAnswerText } from "../state/useWrapUpStore";

/** What the chip of a brief's prompt says in the session. */
export const BRIEF_LABEL = "Brief";

/** Why a brief failed when its session did not start and said nothing of why. */
export const BRIEF_NOT_STARTED = "The session didn't start.";

/** Why a brief failed when reading was turned off before it was sent. */
export const BRIEF_READS_OFF = "Reading was turned off for this project, so nothing was sent.";

/** Why a brief failed when the project's identity for the program could not be had. */
export const BRIEF_NO_IDENTITY = "RIM couldn't connect the program's identity in this project.";

/** Why a brief failed when the project's channels could not be read at all. */
export const BRIEF_NOT_READ = "RIM couldn't read the project's channels.";

/** Why a brief failed when the agent's turn ended without any text. */
export const BRIEF_EMPTY = "It gave no answer.";

/** What the brief command says off a project's page. */
export const OPEN_A_PROJECT = "Open a project to brief you on it";

/** Where the brief's messages are read from; tests replace it. */
let sources: BriefSources = appBriefSources;

/** Replaces where briefs read messages from, for tests; `null` puts the app's back. */
export function setBriefSourcesForTests(next: BriefSources | null): void {
  sources = next ?? appBriefSources;
}

function projectOf(projectId: string): Project | undefined {
  return useProjectsStore.getState().projects.find((project) => project.id === projectId);
}

/** The name of the project's model as its program listed it, as a field for a brief; empty when none is set. */
function modelNameOf(project: Project): { modelName?: string } {
  const { model, profileId } = project.local;
  if (model === null) return {};
  const profile = useAgentProgramsStore.getState().profiles.find((item) => item.id === profileId);
  const listed = profile?.knownModels?.options.find((item) => item.value === model.value);
  return { modelName: listed?.name ?? model.value };
}

/** The project's agent program and folder, when both are set and usable. */
function programAndFolder(project: Project) {
  const profile = useAgentProgramsStore
    .getState()
    .profiles.find((candidate) => candidate.id === project.local.profileId);
  const { folder } = project.local;
  return profile && folder !== null && isFullPath(folder) ? { profile, folder } : null;
}

/**
 * Starts a session in the project with its program and folder, or, without them, opens the start
 * dialog for the project.
 *
 * @param onStarted - Runs with the new session's key.
 */
function startProjectSession(
  project: Project,
  onStarted: (key: string, agentName: string) => void,
): void {
  const chosen = programAndFolder(project);
  if (chosen) {
    onStarted(startAgentSession(chosen.profile, chosen.folder, project.id), chosen.profile.name);
    return;
  }
  useStartAgentSessionStore.getState().showFor(
    {
      projectId: project.id,
      profileId: project.local.profileId,
      folder: project.local.folder,
    },
    (key) => onStarted(key, agentSessionOf(key)?.getSnapshot().name ?? ""),
  );
}

/** Waits until the session is no longer starting, and gives its status then. */
function settled(session: AgentSession): Promise<AgentSessionStatus> {
  return new Promise((resolve) => {
    let stop: (() => void) | null = null;
    let done = false;
    const check = () => {
      if (done || session.status === "starting") return;
      done = true;
      stop?.();
      resolve(session.status);
    };
    stop = session.subscribe(check);
    check();
  });
}

/** Whether the app can brief now; when it can't for want of the desktop app, says so. */
function canBrief(): boolean {
  if (detectPlatform() !== "desktop") {
    toast.info(DESKTOP_ONLY_MESSAGE);
    return false;
  }
  return isVaultUnlocked();
}

/**
 * Brief me for a project: asks first when its agents may not read, starts a session with its
 * program (or opens the start dialog when it has none), and once the session is ready sends the
 * brief prompt with the last note and the new messages. Nothing happens while a brief of the
 * project runs.
 */
export function briefMe(projectId: string): void {
  if (!canBrief()) return;
  const project = projectOf(projectId);
  if (!project || briefRunning(projectId)) return;
  if (!project.local.agentsRead) {
    useBriefStore.setState({ readsOffFor: projectId });
    return;
  }
  startProjectSession(project, (key, agentName) => void runBrief(projectId, key, agentName));
}

/** Lets the project's agents read its channels, then runs {@link briefMe}. */
export function turnOnReadsAndBriefMe(projectId: string): void {
  useBriefStore.setState({ readsOffFor: null });
  const project = projectOf(projectId);
  if (!project) return;
  const { about, local } = project;
  useProjectsStore.getState().change(projectId, {
    name: about.name,
    places: about.places,
    folder: local.folder,
    profileId: local.profileId,
    model: local.model,
    agentsRead: true,
  });
  briefMe(projectId);
}

/**
 * Asks the session `key` for the project's brief and keeps the answer. A session that fails to
 * start, a refused read of the whole project, a prompt that fails, is cancelled or gets no text
 * leaves the brief before as it is, and the running brief says it failed.
 *
 * @param agentName - The program's name as shown, or `""` before it is known.
 */
async function runBrief(projectId: string, key: string, agentName: string): Promise<void> {
  const session = agentSessionOf(key);
  if (!session || briefRunning(projectId)) return;
  const run = crypto.randomUUID();
  setRunningBrief({
    run,
    projectId,
    sessionKey: key,
    agentName: session.getSnapshot().name || agentName,
    state: "starting",
    error: null,
  });
  const fail = (error: string | null) => {
    updateRunningBrief(projectId, run, { state: "failed", error });
  };

  const status = await settled(session);
  const snapshot = session.getSnapshot();
  if (!updateRunningBrief(projectId, run, { agentName: snapshot.name || agentName })) return;
  if (status !== "ready") return fail(snapshot.error ?? BRIEF_NOT_STARTED);
  const project = projectOf(projectId);
  if (!project) return clearRunningBrief(projectId, run);
  if (!project.local.agentsRead) return fail(BRIEF_READS_OFF);
  const profile = useAgentProgramsStore
    .getState()
    .profiles.find((candidate) => candidate.id === snapshot.profileId);
  const identity = profile
    ? await ensureProjectIdentity(projectId, profile).catch(() => null)
    : null;
  const agent = useConnectedAgentsStore
    .getState()
    .agents.find((item) => item.id === identity?.agentId && item.projectId === projectId);
  if (!agent) return fail(BRIEF_NO_IDENTITY);

  if (!updateRunningBrief(projectId, run, { state: "reading" })) return;
  const askedAt = new Date().toISOString();
  const since = briefSince(project);
  let gathered: Awaited<ReturnType<typeof gatherBriefMessages>>;
  try {
    gathered = await gatherBriefMessages(project, agent, since, BRIEF_MESSAGES_LIMIT, sources);
  } catch {
    return fail(BRIEF_NOT_READ);
  }

  const current = projectOf(projectId);
  if (!current) return clearRunningBrief(projectId, run);
  if (!current.local.agentsRead) return fail(BRIEF_READS_OFF);
  if (!updateRunningBrief(projectId, run, { state: "answering" })) return;
  const { text, blocks } = briefPromptBlocks(
    current.local.briefPrompt ?? DEFAULT_BRIEF_PROMPT,
    current.local.notes[0] ?? null,
    gathered,
    since,
  );
  const start = session.transcript.length;
  let reason: Awaited<ReturnType<AgentSession["prompt"]>>;
  try {
    reason = await session.prompt(text, { label: BRIEF_LABEL, blocks, once: true });
  } catch (error) {
    return fail(error instanceof Error ? error.message : null);
  }
  if (useBriefStore.getState().briefs[projectId]?.run !== run || !isVaultUnlocked()) return;
  if (reason === null || reason === "cancelled" || reason === "refusal") return fail(null);
  const answer = agentAnswerText(session.transcript.slice(start)).trim();
  if (answer === "") return fail(BRIEF_EMPTY);
  useProjectsStore.getState().setBrief(projectId, {
    askedAt,
    readyAt: new Date().toISOString(),
    sessionKey: key,
    agentName: snapshot.name,
    ...modelNameOf(current),
    text: answer.slice(0, BRIEF_LENGTH),
    given: gathered.messages.map(({ workspaceId, channelId, messageId }) => ({
      workspaceId,
      channelId,
      messageId,
    })),
    channels: gathered.channels,
    cut: gathered.cut,
    unreadable: gathered.unreadable,
  });
  clearRunningBrief(projectId, run);
}

/**
 * The brief command: starts a session in the project whose page is open and puts the brief
 * prompt in its composer, sending nothing. Sent from there it is an ordinary prompt, with no
 * messages attached. Off a project's page, says so.
 */
export function fillBriefPrompt(): void {
  const surface = useShellStore.getState().mainSurface;
  const project = surface.kind === "project" ? projectOf(surface.id) : undefined;
  if (!project) {
    toast.info(OPEN_A_PROJECT);
    return;
  }
  const prompt = project.local.briefPrompt ?? DEFAULT_BRIEF_PROMPT;
  const chosen = programAndFolder(project);
  startProjectSession(project, (key) => {
    useRunningAgentSessionsStore.setState((state) => ({
      fillComposer: { ...state.fillComposer, [key]: prompt },
      focusComposerKey: key,
    }));
    if (chosen) useShellStore.getState().setMainSurface({ kind: "agent-session", key });
  });
}
