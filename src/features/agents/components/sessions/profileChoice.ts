/** Which of the agent programs a new session can start with. */

import { useEffect, useMemo } from "react";

import { resolveStoredPrograms } from "../../acp/agentPrograms";
import { ADD_AGAIN } from "../../acp/agentSession";
import type { AgentProgramProfile } from "../../state/useAgentProgramsStore";
import type { ConnectedAgent } from "../../state/useConnectedAgentsStore";
import { isBareName, programState, useFound } from "../programLookup";

/** Why the program of a paused agent can't start a session. */
export const PROGRAM_PAUSED = "Paused. Resume it in Settings › Agents.";

/** Why a profile can't start, or `null` when it can as far as RIM knows. */
export function unavailable(
  profile: AgentProgramProfile,
  found: Map<string, string | null>,
  agents: readonly ConnectedAgent[],
): string | null {
  if (agents.some((agent) => agent.id === profile.agentId && agent.paused === true)) {
    return PROGRAM_PAUSED;
  }
  const state = programState(profile, found);
  if (state === "add_again") return ADD_AGAIN;
  if (state === "not_found") return `${profile.program} is not found on this computer.`;
  return null;
}

/**
 * Looks the profiles' programs up on this computer, and finds the full path of each stored profile
 * that has none.
 *
 * @returns Each bare program name and the full path it was found at, or `null`, as
 *   {@link unavailable} takes it.
 */
export function useFoundPrograms(
  profiles: readonly AgentProgramProfile[],
): Map<string, string | null> {
  const names = useMemo(
    () => [...new Set(profiles.map((profile) => profile.program).filter(isBareName))].sort(),
    [profiles],
  );
  const found = useFound(names);
  const unresolved = profiles.some((profile) => profile.resolvedProgram === null);
  useEffect(() => {
    if (unresolved) void resolveStoredPrograms();
  }, [unresolved]);
  return found;
}
