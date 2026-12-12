import { useAgentProgramsStore } from "../state/useAgentProgramsStore";
import { useConnectedAgentsStore } from "../state/useConnectedAgentsStore";

/** Whether `useHasAgent` would be true, read once. */
export function hasAgent(): boolean {
  return (
    useConnectedAgentsStore.getState().agents.some((a) => a.projectId === null) ||
    useAgentProgramsStore.getState().profiles.length > 0
  );
}

/** Whether the person has an agent of their own connected, or a program RIM may start. */
export function useHasAgent(): boolean {
  const connected = useConnectedAgentsStore((s) => s.agents.some((a) => a.projectId === null));
  const profiles = useAgentProgramsStore((s) => s.profiles.length > 0);
  return connected || profiles;
}
