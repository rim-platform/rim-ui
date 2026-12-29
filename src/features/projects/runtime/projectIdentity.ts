/**
 * The identity each agent program reads RIM with in one project: a connected agent of its own,
 * with its own token and the grants the project allows, made when the program's first session in
 * the project starts and disconnected with the project or the program. Each lead of one of the
 * project's agent teams has another one, made when it starts and disconnected when it ends, which
 * alone gets the lead's tools.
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
import { agentSessionOf } from "../../agents/state/useAgentSessionsStore";
import {
  useConnectedAgentsStore,
  type ConnectedAgent,
} from "../../agents/state/useConnectedAgentsStore";
import { useProjectsStore, type ProjectIdentity } from "../state/useProjectsStore";
import { stopTeam } from "./agentTeam";
import { projectGrants } from "./projectGrants";

/** The programs' identities being made, by project and profile, so two sessions share one. */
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

/** The name of the team `teamId` in the project `projectId`, or `null` when it is gone. */
function teamNameOf(projectId: string, teamId: string): string | null {
  return projectOf(projectId)?.local.teams.teams.find((team) => team.id === teamId)?.name ?? null;
}

/** Whether the agent program `profileId` is still added. */
function programThere(profileId: string): boolean {
  return useAgentProgramsStore.getState().profiles.some((profile) => profile.id === profileId);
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
  if (minted === null || !current || !programThere(profile.id)) return null;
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

/** A lead's identity being made. */
interface LeadMaking {
  leadKey: string;
  /** Whether the lead ended meanwhile, so that no identity is connected for it. */
  cancelled: boolean;
}

/** The lead identities being made. */
const leadsMaking = new Set<LeadMaking>();

/**
 * Makes the identity one run of a lead reads RIM with: a connected agent of its own with the
 * grants the project allows, marked with its team and its session. It is never kept in the
 * project, replaces any other of the same session, and lasts until {@link revokeLeadIdentity}.
 *
 * @param teamId - The id of the team it leads.
 * @param leadKey - The lead's session key.
 * @param title - What the lead is named, or `null` to name its identity after the project.
 * @returns The identity, or `null` when the project, the team or the program is gone, or the lead
 *   ended while it was made.
 */
export async function makeLeadIdentity(
  projectId: string,
  teamId: string,
  leadKey: string,
  profile: Pick<AgentProgramProfile, "id" | "name">,
  title: string | null,
): Promise<ProjectIdentity | null> {
  const project = projectOf(projectId);
  const teamName = teamNameOf(projectId, teamId);
  if (!project || teamName === null) return null;
  revokeLeadIdentity(leadKey);
  const lead: LeadMaking = { leadKey, cancelled: false };
  leadsMaking.add(lead);
  try {
    const role = `${profile.name}, ${teamName} lead`;
    const minted = await mintAgent(
      title === null ? `${role} in ${project.about.name}` : `${role}: ${title}`,
    );
    const current = projectOf(projectId);
    if (minted === null || lead.cancelled || !current || !programThere(profile.id)) return null;
    if (teamNameOf(projectId, teamId) === null) return null;
    useConnectedAgentsStore.getState().add({
      ...minted.agent,
      projectId,
      grants: projectGrants(current),
      leadOf: teamId,
      leadKey,
    });
    return { agentId: minted.agent.id, token: minted.token };
  } finally {
    leadsMaking.delete(lead);
  }
}

/** Disconnects every connected agent that `matches` picks. */
function revokeMatching(matches: (agent: ConnectedAgent) => boolean): void {
  const store = useConnectedAgentsStore.getState();
  for (const agent of store.agents) if (matches(agent)) store.revoke(agent.id);
}

/**
 * Disconnects the identity of the lead with session key `leadKey`, and no other lead's; one still
 * being made is not connected.
 */
export function revokeLeadIdentity(leadKey: string): void {
  for (const lead of leadsMaking) if (lead.leadKey === leadKey) lead.cancelled = true;
  revokeMatching((agent) => agent.leadKey === leadKey);
}

/** The program a connected agent's lead session runs, or `null` when there is none in memory. */
function leadProgramOf(agent: ConnectedAgent): string | null {
  return agent.leadKey === undefined
    ? null
    : (agentSessionOf(agent.leadKey)?.getSnapshot().profileId ?? null);
}

/**
 * Disconnects the identities of a project and forgets them: those of every program, or with
 * `profileId` that program's alone, those of its leads included. Connected agents made for the
 * project that belong to no program are disconnected as well.
 */
export function revokeProjectIdentities(projectId: string, profileId?: string): void {
  const identities = projectOf(projectId)?.local.identities ?? {};
  const programs = new Map(
    Object.entries(identities).map(([id, identity]) => [identity.agentId, id]),
  );
  revokeMatching((agent) => {
    if (agent.projectId !== projectId) return false;
    const program = programs.get(agent.id) ?? leadProgramOf(agent);
    return profileId === undefined || program === null || program === profileId;
  });
  const store = useProjectsStore.getState();
  for (const id of Object.keys(identities)) {
    if (profileId === undefined || id === profileId) store.setIdentity(projectId, id, null);
  }
}

/**
 * Disconnects the identity of every lead of one of a project's teams.
 *
 * @param teamId - The id of the team.
 */
export function revokeTeamIdentities(projectId: string, teamId: string): void {
  revokeMatching((agent) => agent.projectId === projectId && agent.leadOf === teamId);
}

/** Disconnects the identities of `profileId`'s program in every project. */
export function revokeProgramIdentities(profileId: string): void {
  for (const project of useProjectsStore.getState().projects) {
    revokeProjectIdentities(project.id, profileId);
  }
}

/**
 * Disconnects one project identity and forgets it in its project, so the program's next session
 * there makes a new one. A lead whose identity it is goes on without RIM.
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

/** Stops the project's leads and workers, without waiting for their programs to end. */
function stopProjectTeam(projectId: string): void {
  void stopTeam(projectId).catch((error: unknown) => {
    logger.warn("[RIM:agents] could not stop the project's agent team", error);
  });
}

/**
 * Deletes a project, stopping its leads and workers and disconnecting its identities first, keeps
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
