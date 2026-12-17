/**
 * The identity each agent program reads RIM with in one project: a connected agent of its own,
 * with its own token and the grants the project allows, made when the program's first session in
 * the project starts and disconnected with the project or the program. A program that leads one
 * of the project's agent teams has another one for each team it leads, which alone gets the
 * lead's tools.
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

/** Which of a program's identities in a project: the ordinary one, or the lead's of one team. */
type IdentityKind = { kind: "member" } | { kind: "lead"; teamId: string };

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

async function make(
  projectId: string,
  profile: Pick<AgentProgramProfile, "id" | "name">,
  identityKind: IdentityKind,
): Promise<ProjectIdentity | null> {
  const project = projectOf(projectId);
  if (!project) return null;
  const teamId = identityKind.kind === "lead" ? identityKind.teamId : null;
  const teamName = teamId === null ? null : teamNameOf(projectId, teamId);
  if (teamId !== null && teamName === null) return null;
  const kept =
    teamId === null ? project.local.identities : (project.local.leadIdentities[teamId] ?? {});
  const stored = kept[profile.id];
  if (stored && connectedFor(stored.agentId, projectId)) return stored;
  const minted = await mintAgent(
    teamName === null
      ? `${profile.name} in ${project.about.name}`
      : `${profile.name}, ${teamName} lead in ${project.about.name}`,
  );
  const current = projectOf(projectId);
  const programThere = useAgentProgramsStore
    .getState()
    .profiles.some((candidate) => candidate.id === profile.id);
  if (minted === null || !current || !programThere) return null;
  if (teamId !== null && teamNameOf(projectId, teamId) === null) return null;
  const identity: ProjectIdentity = { agentId: minted.agent.id, token: minted.token };
  useConnectedAgentsStore.getState().add({
    ...minted.agent,
    projectId,
    grants: projectGrants(current),
    ...(teamId === null ? {} : { leadOf: teamId }),
  });
  if (teamId === null) useProjectsStore.getState().setIdentity(projectId, profile.id, identity);
  else useProjectsStore.getState().setLeadIdentity(projectId, teamId, profile.id, identity);
  return identity;
}

/** Makes the identity of `identityKind`, or joins the one being made for the same one. */
function ensure(
  projectId: string,
  profile: Pick<AgentProgramProfile, "id" | "name">,
  identityKind: IdentityKind,
): Promise<ProjectIdentity | null> {
  const kind = identityKind.kind === "lead" ? `lead\u0000${identityKind.teamId}` : "member";
  const key = `${projectId}\u0000${profile.id}\u0000${kind}`;
  const current = making.get(key);
  if (current) return current;
  const next = make(projectId, profile, identityKind).finally(() => making.delete(key));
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
  return ensure(projectId, profile, { kind: "member" });
}

/**
 * The identity `profile`'s program leads one of the project's agent teams with: the one kept,
 * while its connected agent is there, else a new one with the grants the project allows. It is
 * apart from the program's ordinary identity in the project and from its lead identities of
 * other teams, and its connected agent is marked with the team's id.
 *
 * @param teamId - The id of the team it leads.
 * @returns The identity, or `null` when the project, the team or the program is gone.
 */
export function ensureLeadIdentity(
  projectId: string,
  teamId: string,
  profile: Pick<AgentProgramProfile, "id" | "name">,
): Promise<ProjectIdentity | null> {
  return ensure(projectId, profile, { kind: "lead", teamId });
}

/** Every lead identity a project keeps, with the team and profile it is kept under. */
function leadIdentitiesOf(
  leadIdentities: Record<string, Record<string, ProjectIdentity>>,
): { teamId: string; profileId: string; identity: ProjectIdentity }[] {
  return Object.entries(leadIdentities).flatMap(([teamId, byProfile]) =>
    Object.entries(byProfile).map(([profileId, identity]) => ({ teamId, profileId, identity })),
  );
}

/**
 * Disconnects the identities of a project and forgets them: those of every program, or with
 * `profileId` that program's alone, its lead identities of every team included. Connected agents
 * made for the project that no program's identity names are disconnected as well.
 */
export function revokeProjectIdentities(projectId: string, profileId?: string): void {
  const project = projectOf(projectId);
  const identities = project?.local.identities ?? {};
  const leads = leadIdentitiesOf(project?.local.leadIdentities ?? {});
  const named = new Set(
    [...Object.values(identities), ...leads.map((lead) => lead.identity)].map(
      (identity) => identity.agentId,
    ),
  );
  const matches = (id: string) => profileId === undefined || id === profileId;
  const revoked = new Set<string>();
  for (const [id, identity] of Object.entries(identities)) {
    if (matches(id)) revoked.add(identity.agentId);
  }
  for (const lead of leads) if (matches(lead.profileId)) revoked.add(lead.identity.agentId);
  const agents = useConnectedAgentsStore.getState();
  for (const agent of agents.agents) {
    if (agent.projectId !== projectId) continue;
    if (profileId === undefined || !named.has(agent.id)) revoked.add(agent.id);
  }
  for (const agentId of revoked) agents.revoke(agentId);
  if (!project) return;
  const store = useProjectsStore.getState();
  for (const id of Object.keys(identities)) {
    if (matches(id)) store.setIdentity(projectId, id, null);
  }
  for (const lead of leads) {
    if (matches(lead.profileId))
      store.setLeadIdentity(projectId, lead.teamId, lead.profileId, null);
  }
}

/**
 * Disconnects every lead identity of one of a project's teams and forgets them, so that team's
 * next lead makes new ones.
 *
 * @param teamId - The id of the team.
 */
export function revokeTeamIdentities(projectId: string, teamId: string): void {
  const project = projectOf(projectId);
  const kept = project?.local.leadIdentities[teamId] ?? {};
  const agents = useConnectedAgentsStore.getState();
  const named = new Set(Object.values(kept).map((identity) => identity.agentId));
  for (const agent of agents.agents) {
    if (agent.projectId === projectId && (named.has(agent.id) || agent.leadOf === teamId)) {
      agents.revoke(agent.id);
    }
  }
  const store = useProjectsStore.getState();
  for (const profileId of Object.keys(kept)) {
    store.setLeadIdentity(projectId, teamId, profileId, null);
  }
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
  for (const lead of leadIdentitiesOf(project?.local.leadIdentities ?? {})) {
    if (lead.identity.agentId === agentId) {
      useProjectsStore
        .getState()
        .setLeadIdentity(agent.projectId, lead.teamId, lead.profileId, null);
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
