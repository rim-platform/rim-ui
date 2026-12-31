/**
 * Starts the lead a message box is addressed to and gives it the task written there. It goes on
 * when the person leaves the channel. The task goes to the lead's session and nowhere else: when
 * the start fails or is cancelled, the box keeps it.
 */

import { onVaultLock } from "../../../core/accountVault/accountVault";
import { toast } from "../../../shared/toast";
import {
  LEAD_FOLDER_LISTED,
  LEAD_START_CANCELLED,
  leadSlug,
  leadStartRefusal,
  startLeadSession,
} from "../../projects/runtime/agentTeam";
import { placeCovers } from "../../projects/state/projectPlaces";
import { useProjectsStore, type Project } from "../../projects/state/useProjectsStore";
import { openAgentSession } from "../components/sessions/sessionText";
import { askContext, type AskSubject } from "../runtime/askContext";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import type { AgentProgramProfile } from "../state/useAgentProgramsStore";
import {
  agentSessionOf,
  projectOfSession,
  stopAgentSession,
  useRunningAgentSessionsStore,
} from "../state/useAgentSessionsStore";
import { setAbout, untilOpen } from "../state/useAskAgentStore";
import { useLeadBoxStore, useLeadStartStore, type LeadStart } from "./useLeadBoxStore";

/** What a start says when the lead's program ended before it could be prompted. */
export const ENDED_BEFORE_TASK = "The lead's session ended before it got the task.";

const NOT_TAKEN = "The lead's session did not take the task.";

/** What a box starts its lead with, besides what the person wrote in it. */
export interface BoxStartInput {
  profile: AgentProgramProfile;
  /** The repositories the lead gets, by folder name, or `undefined` for all of them. */
  repos: string[] | undefined;
  /** The channel, or the thread's first message, the lead is given a link to. */
  subject: AskSubject;
}

/** The starts that run, by the box's key. */
const running = new Map<string, AbortController>();

/** Raised at each account lock, so that a start of the account before touches nothing after it. */
let generation = 0;

function setStart(key: string, start: LeadStart | null): void {
  useLeadStartStore.setState((state) => {
    const { [key]: _before, ...starts } = state.starts;
    return { starts: start === null ? starts : { ...starts, [key]: start } };
  });
}

function projectWithId(projectId: string | null): Project | undefined {
  return useProjectsStore.getState().projects.find((project) => project.id === projectId);
}

/** Whether the project's agents may read the subject's channel now. */
export function projectMayRead(project: Project | undefined, subject: AskSubject): boolean {
  return (
    project !== undefined &&
    project.local.agentsRead &&
    placeCovers(project.about.places, subject.workspaceId, subject.conversationId)
  );
}

/** The lead's first prompt: its instructions, a blank line and the task, or the task alone. */
function leadPrompt(instructions: string, task: string): string {
  const first = instructions.trim();
  return first === "" ? task.trim() : `${first}\n\n${task.trim()}`;
}

/** Resolves once `signal` aborts. */
function aborted(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener("abort", () => resolve(), { once: true });
  });
}

/** Stops the lead of a start that was cancelled once its session ran. */
function dropLead(sessionKey: string): void {
  void stopAgentSession(sessionKey);
  toast.info(`${LEAD_START_CANCELLED} ${LEAD_FOLDER_LISTED}`);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : NOT_TAKEN;
}

/**
 * Starts a lead of the team the box `key` is addressed to and prompts it with the box's text once
 * its program is ready. The box closes when the lead took the task, unless the person changed the
 * text meanwhile. A start that fails says why in {@link useLeadStartStore} and leaves the box as it
 * is. Nothing happens while the box's lead is starting, or when the box holds no text.
 */
export async function startFromBox(
  key: string,
  { profile, repos, subject }: BoxStartInput,
): Promise<void> {
  if (running.has(key) || useLeadStartStore.getState().starts[key]?.state === "starting") return;
  const box = useLeadBoxStore.getState().boxes[key];
  if (!box || box.text.trim() === "") return;
  const { projectId, teamId, text } = box;
  const team = projectWithId(projectId)?.local.teams.teams.find((item) => item.id === teamId);
  const teamName = team?.name ?? "";
  const instructions = box.instructions ?? team?.leadInstructions ?? "";

  const startedIn = generation;
  const controller = new AbortController();
  const { signal } = controller;
  running.set(key, controller);
  setStart(key, { state: "starting" });
  const locked = () => generation !== startedIn;
  const fail = (message: string, sessionKey: string | null) => {
    running.delete(key);
    setStart(key, { state: "failed", message, sessionKey });
  };

  let sessionKey: string | null = null;
  try {
    const result = await startLeadSession(profile, {
      projectId,
      teamId,
      slug: leadSlug(teamName, ""),
      repos,
      signal,
      fillInstructions: false,
    });
    if (locked()) return;
    if (signal.aborted) {
      if (result.ok) dropLead(result.value);
      else if (result.message !== LEAD_START_CANCELLED) toast.info(result.message);
      return;
    }
    if (!result.ok) {
      fail(result.message, null);
      return;
    }
    sessionKey = result.value;
    const session = agentSessionOf(sessionKey);
    const open = session
      ? await Promise.race([untilOpen(session), aborted(signal).then(() => false)])
      : false;
    if (locked()) return;
    if (signal.aborted) {
      dropLead(sessionKey);
      return;
    }
    if (!session || !open) {
      fail(ENDED_BEFORE_TASK, sessionKey);
      return;
    }
    const refusal = leadStartRefusal(profile, projectId, teamId);
    if (refusal !== null) {
      fail(refusal, sessionKey);
      return;
    }
    const context = projectMayRead(projectWithId(projectId), subject)
      ? askContext(subject)
      : undefined;
    const free = session.getSnapshot().status === "ready";
    const turn = session.prompt(leadPrompt(instructions, text), context);
    // The session's page shows how the turn ends; here it only matters that it began.
    if (free && session.getSnapshot().status === "working") turn.catch(() => {});
    else await turn;
  } catch (error) {
    if (!locked() && !signal.aborted) fail(messageOf(error), sessionKey);
    return;
  }
  if (locked() || signal.aborted) return;

  const startedKey = sessionKey;
  if (useLeadBoxStore.getState().boxes[key]?.text === text) useLeadBoxStore.getState().close(key);
  running.delete(key);
  setStart(key, null);
  toast.success(`Started a lead in ${showInvisibleCharacters(teamName)}.`, {
    action: { label: "Open", onClick: () => openAgentSession(startedKey) },
  });
}

/**
 * Cancels the box's start when one runs, and forgets why its last one failed. The box keeps its
 * text. A folder already made for the lead stays, and a toast says where it is listed.
 */
export function cancelBoxStart(key: string): void {
  running.get(key)?.abort();
  running.delete(key);
  setStart(key, null);
}

/**
 * Puts the box's text in the composer of a lead the start dialog started for it, after the
 * instructions, with the channel attached when the lead's project may read it, and closes the box.
 * Nothing is sent.
 */
export function fillLeadFromBox(key: string, sessionKey: string, subject: AskSubject): void {
  const box = useLeadBoxStore.getState().boxes[key];
  if (!box) return;
  useRunningAgentSessionsStore.setState((state) => ({
    fillComposer: {
      ...state.fillComposer,
      // The start put the instructions of the team chosen in the dialog there.
      [sessionKey]: leadPrompt(box.instructions ?? state.fillComposer[sessionKey] ?? "", box.text),
    },
  }));
  if (projectMayRead(projectWithId(projectOfSession(sessionKey)), subject)) {
    setAbout(sessionKey, subject);
  }
  cancelBoxStart(key);
  useLeadBoxStore.getState().close(key);
}

// The starts belong to the account signed in.
onVaultLock(() => {
  generation += 1;
  for (const controller of running.values()) controller.abort();
  running.clear();
  useLeadStartStore.setState({ starts: {} });
});
