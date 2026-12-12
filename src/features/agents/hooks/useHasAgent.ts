import { useAgentProgramsStore } from "../state/useAgentProgramsStore";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";

/** An agent of the person's own whose setup was finished. */
function ownReadyAgent(agent: ConnectedAgent): boolean {
  return agent.projectId === null && agent.setupPending !== true;
}

/** Whether `useHasAgent` would be true, read once. */
export function hasAgent(): boolean {
  return (
    useConnectedAgentsStore.getState().agents.some(ownReadyAgent) ||
    useAgentProgramsStore.getState().profiles.length > 0
  );
}

/**
 * Whether the person has an agent of their own connected with its setup finished, or a program
 * RIM may start.
 */
export function useHasAgent(): boolean {
  const connected = useConnectedAgentsStore((s) => s.agents.some(ownReadyAgent));
  const profiles = useAgentProgramsStore((s) => s.profiles.length > 0);
  return connected || profiles;
}
