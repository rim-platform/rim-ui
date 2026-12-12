import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { registerSealedStore, sealedStateStorage } from "../../../core/accountVault/sealedStorage";

/** The model the person last chose in a session of an agent program. */
export interface PreferredModel {
  /** The id of the model config option it was chosen in, or `null` for the agent's older model list. */
  configId: string | null;
  /** The model's value, as the agent named it. */
  value: string;
}

/** One model a program offered, by the value it is chosen with. */
export interface KnownModel {
  value: string;
  name: string;
  /** What the agent says of it; for its default entry, the model that entry stands for. */
  description: string | null;
}

/** A model as an agent offers it, before it is kept. */
export interface OfferedModel {
  value: string;
  name: string;
  description?: string | null;
}

/** The models a program offered in its latest session. */
export interface KnownModels {
  /** The id of the model config option they came from, or `null` for the older model list. */
  configId: string | null;
  options: KnownModel[];
  /** The value the agent reported as current, or `null` when it reported none. */
  current: string | null;
  /** When the session offered them, ISO 8601. */
  seenAt: string;
}

/** The most models kept per program. */
export const KNOWN_MODELS_LIMIT = 50;

/** The longest model name kept, in characters. */
export const KNOWN_MODEL_NAME_LENGTH = 80;

/** The longest model description kept, in characters. */
export const KNOWN_MODEL_DESCRIPTION_LENGTH = 200;

/** An agent program the person added, which RIM may start. */
export interface AgentProgramProfile {
  id: string;
  /** What the person calls it. */
  name: string;
  /** A full path, or a bare name looked up on the computer's `PATH`. */
  program: string;
  /**
   * The program's full path as the runner's allowed list holds it, which RIM starts, or `null`
   * for a profile stored before RIM kept it and not yet found again.
   */
  resolvedProgram: string | null;
  args: string[];
  /** The folder a session starts in unless the person picks another, a full path. */
  defaultFolder: string | null;
  /** The preset it was added from, or `null` for a custom program. */
  presetId: string | null;
  /** The connected agent RIM made for it, with nothing granted at first. */
  agentId: string;
  /** The plain token of that agent, handed to the program in each session. Never shown or logged. */
  token: string;
  /** When it was added, ISO 8601. */
  addedAt: string;
  /**
   * The model the person last chose in one of its sessions, which a new session switches to
   * when the agent offers it; absent or `null` when none was chosen.
   */
  preferredModel?: PreferredModel | null;
  /** The models it offered in its latest session, or absent or `null` before any session. */
  knownModels?: KnownModels | null;
}

/** The fields of a profile the person can change. */
export type AgentProgramChanges = Partial<
  Pick<
    AgentProgramProfile,
    | "name"
    | "program"
    | "resolvedProgram"
    | "args"
    | "defaultFolder"
    | "preferredModel"
    | "knownModels"
  >
>;

interface AgentProgramsState {
  profiles: AgentProgramProfile[];
  add: (profile: AgentProgramProfile) => void;
  update: (id: string, changes: AgentProgramChanges) => void;
  remove: (id: string) => void;
}

/** The stored shape's version. */
const STORE_VERSION = 0;

function isString(value: unknown): value is string {
  return typeof value === "string";
}

/** Reads a stored remembered model, or `null` when it is missing or not well formed. */
function readPreferredModel(value: unknown): PreferredModel | null {
  if (typeof value !== "object" || value === null) return null;
  const { configId, value: chosen } = value as Record<string, unknown>;
  if (!isString(chosen) || chosen === "") return null;
  if (configId !== null && !isString(configId)) return null;
  return { configId, value: chosen };
}

/**
 * Shapes models a session offered for keeping: at most {@link KNOWN_MODELS_LIMIT}, each with a
 * value and a name cut to {@link KNOWN_MODEL_NAME_LENGTH}, a repeated value kept once.
 *
 * @returns The models, or `null` when none is left.
 */
export function cleanKnownModels(
  configId: string | null,
  options: readonly OfferedModel[],
  seenAt: string,
  current: string | null = null,
): KnownModels | null {
  const seen = new Set<string>();
  const kept: KnownModel[] = [];
  for (const { value, name, description } of options) {
    if (value === "" || seen.has(value)) continue;
    seen.add(value);
    kept.push({
      value,
      name: (name === "" ? value : name).slice(0, KNOWN_MODEL_NAME_LENGTH),
      description: description?.trim().slice(0, KNOWN_MODEL_DESCRIPTION_LENGTH) || null,
    });
    if (kept.length === KNOWN_MODELS_LIMIT) break;
  }
  return kept.length === 0 ? null : { configId, options: kept, current, seenAt };
}

/** Reads stored known models, or `null` when they are missing or not well formed. */
function readKnownModels(value: unknown): KnownModels | null {
  if (typeof value !== "object" || value === null) return null;
  const { configId, options, seenAt, current } = value as Record<string, unknown>;
  if (configId !== null && !isString(configId)) return null;
  if (!Array.isArray(options)) return null;
  const valid: OfferedModel[] = [];
  for (const option of options) {
    if (typeof option !== "object" || option === null) continue;
    const { value: chosen, name, description } = option as Record<string, unknown>;
    // Models kept before descriptions were are asked for again, so the default entry is named.
    if (!("description" in option)) return null;
    if (isString(chosen) && isString(name)) {
      valid.push({ value: chosen, name, description: isString(description) ? description : null });
    }
  }
  return cleanKnownModels(
    configId,
    valid,
    isString(seenAt) ? seenAt : new Date(0).toISOString(),
    isString(current) ? current : null,
  );
}

/**
 * Brings stored profiles up to the current shape, leaving out any that lack what a profile
 * needs.
 *
 * @param persisted - What the storage held, of any version.
 * @returns The state with every profile in the current shape.
 */
export function migrateAgentPrograms(persisted: unknown): { profiles: AgentProgramProfile[] } {
  const stored = (persisted as { profiles?: unknown } | null | undefined)?.profiles;
  if (!Array.isArray(stored)) return { profiles: [] };
  const profiles: AgentProgramProfile[] = [];
  for (const item of stored as Partial<Record<keyof AgentProgramProfile, unknown>>[]) {
    if (typeof item !== "object" || item === null) continue;
    const { id, name, program, resolvedProgram, args, defaultFolder, presetId, agentId, token } =
      item;
    if (![id, name, program, agentId, token].every(isString)) continue;
    profiles.push({
      id: id as string,
      name: name as string,
      program: program as string,
      resolvedProgram: isString(resolvedProgram) && resolvedProgram !== "" ? resolvedProgram : null,
      args: Array.isArray(args) ? args.filter(isString) : [],
      defaultFolder: isString(defaultFolder) && defaultFolder !== "" ? defaultFolder : null,
      presetId: isString(presetId) ? presetId : null,
      agentId: agentId as string,
      token: token as string,
      addedAt: isString(item.addedAt) ? item.addedAt : new Date(0).toISOString(),
      preferredModel: readPreferredModel(item.preferredModel),
      knownModels: readKnownModels(item.knownModels),
    });
  }
  return { profiles };
}

/** The agent programs RIM may start for this account on this device, sealed under the account vault. */
export const useAgentProgramsStore = create<AgentProgramsState>()(
  persist(
    (set) => ({
      profiles: [],
      add: (profile) => set((state) => ({ profiles: [...state.profiles, profile] })),
      update: (id, changes) =>
        set((state) => ({
          profiles: state.profiles.map((profile) =>
            profile.id === id ? { ...profile, ...changes } : profile,
          ),
        })),
      remove: (id) =>
        set((state) => ({ profiles: state.profiles.filter((profile) => profile.id !== id) })),
    }),
    {
      name: "rim-agent-programs",
      storage: createJSONStorage(() => sealedStateStorage),
      skipHydration: true,
      version: STORE_VERSION,
      migrate: (persisted) => migrateAgentPrograms(persisted) as AgentProgramsState,
      merge: (persisted, current) => ({ ...current, ...migrateAgentPrograms(persisted) }),
    },
  ),
);
registerSealedStore(useAgentProgramsStore);
// Hydrates at once as well, for when this module loads after the vault was unlocked.
void useAgentProgramsStore.persist.rehydrate();
