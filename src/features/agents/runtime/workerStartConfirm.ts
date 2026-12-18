/** The person's confirmation of a worker start outside its team's allowance. */

import { CommandSensitivity } from "../../../core/graphql/generated/schema-types";
import type {
  WorkerStartConfirmation,
  WorkerStartDecision,
} from "../../projects/runtime/agentTeam";
import { randomToken } from "./agentCrypto";
import { askPerson } from "./appAgentChanges";

/** How long the person has to answer, in milliseconds. */
export const WORKER_CONFIRM_MS = 60_000;

/** The folder a worker works in, as the confirmation names it. */
const WORKER_FOLDER = "A new git worktree next to the project's folder";

/** The folder a worker works in when the lead named repositories, as the confirmation names it. */
const WORKER_REPO_FOLDER =
  "New git worktrees of the named repositories, next to the project's folder";

/**
 * Asks the person whether a lead may start a worker outside its team's allowance, showing the
 * team, the program, the model, the branch, the repositories it named, the folder and the whole task. The question expires
 * after {@link WORKER_CONFIRM_MS}.
 *
 * @returns `"approved"`; `"expired"` when the time passed before the dialog ended; `"discarded"`
 *   when the person said no; `"busy"` when another confirmation was open, without asking.
 */
export async function confirmWorkerStart(
  request: WorkerStartConfirmation,
): Promise<WorkerStartDecision> {
  const repos = request.repos ?? [];
  const expiresAt = new Date(Date.now() + WORKER_CONFIRM_MS).toISOString();
  const answer = await askPerson({
    initiator: "agent",
    commandId: "rim_start_worker",
    toolName: "start a worker",
    args: {},
    sensitivity: CommandSensitivity.MUTATING,
    verb: null,
    description: "Start a worker outside the team's allowance",
    token: randomToken(16),
    argsHash: "",
    expiresAt,
    outsideAgent: {
      name: request.leadName,
      target: [
        { label: "Team", value: request.teamName },
        { label: "Program", value: request.programName },
        { label: "Model", value: request.model ?? `${request.programName}'s own default` },
        { label: "Branch", value: request.branch },
        ...(repos.length > 0 ? [{ label: "Repositories", value: repos.join(", ") }] : []),
        { label: "Folder", value: repos.length > 0 ? WORKER_REPO_FOLDER : WORKER_FOLDER },
      ],
      text: request.task,
    },
  });
  if (answer === "approved") return "approved";
  if (answer === "busy") return "busy";
  return Date.now() >= Date.parse(expiresAt) ? "expired" : "discarded";
}
