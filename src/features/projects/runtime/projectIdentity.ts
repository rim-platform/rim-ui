/**
 * The identity each agent program reads RIM with in one project: a connected agent of its own,
 * with its own token and the grants the project allows, made when the program's first session in
 * the project starts and disconnected with the project or the program.
 */

import { mintAgent } from "../../agents/runtime/pairing";
import {
  useAgentProgramsStore,
  type AgentProgramProfile,
} from "../../agents/state/useAgentProgramsStore";
import { useConnectedAgentsStore } from "../../agents/state/useConnectedAgentsStore";
import { useProjectsStore, type ProjectIdentity } from "../state/useProjectsStore";
import { projectGrants } from "./projectGrants";

/** The identities being made, by project and profile, so two sessions share one. */
const making = new Map<string, Promise<ProjectIdentity | null>>();

function projectOf(projectId: string) {
  return useProjectsStore.getState().projects.find((project) => project.id === projectId);
}

/** Whether the connected agent `agentId` is there and reads for `projectId`. */
function connectedFor(agentId: string, projectId: string): boolean {
  return useConnectedAgentsStore
    .getState()
    .agents.some((agent) => agent.id === agentId && agent.projectId === projectId);
}

async function make(
  projectId: string,
  profile: Pick<AgentProgramProfile, "id" | "name">,
): Promise<ProjectIdentity | null> {
  const project = projectOf(projectId);
  if (!project) return null;
  const stored = project.local.identities[profile.id];
  if (stored && connectedFor(stored.agentId, projectId)) return stored;
  const minted = await mintAgent(`${profile.name} in ${project.about.name}`);
  const current = projectOf(projectId);
  const programThere = useAgentProgramsStore
    .getState()
    .profiles.some((candidate) => candidate.id === profile.id);
  if (minted === null || !current || !programThere) return null;
  const identity: ProjectIdentity = { agentId: minted.agent.id, token: minted.token };
  useConnectedAgentsStore
    .getState()
    .add({ ...minted.agent, projectId, grants: projectGrants(current) });
  useProjectsStore.getState().setIdentity(projectId, profile.id, identity);
  return identity;
}

/**
 * The identity `profile`'s program reads RIM with in the project: the one kept, while its
 * connected agent is there, else a new one with the grants the project allows.
 *
 * @returns The identity, or `null` when the project or the program is gone.
 */
export function ensureProjectIdentity(
  projectId: string,
  profile: Pick<AgentProgramProfile, "id" | "name">,
): Promise<ProjectIdentity | null> {
  const key = `${projectId}\u0000${profile.id}`;
  const current = making.get(key);
  if (current) return current;
  const next = make(projectId, profile).finally(() => making.delete(key));
  making.set(key, next);
  return next;
}

/**
 * Disconnects the identities of a project and forgets them: those of every program, or with
 * `profileId` that program's alone. Connected agents made for the project that no program's
 * identity names are disconnected as well.
 */
export function revokeProjectIdentities(projectId: string, profileId?: string): void {
  const project = projectOf(projectId);
  const identities = project?.local.identities ?? {};
  const named = new Set(Object.values(identities).map((identity) => identity.agentId));
  const revoked = new Set<string>();
  if (profileId === undefined) {
    for (const identity of Object.values(identities)) revoked.add(identity.agentId);
  } else if (identities[profileId]) {
    revoked.add(identities[profileId].agentId);
  }
  const agents = useConnectedAgentsStore.getState();
  for (const agent of agents.agents) {
    if (agent.projectId !== projectId) continue;
    if (profileId === undefined || !named.has(agent.id)) revoked.add(agent.id);
  }
  for (const agentId of revoked) agents.revoke(agentId);
  if (!project) return;
  const kept = Object.keys(identities).filter((id) => profileId === undefined || id === profileId);
  for (const id of kept) useProjectsStore.getState().setIdentity(projectId, id, null);
}

/** Disconnects the identities of `profileId`'s program in every project. */
export function revokeProgramIdentities(profileId: string): void {
  for (const project of useProjectsStore.getState().projects) {
    revokeProjectIdentities(project.id, profileId);
  }
}

/**
 * Disconnects one project identity and forgets it in its project, so the program's next session
 * there makes a new one.
 *
 * @returns Whether `agentId` was a project identity.
 */
export function disconnectProjectIdentity(agentId: string): boolean {
  const agent = useConnectedAgentsStore.getState().agents.find((item) => item.id === agentId);
  if (typeof agent?.projectId !== "string") return false;
  useConnectedAgentsStore.getState().revoke(agentId);
  const project = projectOf(agent.projectId);
  for (const [profileId, identity] of Object.entries(project?.local.identities ?? {})) {
    if (identity.agentId === agentId) {
      useProjectsStore.getState().setIdentity(agent.projectId, profileId, null);
    }
  }
  return true;
}

/** Deletes a project, disconnecting its identities first. */
export function deleteProject(projectId: string): void {
  revokeProjectIdentities(projectId);
  useProjectsStore.getState().remove(projectId);
}
