/**
 * The tools a project's lead runs its agent team with. Each checks the arguments the lead sent,
 * runs the matching team function and answers its value, or why it refused, as a tool outcome.
 */

import { logger } from "../../../core/logger";
import {
  listWorkers,
  messageWorker,
  readWorker,
  startWorker,
  stopWorker,
  waitForWorkers,
  workerPrograms,
  type TeamResult,
} from "../../projects/runtime/agentTeam";
import type { ConnectedAgent } from "../state/useConnectedAgentsStore";
import { errorName, failed, type ToolArgs, type ToolOutcome } from "./agentReads";

/** The lead's tools that run on its team, one function per tool. None rejects. */
export interface LeadTeam {
  listWorkerPrograms: (agent: ConnectedAgent, args: ToolArgs) => Promise<ToolOutcome>;
  startWorker: (agent: ConnectedAgent, args: ToolArgs) => Promise<ToolOutcome>;
  listWorkers: (agent: ConnectedAgent, args: ToolArgs) => Promise<ToolOutcome>;
  readWorker: (agent: ConnectedAgent, args: ToolArgs) => Promise<ToolOutcome>;
  messageWorker: (agent: ConnectedAgent, args: ToolArgs) => Promise<ToolOutcome>;
  waitForWorkers: (agent: ConnectedAgent, args: ToolArgs) => Promise<ToolOutcome>;
  stopWorker: (agent: ConnectedAgent, args: ToolArgs) => Promise<ToolOutcome>;
}

/** The team functions the lead's tools run; tests replace these. */
export interface TeamFunctions {
  workerPrograms: typeof workerPrograms;
  startWorker: typeof startWorker;
  listWorkers: typeof listWorkers;
  readWorker: typeof readWorker;
  messageWorker: typeof messageWorker;
  waitForWorkers: typeof waitForWorkers;
  stopWorker: typeof stopWorker;
}

/** The least and most seconds a lead may ask to wait. */
const WAIT_SECONDS = { least: 1, most: 50 };

const REPOS_INVALID = "repos must be a list of 1 to 20 repository folder names.";
const START_INVALID = "Give program, name and task as text, and model as text if there is one.";
const READ_INVALID =
  "Give workerId as text, after as a whole number from 0 and detail as result or all, if there are any.";
const MESSAGE_INVALID = "Give workerId and text as text.";
const WAIT_INVALID =
  "Give workerIds as a list of text and seconds as a whole number from 1 to 50, or leave them out.";
const STOP_INVALID = "Give workerId as text.";
const NOT_DONE_TEXT = "RIM could not do this.";

/** The refusal for arguments of the wrong shape. */
function invalid(message: string): ToolOutcome {
  return { isError: true, payload: { refusal: "INVALID", message } };
}

/** Whether an optional argument was left out: absent or `null`. */
function absent(value: unknown): value is undefined | null {
  return value === undefined || value === null;
}

/** Whether `value` is a whole number from `least` to `most`. */
function wholeWithin(value: unknown, least: number, most: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= least && value <= most;
}

/** `value` as 1 to 20 repository folder names, each trimmed to 1 to 100 characters, else `null`. */
function repoNamesOf(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 20) return null;
  const names: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") return null;
    const name = item.trim();
    if (name.length < 1 || name.length > 100) return null;
    names.push(name);
  }
  return names;
}

/**
 * The outcome of a team function: its value as the payload, or its refusal.
 *
 * @param run - Runs the team function; a rejection is answered as a failure.
 * @param toPayload - Turns the value into the payload.
 */
async function outcomeOf<T>(
  run: () => TeamResult<T> | Promise<TeamResult<T>>,
  toPayload: (value: T) => object,
): Promise<ToolOutcome> {
  let result: TeamResult<T>;
  try {
    result = await run();
  } catch (error) {
    logger.warn("[RIM:agents] a lead's tool failed:", errorName(error));
    return failed(NOT_DONE_TEXT);
  }
  return result.ok ? { isError: false, payload: toPayload(result.value) } : failed(result.message);
}

/**
 * Creates the lead's team tools.
 *
 * @param functions - Team functions to run in place of the app's own.
 * @returns One function per tool.
 */
export function defaultLeadTeam(functions: Partial<TeamFunctions> = {}): LeadTeam {
  const team: TeamFunctions = {
    workerPrograms,
    startWorker,
    listWorkers,
    readWorker,
    messageWorker,
    waitForWorkers,
    stopWorker,
    ...functions,
  };
  return {
    listWorkerPrograms: (agent) =>
      outcomeOf(
        () => team.workerPrograms(agent),
        (value) => value,
      ),

    startWorker: (agent, args) => {
      const { program, model, name, task, repos } = args;
      if (
        typeof program !== "string" ||
        typeof name !== "string" ||
        typeof task !== "string" ||
        !(absent(model) || typeof model === "string")
      ) {
        return Promise.resolve(invalid(START_INVALID));
      }
      let repoNames: string[] | undefined;
      if (!absent(repos)) {
        repoNames = repoNamesOf(repos) ?? undefined;
        if (repoNames === undefined) return Promise.resolve(invalid(REPOS_INVALID));
      }
      return outcomeOf(
        () =>
          team.startWorker(agent, {
            program,
            name,
            task,
            ...(absent(model) ? {} : { model }),
            ...(repoNames ? { repos: repoNames } : {}),
          }),
        (value) => value,
      );
    },

    listWorkers: (agent) =>
      outcomeOf(
        () => team.listWorkers(agent),
        (workers) => ({ workers }),
      ),

    readWorker: (agent, args) => {
      const { workerId, after, detail } = args;
      if (
        typeof workerId !== "string" ||
        !(absent(after) || wholeWithin(after, 0, Number.MAX_SAFE_INTEGER)) ||
        !(absent(detail) || detail === "result" || detail === "all")
      ) {
        return Promise.resolve(invalid(READ_INVALID));
      }
      return outcomeOf(
        () =>
          team.readWorker(
            agent,
            workerId,
            absent(after) ? undefined : after,
            absent(detail) ? "result" : detail,
          ),
        (reading) => ({ untrusted: true, ...reading }),
      );
    },

    messageWorker: (agent, args) => {
      const { workerId, text } = args;
      if (typeof workerId !== "string" || typeof text !== "string") {
        return Promise.resolve(invalid(MESSAGE_INVALID));
      }
      return outcomeOf(
        () => team.messageWorker(agent, workerId, text),
        (outcome) => ({ outcome }),
      );
    },

    waitForWorkers: (agent, args) => {
      const { workerIds, seconds } = args;
      const idsValid =
        absent(workerIds) ||
        (Array.isArray(workerIds) && workerIds.every((id) => typeof id === "string"));
      const secondsValid =
        absent(seconds) || wholeWithin(seconds, WAIT_SECONDS.least, WAIT_SECONDS.most);
      if (!idsValid || !secondsValid) return Promise.resolve(invalid(WAIT_INVALID));
      return outcomeOf(
        () =>
          team.waitForWorkers(
            agent,
            absent(workerIds) ? undefined : (workerIds as string[]),
            absent(seconds) ? undefined : seconds,
          ),
        (workers) => ({ untrusted: true, workers }),
      );
    },

    stopWorker: (agent, args) => {
      const { workerId } = args;
      if (typeof workerId !== "string") return Promise.resolve(invalid(STOP_INVALID));
      return outcomeOf(
        () => team.stopWorker(agent, workerId),
        (outcome) => ({ outcome }),
      );
    },
  };
}
