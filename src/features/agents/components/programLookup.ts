/** Looking agent programs up on this computer, and what a profile's program is found as. */

import { useEffect, useMemo, useState } from "react";

import { ACP_PRESETS, findPreset } from "../acp/acpPresets";
import { resolveStoredPrograms, startsPair } from "../acp/agentPrograms";
import { findAgentPrograms } from "../acp/agentRunner";
import type { AgentProgramProfile } from "../state/useAgentProgramsStore";
import { useAgentInstaller, type AgentInstallerState } from "./useAgentInstaller";

/** Whether `program` is a bare name, which can be looked up. */
export function isBareName(program: string): boolean {
  return program !== "" && !/[\\/]/u.test(program);
}

/**
 * Looks the programs up on the computer's `PATH`.
 *
 * @returns Each bare name and the full path it was found at, or `null`. Empty when the
 *   lookup fails.
 */
export function useFound(names: string[]): Map<string, string | null> {
  const key = names.join("\n");
  const [found, setFound] = useState<Map<string, string | null>>(() => new Map());
  useEffect(() => {
    const wanted = key === "" ? [] : key.split("\n");
    if (wanted.length === 0) return;
    let live = true;
    findAgentPrograms(wanted)
      .then((paths) => {
        if (!live) return;
        setFound(new Map(wanted.map((name, index) => [name, paths[index] ?? null])));
      })
      .catch(() => {
        if (live) setFound(new Map());
      });
    return () => {
      live = false;
    };
  }, [key]);
  return found;
}

/**
 * What a profile's row says of its program: `found` where the lookup finds it at the path that
 * was allowed, `not_found` where it does not, `add_again` for a stored profile whose allowed
 * path is not known, and `unknown` for a full path or before the lookup answers.
 */
export type ProgramState = "found" | "not_found" | "add_again" | "unknown";

export function programState(
  profile: AgentProgramProfile,
  found: Map<string, string | null>,
): ProgramState {
  if (profile.resolvedProgram === null) return "add_again";
  if (!isBareName(profile.program) || !found.has(profile.program)) return "unknown";
  return found.get(profile.program) === profile.resolvedProgram ? "found" : "not_found";
}

/** What the page knows of the agent programs on this computer: the installer and the lookup. */
export interface ProgramFacts {
  installer: AgentInstallerState;
  /** Each bare program name and the full path it was found at, or `null`. */
  found: Map<string, string | null>;
}

/**
 * Loads the installer's catalog, looks the presets' and the profiles' programs up, and finds
 * the full path of each stored profile that has none. Desktop only.
 *
 * @param profiles - The profiles RIM starts.
 * @returns The installer and what the lookup found.
 */
export function useProgramFacts(profiles: readonly AgentProgramProfile[]): ProgramFacts {
  const installer = useAgentInstaller();
  const names = useMemo(() => {
    const all = [...ACP_PRESETS.map((preset) => preset.program), ...profiles.map((p) => p.program)];
    return [...new Set(all.filter(isBareName))].sort();
  }, [profiles]);
  const found = useFound(names);
  const unresolved = profiles.some((profile) => profile.resolvedProgram === null);

  useEffect(() => {
    if (unresolved) void resolveStoredPrograms();
  }, [unresolved]);

  return { installer, found };
}

/**
 * Whether a profile's program can be signed in to: it comes from a preset, and RIM installed it
 * or the lookup finds it where it was allowed.
 */
export function canSignIn(profile: AgentProgramProfile, facts: ProgramFacts): boolean {
  if (findPreset(profile.presetId) === undefined) return false;
  const installed =
    profile.resolvedProgram !== null &&
    (facts.installer.catalog?.agents ?? []).some(
      (entry) => !!entry.installed && startsPair(profile, entry.installed),
    );
  return installed || programState(profile, facts.found) === "found";
}
