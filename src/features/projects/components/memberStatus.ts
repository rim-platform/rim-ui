import { agentSessionOf } from "../../agents/state/useAgentSessionsStore";
import type { TeamMemberView, WorkerStatus } from "../runtime/agentTeam";

/** What each status of a team's member is called. */
export const STATUS_WORDS: Record<WorkerStatus, string> = {
  starting: "Starting",
  working: "Working",
  ready: "Ready",
  waiting_for_person: "Waits for you",
  ended: "Ended",
  failed: "Failed",
  not_running: "Not running",
};

/** The colour of the dot beside each status. */
export const DOT_CLASSES: Record<WorkerStatus, string> = {
  starting: "bg-rim-text-faint",
  working: "bg-rim-accent",
  ready: "bg-rim-success",
  waiting_for_person: "bg-rim-warm",
  ended: "bg-rim-text-faint",
  failed: "bg-rim-danger",
  not_running: "bg-rim-text-faint",
};

/** A member as its status reads it. */
type Member = Pick<TeamMemberView, "key" | "status">;

/** Whether the worker with `key` is ready after a turn: it was sent a prompt and is ready again. */
function doneAfterTurn(member: Member): boolean {
  if (member.status !== "ready") return false;
  return agentSessionOf(member.key)?.transcript.some((item) => item.kind === "user") ?? false;
}

/**
 * The member's status as a word.
 *
 * @param sayDone - Whether a member that is ready after a turn reads `Done`.
 */
export function statusWord(member: Member, sayDone: boolean): string {
  return sayDone && doneAfterTurn(member) ? "Done" : STATUS_WORDS[member.status];
}
