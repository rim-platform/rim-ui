/**
 * A project's agent teams: whether leads may run, and each named team's programs and models a
 * lead may start without asking, how many workers each lead may run at once, and where its reports
 * may go.
 */

/** What a lead may start of one program: any model it offers, or only these model values. */
export interface TeamProgram {
  models: "any" | string[];
  /**
   * The model value a worker of this program starts with when its lead names none, or `null` for
   * the allowance's first model, else the program's default.
   */
  defaultModel: string | null;
}

/** A channel of the project that a lead's reports go to. */
export interface ReportChannel {
  workspaceId: string;
  channelId: string;
}

/** One named agent team of a project, kept on the device. */
export interface AgentTeam {
  /** The team's id, made once when the team is. */
  id: string;
  /** The team's name, 1 to {@link TEAM_NAME_LENGTH} characters, unique in the project in any case. */
  name: string;
  /** The programs the team's lead may start without asking, by profile id. */
  programs: Record<string, TeamProgram>;
  /**
   * How many workers each lead of the team may run at once without asking, 1 to
   * {@link MAX_WORKERS_LIMIT}.
   */
  maxWorkers: number;
  /** Where the team's lead may ask to post reports, or `null` to keep them in the app. */
  reportChannel: ReportChannel | null;
  /**
   * What the composer of the team's lead is filled with when it starts, at most
   * {@link TEAM_INSTRUCTIONS_LENGTH} characters, or `""` for nothing.
   */
  leadInstructions: string;
  /**
   * What RIM adds to every prompt a worker of the team gets, at most
   * {@link TEAM_INSTRUCTIONS_LENGTH} characters, or `""` for nothing.
   */
  workerInstructions: string;
}

/** A project's agent team settings, kept on the device. */
export interface ProjectTeams {
  /** Whether the project may run leads and workers. Off by default. */
  on: boolean;
  /** The project's teams, at most {@link MAX_TEAMS}, in the person's order. */
  teams: AgentTeam[];
}

/** How many workers each lead may run at once when the person has not chosen. */
export const DEFAULT_MAX_WORKERS = 3;

/** The most workers the person can let each lead of a team run at once. */
export const MAX_WORKERS_LIMIT = 5;

/** The most teams one project keeps. */
export const MAX_TEAMS = 10;

/** The longest a team's name may be, in characters. */
export const TEAM_NAME_LENGTH = 40;

/** The longest a team's lead or worker instructions may be, in characters. */
export const TEAM_INSTRUCTIONS_LENGTH = 4000;

/** The id and name a project's single team stored before teams had names is read with. */
const SINGLE_TEAM = { id: "team", name: "Team" };

/** The most model values kept for one program. */
const TEAM_MODELS_LIMIT = 50;

/** The settings of a project whose teams were never set up: off, with no team. */
export function defaultTeams(): ProjectTeams {
  return { on: false, teams: [] };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFilled(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

/**
 * A stored program allowance, or `null` when its models are neither `"any"` nor a list. A default
 * model that is not text, or not in the list of models, reads as `null`.
 */
function readProgram(value: unknown): TeamProgram | null {
  if (!isObject(value)) return null;
  const { models, defaultModel } = value;
  if (models === "any") {
    return { models: "any", defaultModel: isFilled(defaultModel) ? defaultModel : null };
  }
  if (!Array.isArray(models)) return null;
  const kept = [...new Set(models.filter(isFilled))].slice(0, TEAM_MODELS_LIMIT);
  return {
    models: kept,
    defaultModel: isFilled(defaultModel) && kept.includes(defaultModel) ? defaultModel : null,
  };
}

/** Stored instructions trimmed and cut to {@link TEAM_INSTRUCTIONS_LENGTH} characters, or `""`. */
function readInstructions(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, TEAM_INSTRUCTIONS_LENGTH) : "";
}

/** A team's settings apart from its id and name, with every part not well formed at its default. */
function readTeamFields(stored: Record<string, unknown>): Omit<AgentTeam, "id" | "name"> {
  const programs: [string, TeamProgram][] = [];
  for (const [profileId, item] of Object.entries(
    isObject(stored.programs) ? stored.programs : {},
  )) {
    const program = readProgram(item);
    if (profileId !== "" && program !== null) programs.push([profileId, program]);
  }
  const { maxWorkers } = stored;
  const channel = isObject(stored.reportChannel) ? stored.reportChannel : {};
  return {
    programs: Object.fromEntries(programs),
    maxWorkers:
      typeof maxWorkers === "number" && Number.isInteger(maxWorkers)
        ? Math.min(MAX_WORKERS_LIMIT, Math.max(1, maxWorkers))
        : DEFAULT_MAX_WORKERS,
    reportChannel:
      isFilled(channel.workspaceId) && isFilled(channel.channelId)
        ? { workspaceId: channel.workspaceId, channelId: channel.channelId }
        : null,
    leadInstructions: readInstructions(stored.leadInstructions),
    workerInstructions: readInstructions(stored.workerInstructions),
  };
}

/** `name` trimmed, when it is 1 to {@link TEAM_NAME_LENGTH} characters long, else `null`. */
function cleanTeamName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const trimmed = name.trim();
  return trimmed.length >= 1 && trimmed.length <= TEAM_NAME_LENGTH ? trimmed : null;
}

/** Whether `name` is the name of one of `teams`, in any case. */
function nameTaken(name: string, teams: AgentTeam[]): boolean {
  const lower = name.toLowerCase();
  return teams.some((team) => team.name.toLowerCase() === lower);
}

/**
 * Reads stored team settings of any shape. A team without an id or a well-formed name is dropped,
 * as is one whose id or name an earlier team has, and teams past {@link MAX_TEAMS}. Settings of a
 * project's single unnamed team read as one team named "Team".
 *
 * @param value - What was stored, or passed in to keep.
 * @returns The settings, with every part that is not well formed at its default.
 */
export function readTeams(value: unknown): ProjectTeams {
  const stored = isObject(value) ? value : {};
  const on = stored.on === true;
  if (!("teams" in stored)) {
    if (!isObject(stored.programs)) return { on, teams: [] };
    return { on, teams: [{ ...SINGLE_TEAM, ...readTeamFields(stored) }] };
  }
  const teams: AgentTeam[] = [];
  for (const item of Array.isArray(stored.teams) ? stored.teams : []) {
    if (teams.length >= MAX_TEAMS) break;
    if (!isObject(item) || !isFilled(item.id)) continue;
    const name = cleanTeamName(item.name);
    if (name === null || nameTaken(name, teams)) continue;
    const { id } = item;
    if (teams.some((team) => team.id === id)) continue;
    teams.push({ id, name, ...readTeamFields(item) });
  }
  return { on, teams };
}

/**
 * A new team named `name`, with nothing allowed, no instructions and the default worker limit.
 *
 * @param name - The name the person gave it; it is trimmed.
 * @param existing - The project's teams now.
 * @returns The team, or `null` when the name is empty, too long or taken in any case, or the
 *   project already has {@link MAX_TEAMS} teams.
 */
export function newTeam(name: string, existing: AgentTeam[]): AgentTeam | null {
  const cleaned = cleanTeamName(name);
  if (cleaned === null || existing.length >= MAX_TEAMS || nameTaken(cleaned, existing)) return null;
  return {
    id: crypto.randomUUID(),
    name: cleaned,
    programs: {},
    maxWorkers: DEFAULT_MAX_WORKERS,
    reportChannel: null,
    leadInstructions: "",
    workerInstructions: "",
  };
}
