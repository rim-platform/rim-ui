import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { registerSealedStore, sealedStateStorage } from "../../../core/accountVault/sealedStorage";
import { withChannelGrant, type AgentGrants } from "../../agents/runtime/grants";
import type { PreferredModel } from "../../agents/state/useAgentProgramsStore";
import { cleanNoteFields, isEmptyNote, type HandoffNoteFields } from "./handoffNote";
import { samePlaces } from "./projectPlaces";
import { defaultTeams, readTeams, type ProjectTeams } from "./projectTeam";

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

/** A message RIM gave an agent for a brief, by its ids. */
export interface BriefMessageRef {
  workspaceId: string;
  channelId: string;
  messageId: string;
}

/** The last answer an agent gave to Brief me in a project. */
export interface ProjectBrief {
  /** When RIM began reading for it, ISO 8601: the next brief's new messages start here. */
  askedAt: string;
  /** When the answer was complete, or `null` when there is none yet. */
  readyAt: string | null;
  /** The session that answered. */
  sessionKey: string;
  /** The agent program's name as it was shown. */
  agentName: string;
  /** The name of the model it answered with, as the agent listed it; absent when it reported none. */
  modelName?: string;
  /** The answer, markdown, at most {@link BRIEF_LENGTH} characters. */
  text: string;
  /** The messages RIM gave it, by their ids. */
  given: BriefMessageRef[];
  /** How many channels they came from. */
  channels: number;
  /** Whether the limit left older new messages out. */
  cut: boolean;
  /** How many of the project's channels could not be read for it. */
  unreadable: number;
}

/** A person's own grouping of workspaces, channels, a folder and links. */
export interface Project {
  id: string;
  /** When it was made, ISO 8601. */
  createdAt: string;
  /** What syncs between the person's devices through their home server. */
  about: {
    name: string;
    places: ProjectPlaces;
    links: ProjectLink[];
    /** When the person last changed any of it, ISO 8601: the newer of two copies wins. */
    editedAt: string;
  };
  /** What stays on this device. */
  local: {
    /** The folder the work is in, a full path. */
    folder: string | null;
    /** The agent program chosen for it. */
    profileId: string | null;
    /**
     * The model its sessions use, or `null` for the program's remembered model. It belongs to
     * the chosen program.
     */
    model: PreferredModel | null;
    /** Whether the project's agents may read its channels. */
    agentsRead: boolean;
    /** The handoff notes, the newest first. */
    notes: HandoffNote[];
    /** The identity each agent program reads RIM with in this project, by profile id. */
    identities: Record<string, ProjectIdentity>;
    /** What the project's last Claude Code session found, by profile id. */
    ownRimConnections: Record<string, OwnRimConnections>;
    /** The last brief an agent gave, or `null`. */
    brief: ProjectBrief | null;
    /** What Brief me asks, or `null` for {@link DEFAULT_BRIEF_PROMPT}. */
    briefPrompt: string | null;
    /** The `readyAt` of the brief the project page last showed, or `null` when none was shown. */
    lastSeenBriefAt: string | null;
    /** The project's agent team settings. */
    teams: ProjectTeams;
    /**
     * The identity each agent program leads each of the project's teams with, by team id and then
     * profile id: apart from the one in `identities`, and the only one that gets a lead's tools.
     */
    leadIdentities: Record<string, Record<string, ProjectIdentity>>;
  };
}

/** A change to a project not yet sent to the home server. */
export interface PendingProjectChange {
  kind: "save" | "delete";
  /** When the person made it, ISO 8601. */
  editedAt: string;
}

/** Where this device's projects stand with the home server. */
export interface ProjectSync {
  /** The changes not yet sent, by project id; the latest per project. A save sends the project as it is then. */
  pending: Record<string, PendingProjectChange>;
  /** The server's reason for each project it refused to save, by project id. Not sent again until it changes. */
  refused: Record<string, string>;
}

/** What the project form sets. */
export interface ProjectInput {
  name: string;
  places: ProjectPlaces;
  folder: string | null;
  profileId: string | null;
  model: PreferredModel | null;
  agentsRead: boolean;
}

/** What a new project starts with. */
export const EMPTY_PROJECT: ProjectInput = {
  name: "",
  places: {},
  folder: null,
  profileId: null,
  model: null,
  agentsRead: false,
};

/** The longest name a project can have. */
export const PROJECT_NAME_LENGTH = 80;

/** The most projects kept. */
export const PROJECTS_LIMIT = 100;

/** The most links a project keeps. */
export const PROJECT_LINKS_LIMIT = 20;

/** The most workspaces a project holds. */
export const PROJECT_WORKSPACES_LIMIT = 50;

/** The most channels of one workspace a project holds. */
export const PROJECT_CHANNELS_LIMIT = 200;

/** The longest address a project's link can have. */
export const PROJECT_LINK_URL_LENGTH = 2048;

/** The most handoff notes a project keeps. */
export const PROJECT_NOTES_LIMIT = 30;

/** The longest brief kept, in characters. */
export const BRIEF_LENGTH = 20_000;

/** The longest prompt Brief me can ask, in characters. */
export const BRIEF_PROMPT_LENGTH = 4000;

/** What Brief me asks when the project has no prompt of its own. */
export const DEFAULT_BRIEF_PROMPT =
  "Brief me on this project: what to start with, what changed since I stopped, and what needs me. Link to the messages you mention, and look at the recent commits in the folder.";

interface ProjectsState {
  /** The projects, in the order they were made. */
  projects: Project[];
  /** The project whose page was opened last, or `null`. */
  lastOpenedId: string | null;
  sync: ProjectSync;
  /** Adds a project and returns its id. */
  add: (input: ProjectInput) => string;
  /** Changes what the form sets, leaving the links alone. */
  change: (id: string, input: ProjectInput) => void;
  /** Removes a project and keeps its deletion to send. */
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
  /** Keeps the project's agent team settings, cleaned; nothing of it is synced. */
  setTeams: (projectId: string, teams: ProjectTeams) => void;
  /**
   * Keeps the identity a program leads one of the project's teams with, or with `null` forgets
   * it; a team left with no lead identity is forgotten too.
   */
  setLeadIdentity: (
    projectId: string,
    teamId: string,
    profileId: string,
    identity: ProjectIdentity | null,
  ) => void;
  /**
   * Adds one channel to the project's places, unless its whole workspace is already there, and
   * lets the project's agents read.
   *
   * @returns Whether there is such a project.
   */
  addChannelForAgents: (projectId: string, workspaceId: string, channelId: string) => boolean;
  /** Keeps what a Claude Code session of the project found of Claude Code's own connections. */
  noteOwnRimConnections: (projectId: string, profileId: string, found: OwnRimConnections) => void;
  /**
   * Keeps `brief` as the project's last, replacing the one before. One without text is not kept.
   *
   * @returns Whether it was kept.
   */
  setBrief: (projectId: string, brief: ProjectBrief) => boolean;
  /** Sets what Brief me asks; `null`, blank or the default text itself means the default. */
  setBriefPrompt: (projectId: string, text: string | null) => void;
  /** Notes that the project page showed the brief that became ready at `readyAt`. */
  noteBriefSeen: (projectId: string, readyAt: string) => void;
  /**
   * Takes a project as the home server holds it: replaces its synced part, or adds it with
   * nothing on this device yet. Keeps nothing to send.
   */
  takeRemote: (id: string, about: Project["about"]) => void;
  /** Removes a project the home server holds as deleted, keeping nothing to send. */
  dropRemote: (id: string) => void;
  /**
   * Keeps a change of the project to send, the latest per project, and forgets the server's
   * reason for refusing it before.
   */
  queueChange: (id: string, change: PendingProjectChange) => void;
  /** Forgets the change kept for the project, while it is still the one made at `editedAt`. */
  settleChange: (id: string, editedAt: string) => void;
  /** Keeps the server's reason for refusing to save the project. */
  refuse: (id: string, message: string) => void;
  /** Sets when the project's synced part was changed, as the server stored it, without sending it again. */
  setEditedAt: (id: string, editedAt: string) => void;
}

/** A sync with nothing to send and nothing refused. */
export const EMPTY_SYNC: ProjectSync = { pending: {}, refused: {} };

/** A control character, such as a tab, which a project's name or a link's title may not hold. */
const CONTROL_CHARACTER = /\p{Cc}/u;

/** Whether `text` holds a control character, such as a tab. */
export function hasControlCharacter(text: string): boolean {
  return CONTROL_CHARACTER.test(text);
}

/** `text` without its control characters. */
export function withoutControlCharacters(text: string): string {
  return text.replace(/\p{Cc}/gu, "");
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

/** The well-formed places of a stored project, or of one the home server sent. */
export function readPlaces(value: unknown): ProjectPlaces {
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

/**
 * The well-formed lead identities of a stored project, by team id and then profile id. A flat map
 * of identities by profile id, as kept before teams had names, belongs to the team with id
 * `"team"`; a team with no well-formed identity is left out.
 */
function readLeadIdentities(value: unknown): Record<string, Record<string, ProjectIdentity>> {
  const fields = fieldsOf(value);
  const flat = Object.values(fields).some((item) => isString(fieldsOf(item).agentId));
  if (flat) {
    const identities = readIdentities(fields);
    return Object.keys(identities).length > 0 ? { team: identities } : {};
  }
  const teams: [string, Record<string, ProjectIdentity>][] = [];
  for (const [teamId, stored] of Object.entries(fields)) {
    const identities = readIdentities(stored);
    if (teamId !== "" && Object.keys(identities).length > 0) teams.push([teamId, identities]);
  }
  return Object.fromEntries(teams);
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

/** The well-formed message ids of a stored brief. */
function readGiven(value: unknown): BriefMessageRef[] {
  if (!Array.isArray(value)) return [];
  const given: BriefMessageRef[] = [];
  for (const item of value) {
    const { workspaceId, channelId, messageId } = fieldsOf(item);
    if (!isString(workspaceId) || !isString(channelId) || !isString(messageId)) continue;
    given.push({ workspaceId, channelId, messageId });
  }
  return given;
}

/** A count stored as a whole number of zero or more, else 0. */
function readCount(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

/** A stored time, or `null` when it is not one. */
function readTime(value: unknown): string | null {
  return isString(value) && !Number.isNaN(Date.parse(value)) ? value : null;
}

/** The well-formed sync state as stored. */
function readSync(value: unknown): ProjectSync {
  const { pending, refused } = fieldsOf(value);
  const kept: [string, PendingProjectChange][] = [];
  for (const [id, stored] of Object.entries(fieldsOf(pending))) {
    const { kind, editedAt } = fieldsOf(stored);
    const at = readTime(editedAt);
    if ((kind === "save" || kind === "delete") && at !== null) {
      kept.push([id, { kind, editedAt: at }]);
    }
  }
  const reasons = Object.entries(fieldsOf(refused)).filter((entry): entry is [string, string] =>
    isString(entry[1]),
  );
  return { pending: Object.fromEntries(kept), refused: Object.fromEntries(reasons) };
}

/** A stored model choice, or `null` when it is missing or not well formed. */
function readModel(value: unknown): PreferredModel | null {
  const { configId, value: chosen } = fieldsOf(value);
  if (!isString(chosen) || chosen === "") return null;
  if (configId !== null && !isString(configId)) return null;
  return { configId, value: chosen };
}

/** The stored brief, or `null` when it lacks its text, its times or its session. */
function readBrief(value: unknown): ProjectBrief | null {
  const {
    askedAt,
    readyAt,
    sessionKey,
    agentName,
    modelName,
    text,
    given,
    channels,
    cut,
    unreadable,
  } = fieldsOf(value);
  if (!isString(askedAt) || !isString(sessionKey) || !isString(text) || text.trim() === "") {
    return null;
  }
  return {
    askedAt,
    readyAt: textOrNull(readyAt),
    sessionKey,
    agentName: isString(agentName) ? agentName : "",
    ...(isString(modelName) && modelName !== "" ? { modelName } : {}),
    text: text.slice(0, BRIEF_LENGTH),
    given: readGiven(given),
    channels: readCount(channels),
    cut: cut === true,
    unreadable: readCount(unreadable),
  };
}

/** What Brief me asks as kept: `null` for the default, else the text within its length. */
function cleanBriefPrompt(value: unknown): string | null {
  if (!isString(value) || value.trim() === "") return null;
  const text = value.slice(0, BRIEF_PROMPT_LENGTH);
  return text.trim() === DEFAULT_BRIEF_PROMPT ? null : text;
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
): Pick<ProjectsState, "projects" | "lastOpenedId" | "sync"> {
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
        editedAt: readTime(about.editedAt) ?? createdAt,
      },
      local: {
        folder: textOrNull(local.folder),
        profileId: textOrNull(local.profileId),
        model: readModel(local.model),
        agentsRead: local.agentsRead === true,
        notes: readNotes(local.notes),
        identities: readIdentities(local.identities),
        ownRimConnections: readOwnRimConnections(local.ownRimConnections),
        brief: readBrief(local.brief),
        briefPrompt: cleanBriefPrompt(local.briefPrompt),
        lastSeenBriefAt: textOrNull(local.lastSeenBriefAt),
        teams: readTeams(local.teams ?? local.team),
        leadIdentities: readLeadIdentities(local.leadIdentities),
      },
    });
  }
  const lastOpenedId = projects.find((project) => project.id === state.lastOpenedId)?.id ?? null;
  return { projects, lastOpenedId, sync: readSync(state.sync) };
}

/** `projects` with the one named `id` replaced by what `change` makes of it. */
function changed(projects: Project[], id: string, change: (project: Project) => Project) {
  return { projects: projects.map((project) => (project.id === id ? change(project) : project)) };
}

/** `sync` with `change` kept for project `id` and its earlier refusal forgotten. */
function queued(sync: ProjectSync, id: string, change: PendingProjectChange): ProjectSync {
  const { [id]: _refused, ...refused } = sync.refused;
  return { pending: { ...sync.pending, [id]: change }, refused };
}

/** The state after the synced part of project `id` became `about`, with its save kept to send. */
function aboutChanged(state: ProjectsState, id: string, about: Omit<Project["about"], "editedAt">) {
  const editedAt = new Date().toISOString();
  return {
    ...changed(state.projects, id, (project) => ({ ...project, about: { ...about, editedAt } })),
    sync: queued(state.sync, id, { kind: "save", editedAt }),
  };
}

/** What a project starts with on this device. */
function emptyLocal(): Project["local"] {
  return {
    folder: null,
    profileId: null,
    model: null,
    agentsRead: false,
    notes: [],
    identities: {},
    ownRimConnections: {},
    brief: null,
    briefPrompt: null,
    lastSeenBriefAt: null,
    teams: defaultTeams(),
    leadIdentities: {},
  };
}

/** The projects of this account on this device, sealed under the account vault. */
export const useProjectsStore = create<ProjectsState>()(
  persist(
    (set, get) => ({
      projects: [],
      lastOpenedId: null,
      sync: EMPTY_SYNC,
      add: ({ name, places, folder, profileId, model, agentsRead }) => {
        const now = new Date().toISOString();
        const project: Project = {
          id: crypto.randomUUID(),
          createdAt: now,
          about: { name, places, links: [], editedAt: now },
          local: { ...emptyLocal(), folder, profileId, model, agentsRead },
        };
        set((state) => ({
          projects: [...state.projects, project],
          sync: queued(state.sync, project.id, { kind: "save", editedAt: now }),
        }));
        return project.id;
      },
      change: (id, { name, places, folder, profileId, model, agentsRead }) =>
        set((state) => {
          const project = state.projects.find((item) => item.id === id);
          if (!project) return state;
          const withLocal = changed(state.projects, id, (item) => ({
            ...item,
            local: { ...item.local, folder, profileId, model, agentsRead },
          }));
          if (name === project.about.name && samePlaces(places, project.about.places)) {
            return withLocal;
          }
          return aboutChanged({ ...state, ...withLocal }, id, {
            ...project.about,
            name,
            places,
          });
        }),
      remove: (id) =>
        set((state) => ({
          projects: state.projects.filter((project) => project.id !== id),
          lastOpenedId: state.lastOpenedId === id ? null : state.lastOpenedId,
          sync: queued(state.sync, id, { kind: "delete", editedAt: new Date().toISOString() }),
        })),
      setLinks: (id, links) =>
        set((state) => {
          const project = state.projects.find((item) => item.id === id);
          return project ? aboutChanged(state, id, { ...project.about, links }) : state;
        }),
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
      setTeams: (projectId, teams) =>
        set((state) =>
          changed(state.projects, projectId, (project) => ({
            ...project,
            local: { ...project.local, teams: readTeams(teams) },
          })),
        ),
      setLeadIdentity: (projectId, teamId, profileId, identity) =>
        set((state) =>
          changed(state.projects, projectId, (project) => {
            const { [teamId]: team = {}, ...otherTeams } = project.local.leadIdentities;
            const { [profileId]: _before, ...others } = team;
            const kept = identity === null ? others : { ...others, [profileId]: identity };
            return {
              ...project,
              local: {
                ...project.local,
                leadIdentities:
                  Object.keys(kept).length === 0 ? otherTeams : { ...otherTeams, [teamId]: kept },
              },
            };
          }),
        ),
      addChannelForAgents: (projectId, workspaceId, channelId) => {
        if (!get().projects.some((project) => project.id === projectId)) return false;
        set((state) => {
          const project = state.projects.find((item) => item.id === projectId);
          if (!project) return state;
          const places = withChannelGrant(project.about.places, workspaceId, channelId);
          const reading = changed(state.projects, projectId, (item) => ({
            ...item,
            local: { ...item.local, agentsRead: true },
          }));
          if (samePlaces(places, project.about.places)) return reading;
          return aboutChanged({ ...state, ...reading }, projectId, { ...project.about, places });
        });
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
      setBrief: (projectId, brief) => {
        if (brief.text.trim() === "") return false;
        if (!get().projects.some((project) => project.id === projectId)) return false;
        const kept: ProjectBrief = {
          ...brief,
          text: brief.text.slice(0, BRIEF_LENGTH),
          given: brief.given.map((ref) => ({ ...ref })),
        };
        set((state) =>
          changed(state.projects, projectId, (project) => ({
            ...project,
            local: { ...project.local, brief: kept },
          })),
        );
        return true;
      },
      setBriefPrompt: (projectId, text) =>
        set((state) =>
          changed(state.projects, projectId, (project) => ({
            ...project,
            local: { ...project.local, briefPrompt: cleanBriefPrompt(text) },
          })),
        ),
      noteBriefSeen: (projectId, readyAt) =>
        set((state) =>
          state.projects.some(
            (project) => project.id === projectId && project.local.lastSeenBriefAt !== readyAt,
          )
            ? changed(state.projects, projectId, (project) => ({
                ...project,
                local: { ...project.local, lastSeenBriefAt: readyAt },
              }))
            : state,
        ),
      takeRemote: (id, about) =>
        set((state) => {
          const { [id]: _refused, ...refused } = state.sync.refused;
          const sync = { ...state.sync, refused };
          if (state.projects.some((project) => project.id === id)) {
            return {
              ...changed(state.projects, id, (project) => ({ ...project, about })),
              sync,
            };
          }
          const project: Project = { id, createdAt: about.editedAt, about, local: emptyLocal() };
          return { projects: [...state.projects, project], sync };
        }),
      dropRemote: (id) =>
        set((state) => {
          const { [id]: _refused, ...refused } = state.sync.refused;
          return {
            projects: state.projects.filter((project) => project.id !== id),
            lastOpenedId: state.lastOpenedId === id ? null : state.lastOpenedId,
            sync: { ...state.sync, refused },
          };
        }),
      queueChange: (id, change) => set((state) => ({ sync: queued(state.sync, id, change) })),
      settleChange: (id, editedAt) =>
        set((state) => {
          if (state.sync.pending[id]?.editedAt !== editedAt) return state;
          const { [id]: _settled, ...pending } = state.sync.pending;
          return { sync: { ...state.sync, pending } };
        }),
      refuse: (id, message) =>
        set((state) => ({
          sync: { ...state.sync, refused: { ...state.sync.refused, [id]: message } },
        })),
      setEditedAt: (id, editedAt) =>
        set((state) =>
          changed(state.projects, id, (project) => ({
            ...project,
            about: { ...project.about, editedAt },
          })),
        ),
    }),
    {
      name: "rim-projects",
      storage: createJSONStorage(() => sealedStateStorage),
      skipHydration: true,
      version: 0,
      partialize: (state) => ({
        projects: state.projects,
        lastOpenedId: state.lastOpenedId,
        sync: state.sync,
      }),
      migrate: (persisted) => migrateProjects(persisted) as ProjectsState,
      merge: (persisted, current) => ({ ...current, ...migrateProjects(persisted) }),
    },
  ),
);
registerSealedStore(useProjectsStore);
// Hydrates at once as well, for when this module loads after the vault was unlocked.
void useProjectsStore.persist.rehydrate();
