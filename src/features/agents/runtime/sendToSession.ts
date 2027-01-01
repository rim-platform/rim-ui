/** Sends what the person wrote for an agent session, as Enter in its message box does. */

import { isWrapUpPrompt } from "../../projects/state/handoffNote";
import type { AgentTeam } from "../../projects/state/projectTeam";
import { sendWrapUp } from "../../projects/state/useWrapUpStore";
import type { AgentSession, AgentSessionSnapshot, PromptContext } from "../acp/agentSession";
import {
  agentSessionOf,
  setLeadInstructions,
  useRunningAgentSessionsStore,
} from "../state/useAgentSessionsStore";
import { isAgentCommand, leadPrompt } from "./addedByRim";

/** A message of the person's for a session. */
export interface SessionMessage {
  sessionKey: string;
  session: AgentSession;
  /** The person's words. */
  text: string;
  /** What goes with them, such as the link to a channel. */
  context: PromptContext | undefined;
  /** The session's project, or `null` outside projects. */
  project: { id: string } | null;
  /** The team the session has a place in, or `null`. */
  team: Pick<AgentTeam, "name" | "leadInstructions"> | null;
  /** Keeps the message for when a running turn finishes, and never sends it into that turn. */
  later?: boolean;
}

/** What became of a message for a session. */
export interface SentMessage {
  /**
   * Resolves as soon as the session has the message: `sent` in a prompt or into the running turn,
   * or `queued`. It rejects with the reason when the session refused it.
   */
  taken: Promise<"sent" | "queued">;
  /**
   * Resolves once the message is queued or in the running turn, or the turn it started has ended.
   * It rejects when the session refused the message, or that turn failed.
   */
  done: Promise<unknown>;
}

/**
 * Sends a message to a session. While a turn runs it goes into that turn when the agent can take
 * it, and is queued otherwise; else it is a prompt of its own, after any queued ones. Wrap up's
 * request sent unchanged in a project's session is a wrap-up. The first prompt of a lead that has
 * its team's instructions still to get takes them along, unless it is a command of the agent.
 */
export function sendToSession(message: SessionMessage): SentMessage {
  const { sessionKey, session, text, context, project, later = false } = message;
  const { status, queued } = session.getSnapshot();
  const wrapUp = project !== null && context === undefined && isWrapUpPrompt(text) ? project : null;
  if (status === "working" || status === "waiting") {
    const steers = !later && !wrapUp && session.canSteer(text);
    const taken = steers ? session.steer(text, context) : enqueue(session, text, context);
    return watched(taken, taken);
  }
  const done =
    queued.length > 0
      ? session.sendQueued({ text, context })
      : wrapUp
        ? sendWrapUp(sessionKey, session, wrapUp.id, text)
        : prompt(message);
  // The session works from the moment it took the prompt; how the turn ends is another matter.
  const working = session.getSnapshot().status === "working";
  return watched(working ? Promise.resolve("sent") : done.then(() => "sent" as const), done);
}

async function enqueue(
  session: AgentSession,
  text: string,
  context: PromptContext | undefined,
): Promise<"queued"> {
  session.enqueue(text, context);
  return "queued";
}

/** Prompts the session, with its team's instructions when those are still to be sent. */
async function prompt({
  sessionKey,
  session,
  text,
  context,
  team,
}: SessionMessage): Promise<unknown> {
  const changed = useRunningAgentSessionsStore.getState().leadInstructions[sessionKey];
  const lead = changed !== undefined && !isAgentCommand(text) ? team : null;
  if (!lead) return session.prompt(text, context);
  setLeadInstructions(sessionKey, undefined);
  try {
    return await session.prompt(
      leadPrompt(text, lead.name, changed ?? lead.leadInstructions),
      context,
    );
  } catch (error) {
    if (agentSessionOf(sessionKey) === session) setLeadInstructions(sessionKey, changed);
    throw error;
  }
}

/** Both promises, neither of which has to be handled by whoever sent the message. */
function watched(taken: Promise<"sent" | "queued">, done: Promise<unknown>): SentMessage {
  taken.catch(() => {});
  done.catch(() => {});
  return { taken, done };
}

/** When the team's instructions a lead has still to get are sent, as their line says it. */
export function instructionsGo({ status, queued }: AgentSessionSnapshot, text: string): string {
  if (status === "working" || status === "waiting") {
    return "with the first message you send once it finishes";
  }
  if (queued.length > 0) return "with the first message you send after the queued ones";
  return isAgentCommand(text) ? "with the message after this command" : "with your next message";
}
