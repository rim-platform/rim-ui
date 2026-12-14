/**
 * Keeps this device's projects in step with the copy on the account's home server: fetches the
 * server's list and takes what is newer, and sends the changes made here one at a time, the
 * oldest first. A server without projects is never asked, and the projects stay on this device.
 */

import { onlineManager } from "@tanstack/react-query";
import { gql } from "graphql-request";

import {
  isVaultUnlocked,
  onVaultLock,
  onVaultUnlock,
} from "../../../core/accountVault/accountVault";
import { graphqlClient } from "../../../core/graphql/client";
import {
  FORBIDDEN,
  graphqlErrorCode,
  graphqlErrorMessage,
  VALIDATION,
} from "../../../core/graphql/errors";
import type {
  Project as ServerProject,
  ProjectInput as ServerProjectInput,
  SaveProjectAnswer,
} from "../../../core/graphql/generated/schema-types";
import { logger } from "../../../core/logger";
import { isServerUnreachable } from "../../messages/api/messageCache";
import { useOfflineStore } from "../../offline/state/useOfflineStore";
import { useConnectionStore } from "../../system/state/useConnectionStore";
import { PROJECTS, serverHasCapability } from "../../updater/api/serverCapabilities";
import { dropDeletedProject } from "../runtime/projectIdentity";
import {
  readPlaces,
  readWebAddress,
  useProjectsStore,
  withoutControlCharacters,
  type Project,
  type ProjectLink,
} from "../state/useProjectsStore";

const PROJECT_FIELDS = `
      id
      name
      places
      links {
        label
        url
      }
      editedAt
      deleted
`;

const PROJECTS_QUERY = gql`
  query Projects {
    projects {
      projects {
        ${PROJECT_FIELDS}
      }
    }
  }
`;

const SAVE_PROJECT = gql`
  mutation SaveProject($project: ProjectInput!, $editedAt: DateTime!) {
    saveProject(project: $project, editedAt: $editedAt) {
      stored
      project {
        ${PROJECT_FIELDS}
      }
    }
  }
`;

const DELETE_PROJECT = gql`
  mutation DeleteProject($id: ID!, $editedAt: DateTime!) {
    deleteProject(id: $id, editedAt: $editedAt) {
      stored
      project {
        ${PROJECT_FIELDS}
      }
    }
  }
`;

/** The longest link label the server keeps. */
const LABEL_LENGTH = 80;

/** How long after a fetch a focused window fetches again, in milliseconds. */
export const FOCUS_REFETCH_MS = 60_000;

/** Whether ISO time `a` is later than `b`. */
function later(a: string, b: string): boolean {
  return Date.parse(a) > Date.parse(b);
}

/** The host name of a web address, or the address itself when it has none. */
function hostname(url: string): string {
  try {
    return new URL(url).hostname || url;
  } catch {
    return url;
  }
}

/**
 * A project's synced part as the server takes it: the name without control characters, the
 * workspaces it holds anything of, with no channels where it holds the whole workspace and each
 * channel once, and links labelled by their title, without control characters, or else their host.
 */
export function toServerProject(project: Pick<Project, "id" | "about">): ServerProjectInput {
  const places = Object.fromEntries(
    Object.entries(project.about.places)
      .filter(([, place]) => place.all || place.channelIds.length > 0)
      .map(([workspaceId, place]) => [
        workspaceId,
        { all: place.all, channelIds: place.all ? [] : [...new Set(place.channelIds)] },
      ]),
  );
  return {
    id: project.id,
    name: withoutControlCharacters(project.about.name),
    places,
    links: project.about.links.map((link) => ({
      label:
        withoutControlCharacters(link.title).trim().slice(0, LABEL_LENGTH) ||
        hostname(link.url).slice(0, LABEL_LENGTH),
      url: link.url,
    })),
  };
}

/**
 * A live project the server sent, as this device keeps its synced part. Each link keeps the id of
 * this device's link at the same position when both lead to the same address.
 *
 * @param local - This device's copy of the project, if it has one.
 * @returns The synced part, or `null` when the server sent no name.
 */
export function fromServerProject(
  server: ServerProject,
  local: Project | undefined,
): Project["about"] | null {
  if (typeof server.name !== "string" || server.name.trim() === "") return null;
  const links: ProjectLink[] = [];
  for (const link of server.links ?? []) {
    const url = readWebAddress(link.url);
    if (url === null) continue;
    const before = local?.about.links[links.length];
    links.push({
      id: before?.url === url ? before.id : crypto.randomUUID(),
      title: link.label,
      url,
    });
  }
  return {
    name: server.name,
    places: readPlaces(server.places),
    links,
    editedAt: server.editedAt as string,
  };
}

/**
 * Settles one project the server sent against this device's copy: the newer edit wins. A project
 * with a change waiting to be sent is left to that change's answer.
 */
export function takeServerProject(server: ServerProject): void {
  const store = useProjectsStore.getState();
  const id = server.id;
  if (store.sync.pending[id]) return;
  const local = store.projects.find((project) => project.id === id);
  const editedAt = server.editedAt as string;
  const refused = id in store.sync.refused;
  if (server.deleted) {
    if (!local) return;
    if (!later(local.about.editedAt, editedAt)) dropDeletedProject(id);
    else if (!refused) store.queueChange(id, { kind: "save", editedAt: local.about.editedAt });
    return;
  }
  const about = fromServerProject(server, local);
  if (!about) return;
  if (!local || later(editedAt, local.about.editedAt)) {
    store.takeRemote(id, about);
  } else if (later(local.about.editedAt, editedAt) && !refused) {
    store.queueChange(id, { kind: "save", editedAt: local.about.editedAt });
  }
}

/**
 * Settles the server's whole list against this device's projects; a project the list lacks, with
 * nothing waiting and nothing refused, is kept to send.
 */
export function takeServerProjects(list: ServerProject[]): void {
  for (const server of list) takeServerProject(server);
  const known = new Set(list.map((server) => server.id));
  const { projects, sync } = useProjectsStore.getState();
  for (const project of projects) {
    if (known.has(project.id) || sync.pending[project.id] || project.id in sync.refused) continue;
    useProjectsStore
      .getState()
      .queueChange(project.id, { kind: "save", editedAt: project.about.editedAt });
  }
}

/** Counts unlocks and locks, so an answer that arrives for another account is left out. */
let generation = 0;
/** Set when the server refused this account its projects; cleared at the next unlock. */
let off = false;
/** When the last fetch was answered, in milliseconds, or 0. */
let fetchedAt = 0;

/** Whether this device's projects are loaded and may be synced. */
function ready(): boolean {
  return !off && isVaultUnlocked() && useProjectsStore.persist.hasHydrated();
}

/** Fetches the server's list and settles it. */
async function fetchAndTake(): Promise<void> {
  if (!ready() || !(await serverHasCapability(PROJECTS))) return;
  const turn = generation;
  try {
    const res = await graphqlClient.request<{ projects: { projects: ServerProject[] } }>(
      PROJECTS_QUERY,
    );
    if (turn !== generation) return;
    fetchedAt = Date.now();
    takeServerProjects(res.projects.projects);
  } catch (err) {
    if (turn !== generation || isServerUnreachable(err)) return;
    if (graphqlErrorCode(err) === FORBIDDEN) off = true;
    logger.warn(
      "[RIM:projects] the projects were not fetched:",
      graphqlErrorMessage(err, "Try again."),
    );
  }
}

/**
 * What became of one send: `sent` when its answer was settled, `done` when nothing waits or
 * nothing may be sent, `stopped` when it failed and waits for the next trigger.
 */
type SendOutcome = "sent" | "done" | "stopped";

/** Sends the oldest change waiting and settles its answer. */
async function sendOldest(): Promise<SendOutcome> {
  if (!ready() || !(await serverHasCapability(PROJECTS))) return "done";
  const turn = generation;
  const { pending } = useProjectsStore.getState().sync;
  const oldest = Object.entries(pending).sort(
    ([, a], [, b]) => Date.parse(a.editedAt) - Date.parse(b.editedAt),
  )[0];
  if (!oldest) return "done";
  const [id, change] = oldest;
  const project = useProjectsStore.getState().projects.find((item) => item.id === id);
  if (change.kind === "save" && !project) {
    useProjectsStore.getState().settleChange(id, change.editedAt);
    return "sent";
  }
  try {
    let answer: SaveProjectAnswer;
    if (change.kind === "save" && project) {
      const res = await graphqlClient.request<{ saveProject: SaveProjectAnswer }>(SAVE_PROJECT, {
        project: toServerProject(project),
        editedAt: change.editedAt,
      });
      answer = res.saveProject;
    } else {
      const res = await graphqlClient.request<{ deleteProject: SaveProjectAnswer }>(
        DELETE_PROJECT,
        { id, editedAt: change.editedAt },
      );
      answer = res.deleteProject;
    }
    if (turn !== generation) return "done";
    const store = useProjectsStore.getState();
    const current = store.sync.pending[id]?.editedAt === change.editedAt;
    if (answer.stored) {
      if (current && change.kind === "save") store.setEditedAt(id, answer.project.editedAt);
      store.settleChange(id, change.editedAt);
    } else {
      store.settleChange(id, change.editedAt);
      takeServerProject(answer.project);
    }
    return "sent";
  } catch (err) {
    if (turn !== generation) return "done";
    if (isServerUnreachable(err)) return "stopped";
    const store = useProjectsStore.getState();
    const code = graphqlErrorCode(err);
    // Only the server's message: the error itself carries the request, project included.
    const message = graphqlErrorMessage(err, "Try again.");
    if (code === VALIDATION) {
      const current = store.sync.pending[id]?.editedAt === change.editedAt;
      store.settleChange(id, change.editedAt);
      if (change.kind === "save" && current) store.refuse(id, message);
      else logger.warn("[RIM:projects] a project deletion was refused:", message);
      return "sent";
    }
    if (code === FORBIDDEN) {
      store.settleChange(id, change.editedAt);
      off = true;
      logger.warn("[RIM:projects] projects do not sync here:", message);
      return "done";
    }
    logger.warn("[RIM:projects] a project change was not sent:", message);
    return "stopped";
  }
}

let busy: Promise<void> | null = null;
let wantFetch = false;
let wantSend = false;

/** Runs the fetches and sends asked for, one request at a time, until none is left. */
async function work(): Promise<void> {
  try {
    while (wantFetch || wantSend) {
      if (wantFetch) {
        wantFetch = false;
        await fetchAndTake();
        continue;
      }
      wantSend = false;
      let outcome = await sendOldest();
      while (outcome === "sent") outcome = await sendOldest();
      // A failed send waits for the next trigger, not for calls made while it was under way.
      if (outcome === "stopped") wantSend = false;
    }
  } finally {
    busy = null;
  }
}

function kick(): Promise<void> {
  busy ??= work();
  return busy;
}

/**
 * Fetches the server's projects, takes what is newer there, then sends the changes waiting here.
 * Calls made while one is under way join it.
 */
export function syncProjects(): Promise<void> {
  wantFetch = true;
  wantSend = true;
  return kick();
}

/** Sends the changes waiting on this device. Calls made while one is under way join it. */
export function flushProjectChanges(): Promise<void> {
  wantSend = true;
  return kick();
}

/** Syncs again when the last fetch was more than {@link FOCUS_REFETCH_MS} ago. */
export function syncProjectsIfStale(): Promise<void> {
  if (Date.now() - fetchedAt < FOCUS_REFETCH_MS) return Promise.resolve();
  return syncProjects();
}

/** Puts the sync back as it starts, for tests. */
export function resetProjectSyncForTests(): void {
  generation++;
  off = false;
  fetchedAt = 0;
  wantFetch = false;
  wantSend = false;
  busy = null;
}

onVaultUnlock(() => {
  generation++;
  off = false;
  fetchedAt = 0;
});
onVaultLock(() => {
  generation++;
  off = false;
  fetchedAt = 0;
});

// A change kept to send is sent at once.
useProjectsStore.subscribe((state, prev) => {
  const { pending } = state.sync;
  if (pending === prev.sync.pending) return;
  if (Object.entries(pending).some(([id, change]) => prev.sync.pending[id] !== change)) {
    void flushProjectChanges();
  }
});
// The server's list is read again, and what waits is sent, as soon as the server answers again.
useConnectionStore.subscribe((state, prev) => {
  if (state.status === "connected" && prev.status !== "connected") void syncProjects();
});
useOfflineStore.subscribe((state, prev) => {
  if (prev.offline && !state.offline) void syncProjects();
});
onlineManager.subscribe((online) => {
  if (online) void syncProjects();
});
