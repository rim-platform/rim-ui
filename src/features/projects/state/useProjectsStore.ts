import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { registerSealedStore, sealedStateStorage } from "../../../core/accountVault/sealedStorage";
import type { AgentGrants } from "../../agents/runtime/grants";

/** What a project covers, by workspace: every channel the person can see, or the ones listed. */
export type ProjectPlaces = AgentGrants;

/** A web page kept with a project. */
export interface ProjectLink {
  id: string;
  title: string;
  /** An `http:` or `https:` address. */
  url: string;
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
    (set) => ({
      projects: [],
      lastOpenedId: null,
      add: ({ name, places, folder, profileId, agentsRead }) => {
        const project: Project = {
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          about: { name, places, links: [] },
          local: { folder, profileId, agentsRead },
        };
        set((state) => ({ projects: [...state.projects, project] }));
        return project.id;
      },
      change: (id, { name, places, folder, profileId, agentsRead }) =>
        set((state) =>
          changed(state.projects, id, (project) => ({
            ...project,
            about: { ...project.about, name, places },
            local: { folder, profileId, agentsRead },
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
