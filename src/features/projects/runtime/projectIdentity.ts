/**
 * The identity each agent program reads RIM with in one project: a connected agent of its own,
 * with its own token and the grants the project allows, made when the program's first session in
 * the project starts and disconnected with the project or the program. A program that leads the
 * project's agent team has a second one for that, which alone gets the lead's tools.
 */

import { logger } from "../../../core/logger";
import { removeBox } from "../../home/layout/homeLayout";
import { useHomeLayoutStore } from "../../home/state/useHomeLayoutStore";
import { readProjectSettings } from "../../home/boxes/settings";
import { mintAgent } from "../../agents/runtime/pairing";
import {
  useAgentProgramsStore,
  type AgentProgramProfile,
} from "../../agents/state/useAgentProgramsStore";
import { useConnectedAgentsStore } from "../../agents/state/useConnectedAgentsStore";
import { useProjectsStore, type ProjectIdentity } from "../state/useProjectsStore";
import { stopTeam } from "./agentTeam";
import { projectGrants } from "./projectGrants";

/** The identities being made, by project, profile and kind, so two sessions share one. */
const making = new Map<string, Promise<ProjectIdentity | null>>();

/** Which of a program's two identities in a project: the ordinary one or the lead's. */
type IdentityKind = "member" | "lead";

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
  kind: IdentityKind,
): Promise<ProjectIdentity | null> {
  const project = projectOf(projectId);
  if (!project) return null;
  const lead = kind === "lead";
  const kept = lead ? project.local.leadIdentities : project.local.identities;
  const stored = kept[profile.id];
  if (stored && connectedFor(stored.agentId, projectId)) return stored;
  const minted = await mintAgent(
    lead
      ? `${profile.name} lead in ${project.about.name}`
      : `${profile.name} in ${project.about.name}`,
  );
  const current = projectOf(projectId);
  const programThere = useAgentProgramsStore
    .getState()
    .profiles.some((candidate) => candidate.id === profile.id);
  if (minted === null || !current || !programThere) return null;
  const identity: ProjectIdentity = { agentId: minted.agent.id, token: minted.token };
  useConnectedAgentsStore.getState().add({
    ...minted.agent,
    projectId,
    grants: projectGrants(current),
    ...(lead ? { lead: true as const } : {}),
  });
  if (lead) useProjectsStore.getState().setLeadIdentity(projectId, profile.id, identity);
  else useProjectsStore.getState().setIdentity(projectId, profile.id, identity);
  return identity;
}

/** Makes the identity of `kind`, or joins the one being made for the same program and project. */
function ensure(
  projectId: string,
  profile: Pick<AgentProgramProfile, "id" | "name">,
  kind: IdentityKind,
): Promise<ProjectIdentity | null> {
  const key = `${projectId}\u0000${profile.id}\u0000${kind}`;
  const current = making.get(key);
  if (current) return current;
  const next = make(projectId, profile, kind).finally(() => making.delete(key));
  making.set(key, next);
  return next;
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
  return ensure(projectId, profile, "member");
}

/**
 * The identity `profile`'s program leads the project's agent team with: the one kept, while its
 * connected agent is there, else a new one with the grants the project allows. It is apart from
 * the program's ordinary identity in the project, and its connected agent is marked as a lead's.
 *
 * @returns The identity, or `null` when the project or the program is gone.
 */
export function ensureLeadIdentity(
  projectId: string,
  profile: Pick<AgentProgramProfile, "id" | "name">,
): Promise<ProjectIdentity | null> {
  return ensure(projectId, profile, "lead");
}

/**
 * Disconnects the identities of a project and forgets them: those of every program, or with
 * `profileId` that program's alone, its lead identity included. Connected agents made for the
 * project that no program's identity names are disconnected as well.
 */
export function revokeProjectIdentities(projectId: string, profileId?: string): void {
  const project = projectOf(projectId);
  const identities = project?.local.identities ?? {};
  const leadIdentities = project?.local.leadIdentities ?? {};
  const named = new Set(
    [...Object.values(identities), ...Object.values(leadIdentities)].map(
      (identity) => identity.agentId,
    ),
  );
  const revoked = new Set<string>();
  for (const kept of [identities, leadIdentities]) {
    if (profileId === undefined) {
      for (const identity of Object.values(kept)) revoked.add(identity.agentId);
    } else if (kept[profileId]) {
      revoked.add(kept[profileId].agentId);
    }
  }
  const agents = useConnectedAgentsStore.getState();
  for (const agent of agents.agents) {
    if (agent.projectId !== projectId) continue;
    if (profileId === undefined || !named.has(agent.id)) revoked.add(agent.id);
  }
  for (const agentId of revoked) agents.revoke(agentId);
  if (!project) return;
  const store = useProjectsStore.getState();
  const forgotten = (ids: Record<string, ProjectIdentity>) =>
    Object.keys(ids).filter((id) => profileId === undefined || id === profileId);
  for (const id of forgotten(identities)) store.setIdentity(projectId, id, null);
  for (const id of forgotten(leadIdentities)) store.setLeadIdentity(projectId, id, null);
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
  for (const [profileId, identity] of Object.entries(project?.local.leadIdentities ?? {})) {
    if (identity.agentId === agentId) {
      useProjectsStore.getState().setLeadIdentity(agent.projectId, profileId, null);
    }
  }
  return true;
}

/** Takes every box of the project off the account's Home layout and saves it. */
function removeProjectBoxes(projectId: string): void {
  const { pending, copy } = useHomeLayoutStore.getState();
  const layout = (pending ?? copy)?.layout;
  if (!layout) return;
  const boxes = layout.boxes.filter(
    (box) => box.kind === "project" && readProjectSettings(box.settings)?.projectId === projectId,
  );
  if (boxes.length === 0) return;
  const rest = boxes.reduce((current, box) => removeBox(current, box.id), layout);
  // Loaded when needed: the layout's server calls reach far into the app.
  void import("../../home/api/homeLayoutApi").then(({ saveHomeLayout }) =>
    saveHomeLayout(rest, new Date().toISOString()),
  );
}

/** Stops the project's lead and workers, without waiting for their programs to end. */
function stopProjectTeam(projectId: string): void {
  void stopTeam(projectId).catch((error: unknown) => {
    logger.warn("[RIM:agents] could not stop the project's agent team", error);
  });
}

/**
 * Deletes a project, stopping its lead and workers and disconnecting its identities first, keeps
 * the deletion to send to the home server, and takes its boxes off Home on every device.
 */
export function deleteProject(projectId: string): void {
  stopProjectTeam(projectId);
  revokeProjectIdentities(projectId);
  useProjectsStore.getState().remove(projectId);
  removeProjectBoxes(projectId);
}

/**
 * Removes a project the home server holds as deleted, as {@link deleteProject} does, without
 * keeping a deletion to send.
 */
export function dropDeletedProject(projectId: string): void {
  stopProjectTeam(projectId);
  revokeProjectIdentities(projectId);
  useProjectsStore.getState().dropRemote(projectId);
  removeProjectBoxes(projectId);
}
