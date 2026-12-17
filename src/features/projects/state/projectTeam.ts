/**
 * A project's agent team settings: whether a lead may run, which programs and models it may
 * start without asking, how many workers may run at once, and where its reports may go.
 */

/** What a lead may start of one program: any model it offers, or only these model values. */
export interface TeamProgram {
  models: "any" | string[];
}

/** A channel of the project that a lead's reports go to. */
export interface ReportChannel {
  workspaceId: string;
  channelId: string;
}

/** A project's agent team settings, kept on the device. */
export interface ProjectTeam {
  /** Whether the project may run a lead and workers. Off by default. */
  on: boolean;
  /** The programs a lead may start without asking, by profile id. */
  programs: Record<string, TeamProgram>;
  /** How many workers may run at once without asking, 1 to {@link MAX_WORKERS_LIMIT}. */
  maxWorkers: number;
  /** Where the lead may ask to post reports, or `null` to keep them in the app. */
  reportChannel: ReportChannel | null;
}

/** How many workers may run at once when the person has not chosen. */
export const DEFAULT_MAX_WORKERS = 3;

/** The most workers the person can let run at once. */
export const MAX_WORKERS_LIMIT = 5;

/** The most model values kept for one program. */
const TEAM_MODELS_LIMIT = 50;

/** The settings of a project whose team was never set up: off, with nothing allowed. */
export function defaultTeam(): ProjectTeam {
  return { on: false, programs: {}, maxWorkers: DEFAULT_MAX_WORKERS, reportChannel: null };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFilled(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

/** A stored program allowance, or `null` when its models are neither `"any"` nor a list. */
function readProgram(value: unknown): TeamProgram | null {
  if (!isObject(value)) return null;
  const { models } = value;
  if (models === "any") return { models: "any" };
  if (!Array.isArray(models)) return null;
  return { models: [...new Set(models.filter(isFilled))].slice(0, TEAM_MODELS_LIMIT) };
}

/**
 * Reads stored team settings of any shape.
 *
 * @param value - What was stored, or passed in to keep.
 * @returns The settings, with every part that is not well formed at its default.
 */
export function readTeam(value: unknown): ProjectTeam {
  const stored = isObject(value) ? value : {};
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
    on: stored.on === true,
    programs: Object.fromEntries(programs),
    maxWorkers:
      typeof maxWorkers === "number" && Number.isInteger(maxWorkers)
        ? Math.min(MAX_WORKERS_LIMIT, Math.max(1, maxWorkers))
        : DEFAULT_MAX_WORKERS,
    reportChannel:
      isFilled(channel.workspaceId) && isFilled(channel.channelId)
        ? { workspaceId: channel.workspaceId, channelId: channel.channelId }
        : null,
  };
}
