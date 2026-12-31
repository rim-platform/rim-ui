/**
 * Keeps the read grants of every project identity equal to what its project allows: the project's
 * places while its agents may read, nothing while they may not, and nothing once the project is
 * gone. Identities whose project is gone, and those of leads and workers that no longer run, are
 * disconnected when the account's data is loaded. A run of a project's agents ends when where they
 * post without asking changes, as it does when their grants do.
 */

import { isVaultUnlocked, onVaultUnlock } from "../../../core/accountVault/accountVault";
import type { AgentGrants } from "../../agents/runtime/grants";
import { samePosting, type AgentPosting } from "../../agents/runtime/posting";
import { agentSessionOf, isLiveStatus } from "../../agents/state/useAgentSessionsStore";
import { useConnectedAgentsStore } from "../../agents/state/useConnectedAgentsStore";
import { samePlaces } from "../state/projectPlaces";
import { useProjectsStore, type Project } from "../state/useProjectsStore";

/**
 * The grants a project's identities have.
 *
 * @returns The project's places while its agents may read, else nothing.
 */
export function projectGrants(project: Project): AgentGrants {
  return project.local.agentsRead ? project.about.places : {};
}

/**
 * Gives each project identity the grants its project allows, changing only those that differ. An
 * identity whose project is not there has none.
 */
export function applyProjectGrants(): void {
  const projects = new Map(
    useProjectsStore.getState().projects.map((project) => [project.id, project]),
  );
  const store = useConnectedAgentsStore.getState();
  for (const agent of store.agents) {
    if (typeof agent.projectId !== "string") continue;
    const project = projects.get(agent.projectId);
    const grants = project ? projectGrants(project) : {};
    if (!samePlaces(agent.grants ?? {}, grants)) store.setGrants(agent.id, grants);
  }
}

/**
 * Disconnects every project identity whose project is gone, and forgets the identities a project
 * keeps whose connected agent is gone. Runs only once both stores hold the account's data.
 */
export function dropOrphanIdentities(): void {
  const { projects } = useProjectsStore.getState();
  const ids = new Set(projects.map((project) => project.id));
  const agents = useConnectedAgentsStore.getState();
  for (const agent of agents.agents) {
    if (typeof agent.projectId === "string" && !ids.has(agent.projectId)) agents.revoke(agent.id);
  }
  const connected = new Set(useConnectedAgentsStore.getState().agents.map((agent) => agent.id));
  for (const project of projects) {
    for (const [profileId, identity] of Object.entries(project.local.identities)) {
      if (!connected.has(identity.agentId)) {
        useProjectsStore.getState().setIdentity(project.id, profileId, null);
      }
    }
  }
}

/**
 * Disconnects the identity of every lead and worker whose session isn't live in memory: one the
 * app closed on, and a lead's made without naming its session.
 */
export function dropEndedTeamIdentities(): void {
  const agents = useConnectedAgentsStore.getState();
  for (const agent of agents.agents) {
    const key = agent.leadKey ?? agent.workerKey;
    if (agent.leadOf === undefined && key === undefined) continue;
    const session = key === undefined ? undefined : agentSessionOf(key);
    if (session === undefined || !isLiveStatus(session.status)) agents.revoke(agent.id);
  }
}

/** Each project's posting setting as last seen, by project id. */
let seenPosting = new Map<string, AgentPosting>();

/**
 * Notes a project's changed posting setting on its identities, so their next call starts a new
 * run. The first setting seen of a project changes nothing.
 */
function notePostingChanges(): void {
  const before = seenPosting;
  const { projects } = useProjectsStore.getState();
  seenPosting = new Map(projects.map((project) => [project.id, project.local.posting]));
  for (const [projectId, posting] of seenPosting) {
    const last = before.get(projectId);
    if (last !== undefined && last !== posting && !samePosting(last, posting)) {
      useConnectedAgentsStore.getState().noteProjectScopeChanged(projectId);
    }
  }
}

let applying = false;

/** Applies the grants once for each change of either store, not again for its own changes. */
function follow(): void {
  if (applying) return;
  applying = true;
  try {
    applyProjectGrants();
    notePostingChanges();
  } finally {
    applying = false;
  }
}

useProjectsStore.subscribe(follow);
useConnectedAgentsStore.subscribe(follow);

/** Checks the identities once the account's data is loaded, then applies the grants. */
function checkLoaded(): void {
  dropOrphanIdentities();
  dropEndedTeamIdentities();
  follow();
}

// Unlock hooks run in order, after the stores sealed under the vault were loaded.
onVaultUnlock(checkLoaded);
if (
  isVaultUnlocked() &&
  useProjectsStore.persist.hasHydrated() &&
  useConnectedAgentsStore.persist.hasHydrated()
) {
  // Later, since the sessions store may still be loading: it imports this module.
  queueMicrotask(checkLoaded);
}
