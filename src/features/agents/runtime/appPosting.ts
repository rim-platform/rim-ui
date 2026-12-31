/**
 * Where a connected agent posts without asking the person, from what the app's stores hold now: a
 * project's agents follow their project's setting, an agent of its own its own. Whatever is
 * missing, paused or a team worker's asks.
 */

import { useProjectsStore, type Project } from "../../projects/state/useProjectsStore";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";
import { ASK, postingWithin, readPosting, withoutChannel, type AgentPosting } from "./posting";

/** Whose setting an agent follows. */
export type PostingHolder =
  { kind: "project"; projectId: string } | { kind: "agent"; agentId: string };

/** Whether the project's setting is the agent's: a team lead's, or the identity of a program in it. */
function followsProject(agent: ConnectedAgent, project: Project): boolean {
  if (agent.leadOf !== undefined && agent.leadKey !== undefined) return true;
  return Object.values(project.local.identities).some(({ agentId }) => agentId === agent.id);
}

/**
 * Whose setting the agent follows, whatever it says.
 *
 * @returns `null` for an agent that always asks: one that is gone, and a team worker's.
 */
export function postingHolderFrom(
  agentId: string,
  agents: ConnectedAgent[],
  projects: Project[],
): PostingHolder | null {
  const agent = agents.find((candidate) => candidate.id === agentId);
  if (!agent || agent.workerKey !== undefined) return null;
  if (agent.projectId === null) return { kind: "agent", agentId };
  const project = projects.find((candidate) => candidate.id === agent.projectId);
  if (!project || !followsProject(agent, project)) return null;
  return { kind: "project", projectId: project.id };
}

/**
 * Where the agent posts without asking, kept to what it may read.
 *
 * @param agents - Every connected agent.
 * @param projects - Every project.
 */
export function postingFrom(
  agentId: string,
  agents: ConnectedAgent[],
  projects: Project[],
): AgentPosting {
  const holder = postingHolderFrom(agentId, agents, projects);
  const agent = agents.find((candidate) => candidate.id === agentId);
  if (holder === null || !agent || agent.paused === true) return ASK;
  if (holder.kind === "agent") return postingWithin(readPosting(agent.posting), agent.grants ?? {});
  const project = projects.find((candidate) => candidate.id === holder.projectId);
  if (!project || project.local.agentsRead !== true) return ASK;
  return postingWithin(readPosting(project.local.posting), project.about.places);
}

/** Where the agent posts without asking now. */
export function postingOf(agentId: string): AgentPosting {
  return postingFrom(
    agentId,
    useConnectedAgentsStore.getState().agents,
    useProjectsStore.getState().projects,
  );
}

/** Whose setting the agent follows now, or `null` when it always asks. */
export function postingHolderOf(agentId: string): PostingHolder | null {
  return postingHolderFrom(
    agentId,
    useConnectedAgentsStore.getState().agents,
    useProjectsStore.getState().projects,
  );
}

/** The setting `holder` has, as kept. */
export function postingHeldBy(
  holder: PostingHolder,
  agents: ConnectedAgent[],
  projects: Project[],
): AgentPosting {
  return holder.kind === "agent"
    ? readPosting(agents.find((agent) => agent.id === holder.agentId)?.posting)
    : readPosting(projects.find((project) => project.id === holder.projectId)?.local.posting);
}

/**
 * Has RIM ask again before a message in the channel. A setting for every channel is turned off
 * whole.
 */
export function askAgain(holder: PostingHolder, workspaceId: string, channelId: string): void {
  const { agents, setPosting } = useConnectedAgentsStore.getState();
  const store = useProjectsStore.getState();
  const next = withoutChannel(
    postingHeldBy(holder, agents, store.projects),
    workspaceId,
    channelId,
  );
  if (holder.kind === "agent") setPosting(holder.agentId, next);
  else store.setPosting(holder.projectId, next);
}
