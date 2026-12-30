import type { WorkerFolder } from "../../acp/workerFolder";
import type { AgentProgramProfile } from "../../state/useAgentProgramsStore";
import type { AgentTeam } from "../../../projects/state/projectTeam";

/** A team with nothing allowed and no instructions, changed by `fields`. */
export function makeTeam(id: string, name: string, fields: Partial<AgentTeam> = {}): AgentTeam {
  return {
    id,
    name,
    programs: {},
    maxWorkers: 3,
    reportChannel: null,
    leadInstructions: "",
    workerInstructions: "",
    ...fields,
  };
}

/** An agent program at a full path, which needs no lookup. */
export function makeProfile(id: string, name: string): AgentProgramProfile {
  return {
    id,
    name,
    program: `/usr/bin/${id}`,
    resolvedProgram: `/usr/bin/${id}`,
    args: [],
    defaultFolder: null,
    presetId: null,
    agentId: `own-${id}`,
    token: `rimagent_token-of-${id}`,
    addedAt: "2026-12-10T10:00:00.000Z",
  };
}

/** The folder RIM made for a lead. */
export const LEAD_FOLDER: WorkerFolder = {
  folder: "/home/a/relay.rim-workers/backend-lead-aaaaaa",
  worktree: "/home/a/relay.rim-workers/backend-lead-aaaaaa",
  branch: "rim/backend-lead-aaaaaa",
  repos: [],
  bases: [{ repo: "", repository: "/home/a/relay", sha: "b".repeat(40), branch: "master" }],
};
