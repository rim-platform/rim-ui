import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { registerSealedStore, sealedStateStorage } from "../../../core/accountVault/sealedStorage";
import { withChannelGrant, type AgentGrants } from "../../agents/runtime/grants";
import { cleanNoteFields, isEmptyNote, type HandoffNoteFields } from "./handoffNote";

/** What a project covers, by workspace: every channel the person can see, or the ones listed. */
export type ProjectPlaces = AgentGrants;

/** A web page kept with a project. */
export interface ProjectLink {
  id: string;
  title: string;
  /** An `http:` or `https:` address. */
  url: string;
}

/** A handoff note: what is done, what is open and what comes next. Any field may be empty. */
export interface HandoffNote {
  id: string;
  /** When it was saved, ISO 8601: the "You stopped here" moment. Editing does not move it. */
  savedAt: string;
  /** When it was last edited, ISO 8601, or `null`. */
  editedAt: string | null;
  done: string;
  open: string;
  next: string;
  /** The session it was written from, or `null` when the person wrote it. */
  sessionKey: string | null;
}

/** The identity an agent program reads RIM with in one project. */
export interface ProjectIdentity {
  /** Its connected agent. */
  agentId: string;
  /** Its plain token, handed to the program in the project's sessions. Never shown or logged. */
  token: string;
}

/** What a Claude Code session of the project last found of Claude Code's own RIM connections. */
export interface OwnRimConnections {
  /** The names of its own servers that point at RIM, which the session turned off. */
  names: string[];
  /** Whether Claude Code's settings could be read. */
  readable: boolean;
}

/** A person's own grouping of workspaces, channels, a folder and links. */
export interface Project {
  id: string;
  /** When it was made, ISO 8601. */
  createdAt: string;
  /** What could be shared with others. */
  about: { name: string; places: ProjectPlaces; links: ProjectLink[] };
  /** What stays on this device. */
  local: {
    /** The folder the work is in, a full path. */
    folder: string | null;
    /** The agent program chosen for it. */
    profileId: string | null;
    /** Whether the project's agents may read its channels. */
    agentsRead: boolean;
    /** The handoff notes, the newest first. */
    notes: HandoffNote[];
    /** The identity each agent program reads RIM with in this project, by profile id. */
    identities: Record<string, ProjectIdentity>;
    /** What the project's last Claude Code session found, by profile id. */
    ownRimConnections: Record<string, OwnRimConnections>;
  };
}

/** What the project form sets. */
export interface ProjectInput {
  name: string;
  places: ProjectPlaces;
  folder: string | null;
  profileId: string | null;
  agentsRead: boolean;
}

/** What a new project starts with. */
export const EMPTY_PROJECT: ProjectInput = {
  name: "",
  places: {},
  folder: null,
  profileId: null,
  agentsRead: false,
};

/** The longest name a project can have. */
export const PROJECT_NAME_LENGTH = 80;

/** The most projects kept. */
export const PROJECTS_LIMIT = 100;

/** The most links a project keeps. */
export const PROJECT_LINKS_LIMIT = 20;

/** The most handoff notes a project keeps. */
export const PROJECT_NOTES_LIMIT = 30;

interface ProjectsState {
  /** The projects, in the order they were made. */
  projects: Project[];
  /** The project whose page was opened last, or `null`. */
  lastOpenedId: string | null;
  /** Adds a project and returns its id. */
  add: (input: ProjectInput) => string;
  /** Changes what the form sets, leaving the links alone. */
  change: (id: string, input: ProjectInput) => void;
  remove: (id: string) => void;
  setLinks: (id: string, links: ProjectLink[]) => void;
  /** Notes that the project's page was opened. */
  opened: (id: string) => void;
  /**
   * Saves a new handoff note as the project's newest, dropping the oldest past the limit.
   *
   * @param sessionKey - The session it was written from, or `null` when the person wrote it.
   * @returns The note's id, or `null` when every field is empty or there is no such project.
   */
  addNote: (
    projectId: string,
    fields: HandoffNoteFields,
    sessionKey: string | null,
  ) => string | null;
  /**
   * Changes a note's fields, keeping when it was saved.
   *
   * @returns Whether it changed: not when every field is empty or there is no such note.
   */
  editNote: (projectId: string, noteId: string, fields: HandoffNoteFields) => boolean;
  /** Keeps the identity a program reads with in the project, or with `null` forgets it. */
  setIdentity: (projectId: string, profileId: string, identity: ProjectIdentity | null) => void;
  /**
   * Adds one channel to the project's places, unless its whole workspace is already there, and
   * lets the project's agents read.
   *
   * @returns Whether there is such a project.
   */
  addChannelForAgents: (projectId: string, workspaceId: string, channelId: string) => boolean;
  /** Keeps what a Claude Code session of the project found of Claude Code's own connections. */
  noteOwnRimConnections: (projectId: string, profileId: string, found: OwnRimConnections) => void;
}

/**
 * Reads a web address.
 *
 * @param text - The address as written or stored.
 * @returns It in full, or `null` when it is not an `http:` or `https:` address.
 */
export function readWebAddress(text: string): string | null {
  try {
    const url = new URL(text.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

/** `value` as a record to read fields from; empty when it is not an object. */
function fieldsOf(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

/** A stored text, or `null` when it is missing or empty. */
function textOrNull(value: unknown): string | null {
  return isString(value) && value !== "" ? value : null;
}

/** The well-formed places of a stored project. */
function readPlaces(value: unknown): ProjectPlaces {
  const places: [string, ProjectPlaces[string]][] = [];
  for (const [workspaceId, stored] of Object.entries(fieldsOf(value))) {
    const { all, channelIds } = fieldsOf(stored);
    if (typeof all !== "boolean") continue;
    if (!Array.isArray(channelIds) || !channelIds.every(isString)) continue;
    places.push([workspaceId, { all, channelIds }]);
  }
  return Object.fromEntries(places);
}

/** The links of a stored project that have what one needs and lead to a web page. */
function readLinks(value: unknown): ProjectLink[] {
  if (!Array.isArray(value)) return [];
  const links: ProjectLink[] = [];
  for (const item of value) {
    const { id, title, url } = fieldsOf(item);
    if (!isString(id) || !isString(title) || !isString(url)) continue;
    const address = readWebAddress(url);
    if (address !== null) links.push({ id, title, url: address });
  }
  return links;
}

/**
 * The well-formed notes of a stored project, the newest {@link PROJECT_NOTES_LIMIT} first, without
 * the ones that are empty or lack an id or the time they were saved.
 */
function readNotes(value: unknown): HandoffNote[] {
  if (!Array.isArray(value)) return [];
  const notes: HandoffNote[] = [];
  for (const item of value) {
    const { id, savedAt, editedAt, done, open, next, sessionKey } = fieldsOf(item);
    if (!isString(id) || !isString(savedAt)) continue;
    const fields = cleanNoteFields({
      done: isString(done) ? done : "",
      open: isString(open) ? open : "",
      next: isString(next) ? next : "",
    });
    if (isEmptyNote(fields)) continue;
    notes.push({
      id,
      savedAt,
      editedAt: textOrNull(editedAt),
      ...fields,
      sessionKey: textOrNull(sessionKey),
    });
  }
  return notes.sort((a, b) => b.savedAt.localeCompare(a.savedAt)).slice(0, PROJECT_NOTES_LIMIT);
}

/** The well-formed identities of a stored project: each with an agent id and a token. */
function readIdentities(value: unknown): Record<string, ProjectIdentity> {
  const identities: [string, ProjectIdentity][] = [];
  for (const [profileId, stored] of Object.entries(fieldsOf(value))) {
    const { agentId, token } = fieldsOf(stored);
    if (!isString(agentId) || agentId === "" || !isString(token) || token === "") continue;
    identities.push([profileId, { agentId, token }]);
  }
  return Object.fromEntries(identities);
}

/** The well-formed findings of a stored project's Claude Code sessions. */
function readOwnRimConnections(value: unknown): Record<string, OwnRimConnections> {
  const found: [string, OwnRimConnections][] = [];
  for (const [profileId, stored] of Object.entries(fieldsOf(value))) {
    const { names, readable } = fieldsOf(stored);
    if (typeof readable !== "boolean" || !Array.isArray(names)) continue;
    found.push([profileId, { names: names.filter(isString), readable }]);
  }
  return Object.fromEntries(found);
}

/**
 * Brings stored projects up to the current shape, leaving out any without an id, a time made or a
 * name.
 *
 * @param persisted - What the storage held, of any version.
 * @returns The state with every project in the current shape.
 */
export function migrateProjects(
  persisted: unknown,
): Pick<ProjectsState, "projects" | "lastOpenedId"> {
  const state = fieldsOf(persisted);
  const projects: Project[] = [];
  for (const item of Array.isArray(state.projects) ? state.projects : []) {
    const { id, createdAt, about: storedAbout, local: storedLocal } = fieldsOf(item);
    const about = fieldsOf(storedAbout);
    const local = fieldsOf(storedLocal);
    if (!isString(id) || !isString(createdAt)) continue;
    if (!isString(about.name) || about.name.trim() === "") continue;
    projects.push({
      id,
      createdAt,
      about: {
        name: about.name,
        places: readPlaces(about.places),
        links: readLinks(about.links),
      },
      local: {
        folder: textOrNull(local.folder),
        profileId: textOrNull(local.profileId),
        agentsRead: local.agentsRead === true,
        notes: readNotes(local.notes),
        identities: readIdentities(local.identities),
        ownRimConnections: readOwnRimConnections(local.ownRimConnections),
      },
    });
  }
  const lastOpenedId = projects.find((project) => project.id === state.lastOpenedId)?.id ?? null;
  return { projects, lastOpenedId };
}

/** `projects` with the one named `id` replaced by what `change` makes of it. */
function changed(projects: Project[], id: string, change: (project: Project) => Project) {
  return { projects: projects.map((project) => (project.id === id ? change(project) : project)) };
}

/** The projects of this account on this device, sealed under the account vault. */
export const useProjectsStore = create<ProjectsState>()(
  persist(
    (set, get) => ({
      projects: [],
      lastOpenedId: null,
      add: ({ name, places, folder, profileId, agentsRead }) => {
        const project: Project = {
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          about: { name, places, links: [] },
          local: {
            folder,
            profileId,
            agentsRead,
            notes: [],
            identities: {},
            ownRimConnections: {},
          },
        };
        set((state) => ({ projects: [...state.projects, project] }));
        return project.id;
      },
      change: (id, { name, places, folder, profileId, agentsRead }) =>
        set((state) =>
          changed(state.projects, id, (project) => ({
            ...project,
            about: { ...project.about, name, places },
            local: { ...project.local, folder, profileId, agentsRead },
          })),
        ),
      remove: (id) =>
        set((state) => ({
          projects: state.projects.filter((project) => project.id !== id),
          lastOpenedId: state.lastOpenedId === id ? null : state.lastOpenedId,
        })),
      setLinks: (id, links) =>
        set((state) =>
          changed(state.projects, id, (project) => ({
            ...project,
            about: { ...project.about, links },
          })),
        ),
      opened: (id) => set({ lastOpenedId: id }),
      addNote: (projectId, fields, sessionKey) => {
        const cleaned = cleanNoteFields(fields);
        if (isEmptyNote(cleaned)) return null;
        if (!get().projects.some((project) => project.id === projectId)) return null;
        const note: HandoffNote = {
          id: crypto.randomUUID(),
          savedAt: new Date().toISOString(),
          editedAt: null,
          ...cleaned,
          sessionKey,
        };
        set((state) =>
          changed(state.projects, projectId, (project) => ({
            ...project,
            local: {
              ...project.local,
              notes: [note, ...project.local.notes].slice(0, PROJECT_NOTES_LIMIT),
            },
          })),
        );
        return note.id;
      },
      editNote: (projectId, noteId, fields) => {
        const cleaned = cleanNoteFields(fields);
        if (isEmptyNote(cleaned)) return false;
        const project = get().projects.find((item) => item.id === projectId);
        if (!project?.local.notes.some((note) => note.id === noteId)) return false;
        const editedAt = new Date().toISOString();
        set((state) =>
          changed(state.projects, projectId, (item) => ({
            ...item,
            local: {
              ...item.local,
              notes: item.local.notes.map((note) =>
                note.id === noteId ? { ...note, ...cleaned, editedAt } : note,
              ),
            },
          })),
        );
        return true;
      },
      setIdentity: (projectId, profileId, identity) =>
        set((state) =>
          changed(state.projects, projectId, (project) => {
            const { [profileId]: _before, ...others } = project.local.identities;
            return {
              ...project,
              local: {
                ...project.local,
                identities: identity === null ? others : { ...others, [profileId]: identity },
              },
            };
          }),
        ),
      addChannelForAgents: (projectId, workspaceId, channelId) => {
        if (!get().projects.some((project) => project.id === projectId)) return false;
        set((state) =>
          changed(state.projects, projectId, (project) => ({
            ...project,
            about: {
              ...project.about,
              places: withChannelGrant(project.about.places, workspaceId, channelId),
            },
            local: { ...project.local, agentsRead: true },
          })),
        );
        return true;
      },
      noteOwnRimConnections: (projectId, profileId, found) =>
        set((state) =>
          changed(state.projects, projectId, (project) => ({
            ...project,
            local: {
              ...project.local,
              ownRimConnections: {
                ...project.local.ownRimConnections,
                [profileId]: { names: [...found.names], readable: found.readable },
              },
            },
          })),
        ),
    }),
    {
      name: "rim-projects",
      storage: createJSONStorage(() => sealedStateStorage),
      skipHydration: true,
      version: 0,
      partialize: (state) => ({ projects: state.projects, lastOpenedId: state.lastOpenedId }),
      migrate: (persisted) => migrateProjects(persisted) as ProjectsState,
      merge: (persisted, current) => ({ ...current, ...migrateProjects(persisted) }),
    },
  ),
);
registerSealedStore(useProjectsStore);
// Hydrates at once as well, for when this module loads after the vault was unlocked.
void useProjectsStore.persist.rehydrate();
